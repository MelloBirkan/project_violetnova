"""Ferramentas para esculpir os portais de um mundo e assar a luz deles. O que é de cada mundo (forma, cor, pedra) fica no
script dele, que descreve um `World` e chama `make`: mercurio-portais.py é o exemplo mais curto. O da
Lua veio antes deste arquivo e anda sozinho.

Precisa de numpy<2.6 scipy numba scikit-image opencv-python-headless embreex xatlas trimesh pillow
fast-simplification meshoptimizer, e de npx. Cada etapa fica guardada na pasta de trabalho, que é o primeiro
argumento do script: apague um arquivo de lá para refazer aquela etapa.

Medidas em metros, com a origem no meio do vão; a câmera vem de +z. O chão fica entre 3,9 e 11,8 m
abaixo da origem, conforme o portal, e o que sobra para baixo é enterrado.
"""
import os

os.environ.setdefault('NUMBA_NUM_THREADS', '2')
import ctypes
import json
import struct
import subprocess
import sys
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import cv2
import fast_simplification as fs
import meshoptimizer
import numba as nb
import numpy as np
import trimesh
import xatlas
from embreex.mesh_construction import TriangleMesh
from embreex.rtcore_scene import EmbreeScene
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

WORK = Path(sys.argv[1] if len(sys.argv) > 1 else 'rascunho-portais')
PUBLIC = Path(__file__).resolve().parent.parent / 'public/mundos'

# O mesmo sol de CFG.sun; na peça espelhada ele vem do outro lado.
AZ, EL = np.radians(130), np.radians(24)
SUN = np.array([-np.sin(AZ) * np.cos(EL), np.sin(EL), -np.cos(AZ) * np.cos(EL)])
SUNS = (SUN, SUN * [-1, 1, 1])

# Triângulos em cada nível (portal, pedras do pé), de perto e de longe.
NEAR = {2: (15000, 1900), 1: (8000, 900), 0: (3120, 400)}
FAR = {2: (1300, 160), 1: (1300, 160), 0: (600, 80)}
# Largura da folha e perda do JPEG em cada nível.
SHEETS = {2: (4096, 5.5), 1: (3072, 8), 0: (1536, 7)}


@dataclass
class World:
    """O que muda de um mundo para outro. `k` conta os portais e, depois deles, os montes de pedra do pé."""

    id: str
    arches: int
    # Malha densa do portal `k`, com uns 5 cm entre vértices: pontos e triângulos.
    arch: Callable
    # Montes de pedra caída ao pé, com o chão em y = 0. Pode não haver nenhum.
    rubble: int
    stones: Callable | None
    # (pontos, normais da massa, normais, reentrância, k) -> claridade e quanto de pó está pousado.
    albedo: Callable
    # (pontos, pó, k) -> cor que multiplica a claridade.
    tint: Callable
    # (lado) -> ladrilho de pedra para a câmera de perto.
    grain: Callable
    # Claridade do chão e da rocha, e a do céu em relação ao sol: é o que clareia a sombra.
    ground: float
    rock: float
    sky: float = 0
    # Luz indireta que vale 1 na folha.
    full: float = 0.045
    # Passos de alisamento antes de simplificar, e então com `reduce`. Para pedra feita de lascas: nas quinas vivas dela o
    # simplificador de `thin` deixa espinhos.
    soft: int = 0
    # Outras larguras e perdas da folha, no mundo em que o céu e o chão já ocupam muita memória.
    sheets: dict | None = None
    # Triângulos de longe, no lugar de FAR. A malha sai então da peça inteira, e não da de perto, que já tem furos atrás:
    # o recorte das camadas contra o céu sobrevive à redução.
    far: dict | None = None
    # Raios por ponto na conta da luz indireta.
    rays: int = 48
    # Pedras encostadas umas nas outras: a peça distante leva também o fundo das frestas, senão o claro de trás vaza por elas.
    sealed: bool = False
    # (nível, peças assadas) -> outras malhas para o mesmo arquivo, como `glb` as recebe: a folhagem presa à pedra.
    more: Callable | None = None
    # Aresta mais comprida, em metros, na beirada do vão por onde a nave passa: numa pedra de faces lisas a redução deixaria
    # ali um triângulo só, esticado, e a borda que se vê não seria a que bate.
    lip: float | None = None
    # Voltas de triângulos escondidos que ficam em volta dos que se veem. Nas frestas fundas entre faces grandes há lascas finas que
    # escapam da conta do que se vê, e sem elas o céu aparece por trás.
    spare: int = 0
    # Cristais de faces exatas cravados no portal: (k, pontos, triângulos da rocha) -> Gems. Entram na luz e na folha, mas
    # não na simplificação, que comeria as quinas.
    gems: Callable | None = None


@dataclass
class Gems:
    """Cada face tem os próprios vértices, com a normal dela."""

    p: np.ndarray
    n: np.ndarray
    q: np.ndarray
    # Coordenadas na folha, em metros, e a que recorte cada vértice pertence.
    uv: np.ndarray
    chart: np.ndarray
    # RGBA de cada vértice, no lugar de tinta e pó.
    color: np.ndarray
    # De longe e no nível 0 ficam só os triângulos que não são de quina (`fine`), com os vértices em `far`.
    far: np.ndarray
    fine: np.ndarray
    # Quanto cada triângulo clareia a rocha em volta.
    fire: np.ndarray
    # (pontos, normais, triângulo de cada um) -> o que se vê lá dentro, de 0 a 1: vai no canal B da folha.
    look: Callable


began = time.time()

def log(*a):
    print(f'{time.time() - began:6.1f} s', *a, flush=True)


def cached(name, make):
    """Guarda na pasta de trabalho o que demora a fazer."""
    f = WORK / 'etapas' / f'{name}.npz'
    if not f.exists():
        f.parent.mkdir(parents=True, exist_ok=True)
        np.savez(f, **make())
        log('fez', name)
    return dict(np.load(f))

# ---------------------------------------------------------------- fontes

def download(rocks, maps):
    """Rochas e mapas escaneados da Poly Haven (CC0)."""
    def get(url, path):
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(url, path)

    def files(name):
        request = urllib.request.Request(f'https://api.polyhaven.com/files/{name}', headers={'User-Agent': 'curl/8'})
        return json.load(urllib.request.urlopen(request))

    src = WORK / 'fontes'
    for name in rocks:
        if not (src / name / f'{name}.gltf').exists():
            g = files(name)['gltf']['1k']['gltf']
            for k, v in g['include'].items():
                if k.endswith('.bin'):
                    get(v['url'], src / name / k)
            get(g['url'], src / name / f'{name}.gltf')
    for name, wanted in maps.items():
        wanted = [m for m in wanted if not list((src / name).glob(f'{m}.*'))]
        if wanted:
            j = files(name)
            urls = {'disp': lambda: j['Displacement']['4k']['png'], 'diff': lambda: j['Diffuse']['2k']['jpg'], 'nor': lambda: j['nor_gl']['2k']['jpg']}
            for m in wanted:
                get(urls[m]()['url'], src / name / ('disp.png' if m == 'disp' else f'{m}.jpg'))

_maps = {}


def height(name, fine=None):
    """Altura escaneada com média 0 e desvio 1; `fine` tira as ondas maiores que essa fração do ladrilho."""
    if (name, fine) not in _maps:
        a = cv2.imread(str(WORK / 'fontes' / name / 'disp.png'), cv2.IMREAD_UNCHANGED).astype(np.float32)
        a = cv2.resize(a if a.ndim == 2 else a[..., 0], (2048, 2048), interpolation=cv2.INTER_AREA)
        if fine:
            a -= gaussian_filter(a, fine * 2048, mode='wrap')
        _maps[name, fine] = np.clip((a - a.mean()) / a.std(), -3.5, 3.5)
    return _maps[name, fine]


def tone(name, fine=0.15):
    """Claridade escaneada, em logaritmo, com desvio 1 e sem as manchas largas."""
    key = (name, 'tom', fine)
    if key not in _maps:
        a = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'diff.jpg')), cv2.COLOR_BGR2GRAY).astype(np.float32) / 255
        a = np.log(np.maximum(a**2.2, 0.004))
        a -= gaussian_filter(a, fine * a.shape[0], mode='wrap')
        _maps[key] = np.clip(a / a.std(), -3, 3)
    return _maps[key]

# ---------------------------------------------------------------- malhas


def unit(n):
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def faces(p, q):
    """Cantos, normal e área de cada triângulo."""
    c = p[q].astype(float)
    n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0])
    a = np.linalg.norm(n, axis=1)
    return c, n / np.maximum(a, 1e-12)[:, None], a / 2


def normals(p, q):
    _, n, a = faces(p, q)
    return unit(np.stack([sum(np.bincount(q[:, k], n[:, c] * a, len(p)) for k in range(3)) for c in range(3)], 1)).astype(np.float32)


def compact(p, q):
    u, i = np.unique(q, return_inverse=True)
    return p[u], i.reshape(-1, 3).astype(np.int32)


def links(n, q):
    """Quem é vizinho de quem entre os vértices."""
    i, j = np.concatenate([q[:, 0], q[:, 1], q[:, 2]]), np.concatenate([q[:, 1], q[:, 2], q[:, 0]])
    a = coo_matrix((np.ones(len(i), np.float32), (i, j)), (n, n)).tocsr()
    return ((a + a.T) > 0).astype(np.float32)


def blur(a, x, times):
    w = np.asarray(a.sum(1)).ravel() + 2
    for _ in range(times):
        x = (a @ x + x * 2) / w.reshape(-1, *[1] * (x.ndim - 1))
    return x


def mass(n, a, times):
    """Normais alisadas: dizem para onde a massa da rocha olha, sem o miúdo."""
    for _ in range(times):
        n = unit(a @ n + n * 2)
    return n.astype(np.float32)


def scan(name):
    """Rocha escaneada soldada, com a maior meia-dimensão igual a 1."""
    m = trimesh.load(WORK / 'fontes' / name / f'{name}.gltf', process=False).to_geometry()
    v = np.asarray(m.vertices, float)
    c = (v.max(0) + v.min(0)) / 2
    v = (v - c) / np.abs(v - c).max()
    v, i = np.unique(np.round(v, 6), axis=0, return_inverse=True)
    f = i.ravel()[np.asarray(m.faces)]
    return v, f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])].astype(np.int32)


def main_parts(p, q):
    """Joga fora os farelos soltos."""
    _, l = connected_components(links(len(p), q), directed=False)
    size = np.bincount(l)
    return compact(p, q[size[l[q[:, 0]]] > 0.04 * size.max()])


def subdivide(p, q):
    e = np.sort(np.vstack([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 0]]]), 1).astype(np.int64)
    u, i = np.unique(e[:, 0] * len(p) + e[:, 1], return_inverse=True)
    a, b, c = (i + len(p)).reshape(3, -1)
    f = np.vstack([np.c_[q[:, 0], a, c], np.c_[a, q[:, 1], b], np.c_[c, b, q[:, 2]], np.c_[a, b, c]])
    return np.vstack([p, (p[u // len(p)] + p[u % len(p)]) / 2]).astype(np.float32), f.astype(np.int32)

# ---------------------------------------------------------------- campo de distância

jit = nb.njit(fastmath=True, cache=True)
pjit = nb.njit(fastmath=True, cache=True, parallel=True)
# Lado da grade de cada rocha escaneada e até onde ela vai.
GRID, LIMIT = 150, 1.12


@pjit
def winding(P, T):
    """Número de voltas da malha em torno de cada ponto: mais de meio é dentro."""
    o = np.zeros(len(P), np.float32)
    for i in nb.prange(len(P)):
        s = 0.0
        for j in range(len(T)):
            a, b, c = T[j, 0] - P[i], T[j, 1] - P[i], T[j, 2] - P[i]
            la, lb, lc = np.sqrt((a * a).sum()), np.sqrt((b * b).sum()), np.sqrt((c * c).sum())
            d = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
            s += np.arctan2(d, la * lb * lc + (a * b).sum() * lc + (b * c).sum() * la + (c * a).sum() * lb)
        o[i] = s / (2 * np.pi)
    return o


def grid(name):
    """Distância até a superfície da rocha escaneada, negativa por dentro."""
    v, f = scan(name)
    c, n, _ = faces(v, f)
    s, sn = np.vstack([v, c.mean(1)]), np.vstack([normals(v, f), n])
    cube = lambda k: np.stack(np.meshgrid(*[np.linspace(-LIMIT, LIMIT, k)] * 3, indexing='ij'), -1).reshape(-1, 3)
    at = cube(GRID)
    d, i = cKDTree(s).query(at, workers=2)
    plane = ((at - s[i]) * sn[i]).sum(1)
    a, b = fs.simplify(v.astype(np.float32), f, target_count=6000) if len(f) > 6000 else (v, f)
    m = 36
    w = winding(cube(m), a[b].astype(float)).reshape(m, m, m)
    w = map_coordinates(w, ((at + LIMIT) / (2 * LIMIT) * (m - 1)).T, order=1)
    near = d < 2.4 * LIMIT / (m - 1)
    side = np.where(near, np.sign(plane), np.where(w > 0.5, -1, 1))
    k = np.clip(d / 0.05, 0, 1)
    return dict(d=(np.where(near, plane, 0) * (1 - k) + side * d * k).reshape(GRID, GRID, GRID).astype(np.float32))


def grids(names):
    return np.stack([cached(f'grade-{n}', lambda: grid(n))['d'] for n in names])


@nb.njit(inline='always')
def cell(i, j, k, s):
    h = ((i * 374761393) ^ (j * 668265263) ^ (k * 1440662683) ^ (s * 974711)) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 15)) * 0x2C1B3C6D) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFFFF) / 4294967296.0


@jit
def noise(x, y, z, s):
    i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    u, v, w = x - i, y - j, z - k
    u, v, w = u * u * (3 - 2 * u), v * v * (3 - 2 * v), w * w * (3 - 2 * w)
    a = 0.0
    for di in (0, 1):
        for dj in (0, 1):
            for dk in (0, 1):
                a += cell(i + di, j + dj, k + dk, s) * (u if di else 1 - u) * (v if dj else 1 - v) * (w if dk else 1 - w)
    return a * 2 - 1


@pjit
def fbm(P, size, seed, octaves):
    o = np.empty(len(P), np.float32)
    for i in nb.prange(len(P)):
        r, a, k = 0.0, 1.0, 1 / size
        for q in range(octaves):
            r += a * noise(P[i, 0] * k, P[i, 1] * k, P[i, 2] * k, seed + q)
            a *= 0.5
            k *= 2.03
        o[i] = r
    return o


@jit
def smin(a, b, k):
    h = max(k - abs(a - b), 0.0) / k
    return min(a, b) - h * h * k * 0.25


@jit
def smax(a, b, k):
    return -smin(-a, -b, k)


@jit
def ramp(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


@jit
def cone(x, y, z, c):
    """Cápsula de ponta mais fina, achatada em z."""
    px, py, pz = x - c[0], y - c[1], (z - c[2]) * c[8]
    dx, dy, dz = c[4] - c[0], c[5] - c[1], (c[6] - c[2]) * c[8]
    t = min(1.0, max(0.0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz + 1e-9)))
    l = np.sqrt((px - dx * t) ** 2 + (py - dy * t) ** 2 + (pz - dz * t) ** 2)
    return (l - c[3] - (c[7] - c[3]) * t) / max(1.0, 0.5 * (1 + c[8]))


@jit
def box(x, y, z, hx, hy, hz, r):
    a, b, c = abs(x) - hx + r, abs(y) - hy + r, abs(z) - hz + r
    return np.sqrt(max(a, 0.0) ** 2 + max(b, 0.0) ** 2 + max(c, 0.0) ** 2) + min(max(a, max(b, c)), 0.0) - r


@jit
def sample(g, x, y, z):
    n = g.shape[0]
    a, b, c = [min(max((t + LIMIT) / (2 * LIMIT) * (n - 1), 0.0), n - 1.001) for t in (x, y, z)]
    i, j, k = int(a), int(b), int(c)
    u, v, w = a - i, b - j, c - k
    r = 0.0
    for di in (0, 1):
        for dj in (0, 1):
            for dk in (0, 1):
                r += g[i + di, j + dj, k + dk] * (u if di else 1 - u) * (v if dj else 1 - v) * (w if dk else 1 - w)
    return r


@jit
def window(x, y, win):
    """Metros até a beirada do vão: negativo no ar."""
    a, b, p = win[0] if x < 0 else win[1], win[2], win[3]
    X, Y = abs(x) / a, abs(y) / b
    g = (X**p + Y**p) ** (1 / p) + 1e-9
    return (g - 1) / np.sqrt(((X / g) ** (p - 1) / a) ** 2 + ((Y / g) ** (p - 1) / b) ** 2 + 1e-9)


@pjit
def rim(P, win):
    o = np.empty(len(P))
    for i in nb.prange(len(P)):
        o[i] = abs(window(P[i, 0], P[i, 1], win))
    return o


@jit
def blocks(x, y, z, size, seed):
    """Em que bloco o ponto está: metros até a fenda mais perto, o número e o centro do bloco."""
    x, y, z = x / size, y / size, z / size
    i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    best, bi, bj, bk, bx, by, bz = 1e9, 0, 0, 0, 0.0, 0.0, 0.0
    for a in range(i - 1, i + 2):
        for b in range(j - 1, j + 2):
            for c in range(k - 1, k + 2):
                u, v, w = [t + 0.5 + 0.84 * (cell(a, b, c, seed + n) - 0.5) for n, t in ((0, a), (1, b), (2, c))]
                d = (u - x) ** 2 + (v - y) ** 2 + (w - z) ** 2
                if d < best:
                    best, bi, bj, bk, bx, by, bz = d, a, b, c, u, v, w
    edge = 1e9
    for a in range(bi - 1, bi + 2):
        for b in range(bj - 1, bj + 2):
            for c in range(bk - 1, bk + 2):
                if a == bi and b == bj and c == bk:
                    continue
                u, v, w = [t + 0.5 + 0.84 * (cell(a, b, c, seed + n) - 0.5) for n, t in ((0, a), (1, b), (2, c))]
                du, dv, dw = u - bx, v - by, w - bz
                edge = min(edge, (((u + bx) / 2 - x) * du + ((v + by) / 2 - y) * dv + ((w + bz) / 2 - z) * dw) / np.sqrt(du * du + dv * dv + dw * dw + 1e-9))
    return edge * size, bi, bj, bk, bx * size, by * size, bz * size

@jit
def crooked(x, y, z, seed):
    """Fratura de pedra serpenteia um pouco: bloco partido, não tijolo serrado."""
    return [t + 0.24 * noise(x / 1.5, y / 1.5, z / 1.5, seed + n) + 0.07 * noise(x / 0.42, y / 0.42, z / 0.42, seed + 3 + n) for n, t in ((0, x), (1, y), (2, z))]

@pjit
def shards(P, size, seed):
    """Lascas de um tamanho menor: metros até a beirada, a sorte de cada uma e a rampa da face."""
    o = np.empty((len(P), 3), np.float32)
    for i in nb.prange(len(P)):
        x, y, z = P[i]
        a, b, c = crooked(x, y, z, seed)
        edge, u, v, w, cx, cy, cz = blocks(a, b, c, size, seed + 8)
        o[i, 0], o[i, 1] = edge, cell(u, v, w, seed + 12) - 0.5
        o[i, 2] = ((a - cx) * (cell(u, v, w, seed + 13) - 0.5) + (b - cy) * (cell(u, v, w, seed + 14) - 0.5) + (c - cz) * (cell(u, v, w, seed + 15) - 0.5)) / size
    return o


# ---------------------------------------------------------------- escultura


def turn(r):
    w, x, y, z = unit(r.normal(size=4))
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def cover(size, odds, r, base, xs, ys, zs, G):
    """Cobre a frente do maciço com rochas escaneadas encaixadas; só um pouco de cada uma aparece. `odds`: a sorte de cada rocha de G."""
    clouds = [marching_cubes(g, 0, step_size=4)[0] / (GRID - 1) * 2 * LIMIT - LIMIT for g in G]
    inside = base < 0
    solid = inside.any(2)
    front = zs[len(zs) - 1 - inside[:, :, ::-1].argmax(2)]
    edge = cv2.distanceTransform(np.pad(solid.astype(np.uint8), 1), cv2.DIST_L2, 5)[1:-1, 1:-1] * (xs[1] - xs[0])
    spots = np.argwhere(solid)
    out, taken = [], []
    for i in range(6000):
        if len(out) == 90:
            break
        I, J = spots[r.integers(len(spots))]
        x, y = xs[I], ys[J]
        mid = abs(x) < 3.4
        R = r.uniform(1.6, 2.8) if mid else r.uniform(*size) * (1 - 0.45 * i / 6000)
        if any((x - a) ** 2 + (y - b) ** 2 < (0.4 * (R + c)) ** 2 for a, b, c in taken):
            continue
        taken.append((x, y, R))
        a, M = r.choice(len(odds), p=odds), turn(r)
        P = clouds[a] @ M * R
        near = np.hypot(P[:, 0], P[:, 1]) < R * 0.5
        reach = (P[near] if near.any() else P)[:, 2].max()
        # Na borda ela recua, para a silhueta ser uma quina e não uma bola espetada.
        out.append([a, x, y, front[I, J] + r.uniform(0.05, 0.3 if mid else 0.9) - reach - 0.35 * max(0, R * 0.8 - edge[I, J]), R, *M.ravel()])
    return np.array(out)


@jit
def bilinear(h, u, v):
    n = h.shape[0]
    u, v = (u - np.floor(u)) * n, (v - np.floor(v)) * n
    i, j = int(u), int(v)
    a, b = u - i, v - j
    i, j = i % n, j % n
    k, l = (i + 1) % n, (j + 1) % n
    return (h[j, i] * (1 - a) + h[j, k] * a) * (1 - b) + (h[l, i] * (1 - a) + h[l, k] * a) * b


@pjit
def wrap(P, N, h, size, angle, off):
    """Mapa projetado pelos três eixos; `angle` gira o desenho para duas escalas não se alinharem."""
    o = np.empty(len(P), np.float32)
    c, s = np.cos(angle), np.sin(angle)
    for i in nb.prange(len(P)):
        a, b, d = abs(N[i, 0]) ** 4, abs(N[i, 1]) ** 4, abs(N[i, 2]) ** 4
        x, y, z = P[i, 0] / size, P[i, 1] / size, P[i, 2] / size
        r = a * bilinear(h, c * z - s * y + off, s * z + c * y + off * 0.7)
        r += b * bilinear(h, c * x - s * z + off * 1.3, s * x + c * z + off * 0.3)
        r += d * bilinear(h, c * x - s * y + off * 0.1, s * x + c * y + off * 1.9)
        o[i] = r / (a + b + d + 1e-9)
    return o


def skin(f, axes, trim=(0.5, 0.17)):
    """Superfície do campo: sem lascas finas demais, farelos nem as costas, que nunca aparecem. `trim`: metros em que as
    quinas são aparadas e quanto cada uma pode sobrar; quanto menor o primeiro, mais viva a quina."""
    h = axes[0][1] - axes[0][0]
    assert min(f[:, :, -1].min(), f[:, -1].min(), f[[0, -1]].min()) > 0, 'a rocha passou da grade e ficaria aberta'
    f = np.maximum(f, gaussian_filter(f, trim[0] / h) - trim[1])
    p, q = marching_cubes(f, 0)[:2]
    p, q = main_parts((p * h + [a[0] for a in axes]).astype(np.float32), q.astype(np.int32))
    p, q = compact(p, q[~((normals(p, q)[q].mean(1)[:, 2] < -0.75) | (p[q].mean(1)[:, 2] < -3.3))])
    return subdivide(p, q)


def heap(seed, names, odds):
    """Pedras caídas ao pé do lado direito, com o chão em y = 0: poucas grandes, muitas pequenas."""
    r = np.random.default_rng(seed)
    src = {n: main_parts(*scan(n)) for n in names}
    P, Q, taken, count = [], [], [], 0
    for R in sorted(np.minimum(2.0, 0.28 * (1 - r.random(40)) ** (-1 / 1.35)), reverse=True)[:20]:
        for _ in range(60):
            x = r.uniform(5, 15)
            z = 5.2 + r.exponential(1.4) + 0.2 * R - 0.2 * max(0, x - 11)
            if all((x - a) ** 2 + (z - b) ** 2 > (0.8 * (R + c)) ** 2 for a, b, c in taken):
                break
        taken.append((x, z, R))
        v, f = src[names[r.choice(len(names), p=odds)]]
        v = v / np.linalg.norm(v, axis=1).max() @ turn(r).T * [1, r.uniform(0.75, 1), 1] * R
        low, high = v[:, 1].min(), v[:, 1].max()
        v = v + [x, -low - 0.44 * (high - low), z]
        P.append(v)
        Q.append(f[v[f][:, :, 1].max(1) > -0.3] + count)
        count += len(v)
    return compact(np.vstack(P).astype(np.float32), np.vstack(Q))


# ---------------------------------------------------------------- luz


def scene(p, q, gems=None):
    s = EmbreeScene()
    TriangleMesh(s, p.astype(np.float32)[q])
    if gems:
        TriangleMesh(s, gems.p.astype(np.float32)[gems.q])
    return s


def free(sc, P, D):
    return np.asarray(sc.run(P.astype(np.float32), np.broadcast_to(D, P.shape).astype(np.float32), query='OCCLUDED')) != 0


def hit(sc, P, D):
    return sc.run(P.astype(np.float32), D.astype(np.float32), query='INTERSECT', output=True)


def sunlight(sc, P, N, sun):
    nl = np.clip(N @ sun, 0, 1).astype(np.float32)
    m = nl > 0
    nl[m] *= free(sc, P[m] + N[m] * 0.02 + sun * 0.01, sun)
    return nl


def mixed(A, q, t, b):
    """Valor dentro do triângulo `t`, com os pesos `b` do segundo e do terceiro canto."""
    w = np.stack([1 - b[:, 0] - b[:, 1], b[:, 0], b[:, 1]], 1).astype(np.float32)
    return sum(A[q[t, k]] * (w[:, k : k + 1] if A.ndim > 1 else w[:, k]) for k in range(3))


def bounce(world, p, q, sc, N, S, gems=None):
    """Luz que o chão, o céu e a própria rocha devolvem, em um salto, e a que vem dos cristais."""
    rng = np.random.default_rng(0)
    out, fire = np.zeros((len(p), 2), np.float32), np.zeros(len(p), np.float32)
    X = unit(np.cross(N, np.where(np.abs(N[:, :1]) > 0.7, [[0, 1, 0]], [[1, 0, 0]])))
    Y = np.cross(N, X)
    for k in range(world.rays):
        g = (k + rng.random(len(N))) / world.rays
        a = 2 * np.pi * ((k * 0.618034 + rng.random(len(N)) * 0.9) % 1)
        D = X * (np.sqrt(g) * np.cos(a))[:, None] + Y * (np.sqrt(g) * np.sin(a))[:, None] + N * np.sqrt(1 - g)[:, None]
        r = hit(sc, p + N * 0.03, D)
        t, gem = r['primID'], r['geomID'] == 1
        m, air = (t >= 0) & ~gem, t < 0
        down = D[:, 1] < -0.02
        out[air & down] += world.ground * SUN[1] * 1.4
        out[air & ~down] += world.sky
        if gems:
            fire[gem] += gems.fire[t[gem]]
        b = np.c_[r['u'][m], r['v'][m]]
        for c in (0, 1):
            out[m, c] += world.rock * mixed(S[c], q, t[m], b)
    return out / world.rays / world.full, fire / world.rays


def dense(world, k):
    """Peça densa com tudo o que não depende da folha."""
    p, q = world.arch(k) if k < world.arches else world.stones(k)
    log('esculpiu', k, len(p))
    gems = world.gems(k, p, q) if world.gems and k < world.arches else None
    a, sc = links(len(p), q), scene(p, q, gems)
    N = normals(p, q)
    hollow = np.einsum('ni,ni->n', blur(a, p, 12) - p, N) / 0.05
    light, fire = (blur(a, x, 2).astype(np.float32) for x in bounce(world, p, q, sc, N, [sunlight(sc, p, N, s) for s in SUNS], gems))
    return dict(p=p, q=q, N=N, M=mass(N, a, 14), hollow=hollow.astype(np.float32), light=light, **(dict(fire=fire) if gems else {}))

# ---------------------------------------------------------------- malha leve e recortes

NEAR_CAMS = [(0, y, z) for z in (110, 70, 46, 32, 22, 15, 10, 7, 4.5, 2.5, 0.8) for y in ((-7, 0, 8) if z > 40 else (-5, -1, 3, 7) if z > 15 else (-1.9, 0, 1.9))]
FAR_CAMS = [(0, y, z) for z in (240, 130) for y in (-5, 0, 7)]


def seen(p, q, cams, low, suns, rim=0):
    """
    Diz que triângulos a câmera (sempre vinda da frente, pelo meio) ou o sol alcançam. `rim`: metros de beirada que o
    jogo desfaz, e que por isso não escondem o que está atrás.
    """
    p = p - [0, low, 0]
    c, n, _ = faces(p, q)
    keep, sc = np.zeros(len(q), bool), scene(p - normals(p, q) * rim if rim else p, q)
    spots = [c.mean(1)] + [c[:, k] * 0.9 + c.mean(1) * 0.1 for k in range(3)]

    def look(i, to):
        for P in spots:
            if not len(i):
                return
            d = unit(to(P[i]))
            v = free(sc, P[i] + n[i] * 0.03 + d * 0.03, d)
            keep[i[v]] = True
            i = i[~v]

    for cam in cams:
        look(np.flatnonzero((((cam - spots[0]) * n).sum(1) > 0) & ~keep), lambda P: cam - P)
    for s in suns:
        look(np.flatnonzero((n @ s > 0) & ~keep), lambda P: np.broadcast_to(s, P.shape))
    return keep & (c[:, :, 1].max(1) > -12.9)


def grown(q, keep, times):
    """Os triângulos marcados e mais `times` voltas de vizinhos."""
    near = np.zeros(q.max() + 1, bool)
    for _ in range(times):
        near[q[keep]] = True
        keep = near[q].any(1)
    return keep


def thin(p, q, n):
    """Simplifica em etapas: de uma vez só, a conta para antes do alvo."""
    while len(q) > n * 1.06:
        k = len(q)
        p, q = fs.simplify(p, q, target_count=int(max(n, k / 12)), agg=7)
        if len(q) > k * 0.97:
            break
    return p, q


def light_mesh(p, q, tris, low, cams=NEAR_CAMS, suns=SUNS, go=thin, spare=0):
    """Malha leve sem o que ninguém vê."""
    a, b = go(p, q, int(tris * 1.35))
    a, b = go(p, q, int(tris / seen(a, b, cams, low, suns).mean()))
    return compact(a, b[grown(b, seen(a, b, cams, low, suns), spare)])


def refine(p, q, dense, most):
    """Parte ao meio as arestas compridas da beirada do vão, no caminho da nave, e encosta cada ponto novo na malha densa."""
    tree = cKDTree(dense)
    for _ in range(5):
        e, at = np.unique(np.sort(np.vstack([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 0]]]), 1), axis=0, return_inverse=True)
        mid = (p[e[:, 0]] + p[e[:, 1]]) / 2
        x, y, z = np.abs(mid).T
        cut = np.flatnonzero((x < 2.6) & (np.abs(y - 2.7) < 0.6) & (z < 2.3) & (np.linalg.norm(p[e[:, 0]] - p[e[:, 1]], axis=1) > most))
        new = np.full(len(e), -1)
        new[cut] = len(p) + np.arange(len(cut))
        p, m, out = np.vstack([p, dense[tree.query(mid[cut])[1]]]), new[at.reshape(3, -1)].T, []
        for t, h in zip(q, m):
            # Gira o triângulo até a aresta partida ser a primeira ou, se forem duas, a inteira ser a última.
            n = (h >= 0).sum()
            turn = {1: h.argmax(), 2: h.argmin() + 1}.get(n, 0)
            (a, b, c), (u, v, w) = np.roll(t, -turn), np.roll(h, -turn)
            out += [[(a, b, c)], [(a, u, c), (u, b, c)], [(u, b, v), (a, u, v), (a, v, c)], [(a, u, w), (u, b, v), (w, v, c), (u, v, w)]][n]
        q = np.array(out, np.int32)
    return p, q


_simplify = meshoptimizer.simplifier.lib.meshopt_simplifyWithAttributes
_simplify.restype = ctypes.c_size_t
_simplify.argtypes = [ctypes.c_void_p] * 2 + [ctypes.c_size_t, ctypes.c_void_p] + [ctypes.c_size_t] * 2 + [ctypes.c_void_p, ctypes.c_size_t] * 2 + [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, ctypes.c_void_p]


def reduce(p, q, tris, far, rim=False, hold=None):
    """
    Simplifica só trocando a lista de triângulos: as costuras da folha continuam fechadas. `rim`: não mexe nas beiradas
    abertas. `hold`: vértices que ficam.
    """
    q, p = np.ascontiguousarray(q, np.uint32).ravel(), np.ascontiguousarray(p, np.float32)
    if hold is None:
        # De perto, a beirada do vão no caminho da nave fica como está: a borda visível tem de ser a que bate.
        x, y, z = np.abs(p).T
        hold = (x < 2.1) & (abs(y - 2.7) < 0.35) & (z < 2) & (not far)
        # E o ponto mais alto de cada metro da crista: é por eles que o jogo sabe se a forma cobre o teto (`crown` em src/worlds/kit/arches.ts).
        for k in () if far else range(-2, 3):
            ridge = np.flatnonzero(abs(p[:, 0] - k) < 0.5)
            hold[ridge[p[ridge, 1].argsort()[-1:]]] = True
    lip = np.ascontiguousarray(hold, np.uint8)
    out = np.zeros_like(q)
    k = _simplify(out.ctypes.data, q.ctypes.data, len(q), p.ctypes.data, len(p), 12, None, 0, None, 0, lip.ctypes.data, tris * 3, 0.5, bool(rim), None)
    return out[:k].reshape(-1, 3).astype(np.int32)


# Os cinco lados de projeção: frente, esquerda, direita, cima e baixo; e os eixos (u, v) com o sentido de u.
SIDES = np.array([[0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]], float)
AXES = [(0, 1, 1), (2, 1, 1), (2, 1, -1), (0, 2, -1), (0, 2, 1)]


def project(c, side):
    u, v, s = AXES[side]
    return np.stack([c[..., u] * s, c[..., v]], -1)


def charts(p, q, small):
    """Recorta a malha em pedaços que olham para o mesmo lado, cada um projetado sem dobra. `small`: m² dos farelos."""
    n = len(q)
    c, nor, area = faces(p, q)
    e = np.sort(np.vstack([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 0]]]), 1).astype(np.int64)
    key = e[:, 0] * len(p) + e[:, 1]
    o = np.argsort(key, kind='stable')
    same, f = key[o][1:] == key[o][:-1], np.tile(np.arange(n), 3)[o]
    A = coo_matrix((np.ones(same.sum()), (f[:-1][same], f[1:][same])), (n, n)).tocsr()
    A = ((A + A.T) > 0).astype(np.float32)
    big = small > 0.3
    s = nor * area[:, None]
    for _ in range(4 if big else 1):
        s = s * 0.5 + A @ s
    fit = nor @ SIDES.T
    want = unit(s) @ SIDES.T + [0.12, 0, 0, 0, 0]
    want[fit < 0.3] -= 9
    side = want.argmax(1)
    for _ in range(12):
        score = want * 0.8 + np.stack([A @ (side == k).astype(np.float32) for k in range(5)], 1) * (0.35 if big else 0.2)
        score[fit < 0.25] = -9
        side = score.argmax(1)
    layer = np.zeros(n, int)

    def pieces():
        i, j = A.nonzero()
        k = (side[i] == side[j]) & (layer[i] == layer[j])
        return connected_components(coo_matrix((np.ones(k.sum()), (i[k], j[k])), (n, n)), directed=False)

    def absorb(limit, floor):
        """Pedaços pequenos entram no maior vizinho, mesmo um pouco virados."""
        for _ in range(12):
            count, l = pieces()
            size = np.bincount(l, area)
            i, j = A.nonzero()
            m = (size[l[i]] < limit) & (size[l[j]] > size[l[i]]) & (fit[i, side[j]] > floor)
            i, j = i[m], j[m]
            if not len(i):
                break
            o = np.argsort(size[l[j]], kind='stable')
            to, ly = np.full(count, -1), np.zeros(count, int)
            to[l[i[o]]], ly[l[i[o]]] = side[j[o]], layer[j[o]]
            k = (to[l] >= 0) & (fit[np.arange(n), np.maximum(to[l], 0)] > floor - 0.3)
            side[k], layer[k] = to[l[k]], ly[l[k]]

    absorb(2 * small, 0.38)
    absorb(0.5 * small, 0.25)
    absorb(0.1 * small, -2)
    # O que ficaria escondido atrás de outro pedaço na projeção vai para uma camada própria.
    near, R = A + A @ A + A @ A @ A, 10
    for _ in range(4):
        moved = 0
        for k in range(5):
            for ly in np.unique(layer[side == k]):
                t = np.flatnonzero((side == k) & (layer == ly))
                uv = project(c[t], k)
                uv = (uv - uv.reshape(-1, 2).min(0)) * R + 2
                w, h = np.ceil(uv.reshape(-1, 2).max(0)).astype(int) + 3
                depth, im, P = c[t].mean(1) @ SIDES[k], np.full((h, w), -1, np.int32), np.round(uv * 16).astype(np.int32)
                for i in np.argsort(depth):
                    cv2.fillConvexPoly(im, P[i], int(i), shift=4)
                g = uv.mean(1).astype(int)
                top = im[g[:, 1], g[:, 0]]
                hid = np.flatnonzero((top >= 0) & (depth[np.maximum(top, 0)] - depth > 0.05))
                if len(hid):
                    hid = hid[np.asarray(near[t[hid], t[top[hid]]]).ravel() == 0]
                # A vizinhança vai junto, para não virar farelo.
                mark = np.zeros(n, np.float32)
                mark[t[hid]] = 1
                layer[t[(mark + A @ mark)[t] > 0]] += 1
                moved += len(hid)
        if not moved:
            break
    absorb(0.5 * small, 0.25)
    absorb(0.1 * small, -2)
    return side, pieces()


def unwrap(p, q, small):
    """Vértices repetidos nas costuras, triângulos, coordenadas em metros e o recorte de cada vértice."""
    side, (count, l) = charts(p, q, small)
    u, i = np.unique(q.astype(np.int64) * count + l[:, None], return_inverse=True)
    v, chart = u // count, u % count
    of = np.zeros(count, int)
    of[l] = side
    uv = np.zeros((len(v), 2))
    for k in range(5):
        m = of[chart] == k
        uv[m] = project(p[v[m]], k)
    return v, i.reshape(-1, 3), uv, chart


PAGE, PAGES = 2048, 2


def pack(parts, padding=6):
    """Encaixa os recortes de todas as peças em duas folhas lado a lado, no maior tamanho que couber."""

    def go(scale):
        at = xatlas.Atlas()
        for _, _, q, uv, chart in parts:
            at.add_uv_mesh(uv.astype(np.float32), q.astype(np.uint32), chart[q[:, :1]].astype(np.uint32))
        o = xatlas.PackOptions()
        o.padding, o.resolution, o.texels_per_unit, o.bilinear, o.rotate_charts = padding, PAGE, scale, True, True
        at.generate(pack_options=o)
        return at

    lo, hi = 5.0, 60.0
    for _ in range(7):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if go(m).atlas_count <= PAGES else (lo, m)
    at, out = go(lo), []
    for k, (p, v, *_) in enumerate(parts):
        vm, q, u = at[k]
        page = at.get_mesh_vertex_assignment(k)[0].astype(np.int64)
        # Triângulo sem área na projeção fica fora do encaixe: seus cantos usam o vizinho que entrou.
        good = np.flatnonzero(page < PAGES)
        own = np.full(len(v), -1)
        own[vm[good]] = good
        j = own[vm]
        miss = j < 0
        j[miss] = good[cKDTree(p[v[vm[good]]]).query(p[v[vm[miss]]])[1]]
        uv = np.c_[(u[j, 0] * at.width / PAGE + page[j]) / PAGES, u[j, 1] * at.height / PAGE]
        # O encaixe pode espelhar um recorte inteiro; dentro dele, triângulo ao contrário é dobra e não pinta.
        (a, b, c), of = (uv[q[:, i]] * [PAGES, 1] for i in range(3)), connected_components(links(len(vm), q), directed=False)[1][q[:, 0]]
        # Quem ficou fora do encaixe não vota: com os cantos espalhados pela folha, um só viraria o recorte do avesso.
        spin = ((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])) * (page[q] < PAGES).all(1)
        out.append((v[vm], q.astype(np.int32), uv, spin * np.bincount(of, spin)[of] > 0))
    log('folha:', round(lo, 1), 'texels por metro, uso', round(at.utilization, 2))
    return out

# ---------------------------------------------------------------- assado


@nb.njit(cache=True)
def raster(uv, q, paint, w, h, ox, oy):
    """Triângulo e pesos de cada texel, com a amostra deslocada em (ox, oy)."""
    T, B = np.full((h, w), -1, np.int32), np.zeros((h, w, 2), np.float32)
    for t in range(len(q)):
        (ax, ay), (bx, by), (cx, cy) = uv[q[t, 0]], uv[q[t, 1]], uv[q[t, 2]]
        D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if not paint[t] or abs(D) < 1e-9:
            continue
        for y in range(max(0, int(min(ay, by, cy)) - 1), min(h - 1, int(max(ay, by, cy)) + 1) + 1):
            for x in range(max(0, int(min(ax, bx, cx)) - 1), min(w - 1, int(max(ax, bx, cx)) + 1) + 1):
                px, py = x + ox - ax, y + oy - ay
                u, v = (px * (cy - ay) - (cx - ax) * py) / D, ((bx - ax) * py - px * (by - ay)) / D
                if u >= -1e-4 and v >= -1e-4 and u + v <= 1.0001:
                    T[y, x], B[y, x, 0], B[y, x, 1] = t, u, v
    return T, B


def bake(world, k, D, p, q, uv, paint, flat, sheet, done, gems=None):
    """Assa a peça na folha: R = sol e sombra, G = o mesmo com a peça espelhada, B = claridade da rocha."""
    H, W = done.shape
    dp, dq = D['p'], D['q']
    sc, n, out, tree, corner = scene(dp, dq, gems), normals(p, q), faces(dp, dq)[1], cKDTree(dp), np.empty(len(dp), int)
    corner[dq.ravel()] = np.arange(dq.size)
    light, count = np.zeros((H * W, 2), np.float32), np.zeros(H * W, np.float32)
    for s in range(4):
        t, b = raster(uv * [W, H], q, paint, W, H, (s % 2 + 0.5) / 2, (s // 2 + 0.5) / 2)
        at = np.flatnonzero(t >= 0)
        t, b = t.ravel()[at], b.reshape(-1, 2)[at]
        P, N = mixed(p, q, t, b), unit(mixed(n, q, t, b))
        if flat:
            # De longe só conta o que se vê de frente.
            tries = [hit(sc, P * [1, 1, 0] + [0, 0, 30], np.tile([0.0, 0, -1], (len(P), 1)))]
            d = [np.where((tries[0]['primID'] >= 0) & (tries[0]['geomID'] != 1), 0, 9)]
        else:
            tries = [hit(sc, P - N * g * 1e-3, N * g) for g in (1, -1)]
            d = [np.where((r['primID'] >= 0) & (r['geomID'] != 1), r['tfar'], 9) for r in tries]
            if world.sealed:
                # Numa fresta há duas pedras à mesma distância: vale a que olha para o mesmo lado.
                d = [x + 0.3 * ((out[r['primID']] * N).sum(1) < 0) for x, r in zip(d, tries)]
        pick = np.argmin(d, 0)
        get = lambda name: np.choose(pick, [r[name] for r in tries])
        t, b = get('primID').astype(int), np.c_[get('u'), get('v')]
        # Onde o raio não acha a peça densa, vale o vértice mais perto.
        lost = np.flatnonzero(np.min(d, 0) > 0.5)
        c = corner[tree.query(P[lost], workers=2)[1]]
        t[lost], b[lost] = c // 3, np.c_[c % 3 == 1, c % 3 == 2]
        P, N = mixed(dp, dq, t, b), unit(mixed(D['N'], dq, t, b))
        ind = np.clip(mixed(D['light'], dq, t, b), 0, 1)
        for c, sun in enumerate(SUNS):
            S = sunlight(sc, P, N, sun)
            light[at, c] += np.where(S > 0, 0.28 + 0.72 * S, 0.22 * ind[:, c])
        count[at] += 1
        if s == 0:
            a, _ = world.albedo(P, unit(mixed(D['M'], dq, t, b)), N, mixed(D['hollow'], dq, t, b), k)
            sheet.reshape(-1, 3)[at, 2] = np.sqrt(np.clip(a / 0.2, 0, 1))
            done.ravel()[at] = True
    m = count > 0
    sheet.reshape(-1, 3)[m, :2] = light[m] / count[m, None]


def bake_gems(D, gems, v, q, uv, paint, sheet, done):
    """Assa os cristais: sol e sombra como na rocha, e em B o que se vê dentro deles."""
    H, W = done.shape
    sc, out, count = scene(D['p'], D['q'], gems), np.zeros((H * W, 3), np.float32), np.zeros(H * W, np.float32)
    for s in range(4):
        t, b = raster(uv * [W, H], q, paint, W, H, (s % 2 + 0.5) / 2, (s // 2 + 0.5) / 2)
        at = np.flatnonzero(t >= 0)
        t, b = t.ravel()[at], b.reshape(-1, 2)[at]
        P, N = mixed(gems.p[v], q, t, b), gems.n[v[q[t, 0]]]
        for c, sun in enumerate(SUNS):
            S = sunlight(sc, P, N, sun)
            out[at, c] += np.where(S > 0, 0.28 + 0.72 * S, 0.22)
        out[at, 2] += gems.look(P, N, t)
        count[at] += 1
    m = count > 0
    sheet.reshape(-1, 3)[m], done.ravel()[m] = out[m] / count[m, None], True


def build(world):
    """Malhas com as coordenadas da folha, e a folha."""
    parts, gems = [], []
    # A peça densa ocupa muita memória: fica no disco, e só uma por vez é aberta.
    load = lambda k: cached(f'densa-{k}', lambda: dense(world, k))
    for k in range(world.arches + world.rubble):
        D, stone = load(k), k >= world.arches
        gems.append(world.gems(k, D['p'], D['q']) if world.gems and not stone else None)
        # As pedras do pé têm a origem no chão; a câmera passa uns 6 m acima.
        low = 6 if stone else 0
        P, Q, go = D['p'], D['q'], thin
        if world.soft:
            P, go = blur(links(len(P), Q), P, world.soft), lambda p, q, n: compact(p, reduce(p, q, n, True))
        p, q = light_mesh(P, Q, NEAR[2][stone], low, go=go, spare=world.spare)
        if world.lip and not stone:
            p, q = refine(p, q, D['p'], world.lip)
        parts.append((k, False, (p, *unwrap(p, q, 0.12 if stone else 0.5))))
        if world.far:
            p, q = light_mesh(P, Q, world.far[2][stone], low, FAR_CAMS, (), go)
        else:
            p, q = compact(p, q[grown(q, seen(p, q, FAR_CAMS, low, ()), 4 * world.sealed)])
            p, q = compact(p, reduce(p, q, FAR[2][stone], True))
        # A distante é um recorte só, visto de frente.
        parts.append((k, True, (p, np.arange(len(p)), q, p[:, :2] * 0.6, np.zeros(len(p), int))))
        log('malha', k, [len(x[2][2]) for x in parts[-2:]], 'recortes', parts[-2][2][4].max() + 1)
    H, W = PAGE, PAGE * PAGES
    sheet, done, out = np.zeros((H, W, 3), np.float32), np.zeros((H, W), bool), {}
    packed = pack([x[2] for x in parts] + [(g.p, np.arange(len(g.p)), g.q, g.uv, g.chart) for g in gems if g])
    for k, (v, q, uv, paint) in enumerate(packed[len(parts):]):
        g = gems[k]
        bake_gems(load(k), g, v, q, uv, paint, sheet, done)
        out |= {f'g{k}-{name}': x for name, x in dict(p=g.p[v], n=g.n[v], uv=uv, c=g.color[v], q=q, far=g.far[v], fine=g.fine).items()}
        log('assou os cristais', k)
    for i, ((k, far, (p, *_)), (v, q, uv, paint)) in enumerate(zip(parts, packed)):
        D = load(k)
        bake(world, k, D, p[v], q, uv, paint, far, sheet, done, gems[k])
        near = cKDTree(D['p']).query(p)[1]
        d = D['fire'][near] if gems[k] else world.albedo(p, D['M'][near], D['N'][near], D['hollow'][near], k)[1]
        n = D['M'][near] if far else normals(p, v[q])
        color = np.clip(np.c_[world.tint(p, d, k) / 1.4, d] * 255 + 0.5, 0, 255).astype(np.uint8)
        for name, x in dict(p=p[v], n=n[v], uv=uv, c=color[v], q=q).items():
            out[f'{i}-{name}'] = x
        log('assou', k, 'longe' if far else 'perto')
    # A borda de cada recorte se estende pelo vazio em volta, senão o mipmap traz cor de fora; longe dela, cor lisa.
    d, i = distance_transform_edt(~done, return_indices=True)
    fill = sheet[i[0], i[1]]
    soft = gaussian_filter(fill, (12, 12, 0))
    sheet = fill + (soft - fill) * smooth(5, 12, d)[..., None]
    return dict(out, sheet=(np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8))

# ---------------------------------------------------------------- arquivos


# O JPEG guarda o RGB como claridade e duas cores. Os planos da folha não têm parentesco entre si, e viram
# borrão se misturados; por isso cada um vai direto em um desses três, na faixa que cabe sem estourar o RGB.
# O shader desfaz a conta (PLANES em src/worlds/kit/rock.ts).
YCC = np.array([[0.299, 0.587, 0.114], [-0.168736, -0.331264, 0.5], [0.5, -0.418688, -0.081312]])
BASE, SPAN = np.array([64, -36, -45]), np.array([127, 72, 90]) / 255


def planes(sheet):
    return np.clip((sheet * SPAN + BASE) @ np.linalg.inv(YCC).T + 0.5, 0, 255).astype(np.uint8)


def jpeg(path, rgb, loss):
    """`loss`: passo da quantização. As duas cores pesam tanto quanto a claridade, ao contrário de uma foto."""
    step = loss * (1 + 0.33 * np.add.outer(np.arange(8), np.arange(8)))
    tables = [np.clip(t.ravel() + 0.5, 1, 255).astype(int).tolist() for t in (step, step * 0.64)]
    Image.fromarray(rgb).save(path, qtables=tables, subsampling=0, optimize=True, progressive=True)


def glb(path, meshes):
    blob, views, accessors, out = b'', [], [], []

    def add(x, component, kind, target, **more):
        nonlocal blob
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=x.nbytes, target=target))
        accessors.append(dict(bufferView=len(views) - 1, componentType=component, count=len(x), type=kind, **more))
        blob += x.tobytes() + b'\0' * (-x.nbytes % 4)
        return len(accessors) - 1

    for name, p, n, uv, c, q in meshes:
        p = p.astype('<f4')
        attributes = dict(
            POSITION=add(p, 5126, 'VEC3', 34962, min=p.min(0).tolist(), max=p.max(0).tolist()),
            NORMAL=add(n.astype('<f4'), 5126, 'VEC3', 34962),
            TEXCOORD_0=add(uv.astype('<f4'), 5126, 'VEC2', 34962),
            COLOR_0=add(c, 5121, 'VEC4', 34962, normalized=True),
        )
        out.append(dict(name=name, primitives=[dict(attributes=attributes, indices=add(q.astype('<u4').ravel(), 5125, 'SCALAR', 34963))]))
    head = json.dumps(dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(out))))], nodes=[dict(mesh=i, name=m['name']) for i, m in enumerate(out)], meshes=out, accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode()
    head += b' ' * (-len(head) % 4)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(head) + len(blob)) + struct.pack('<II', len(head), 0x4E4F534A) + head + struct.pack('<II', len(blob), 0x4E4942) + blob)


def mend(p, n, uv, c, full, q):
    """Triângulo simplificado que, na folha, passou por cima do recorte vizinho: fica com um ponto só, o da pedra dele."""
    W, H = 4096, 2048
    # Quem não coube no encaixe tem os cantos espalhados pela folha: pintado, cobriria os recortes dos outros.
    side = lambda a: np.linalg.norm(a[full] - a[full[:, [1, 2, 0]]], axis=2).max(1)
    wide = side(uv * [W, H]) / (side(p) + 0.1)
    t, b = raster(uv * [W, H], full, wide < 3 * np.median(wide), W, H, 0.5, 0.5)
    w = np.array([[1, 1, 1], [4, 1, 1], [1, 4, 1], [1, 1, 4], [3, 3, 1], [3, 1, 3], [1, 3, 3]], float)
    w /= w.sum(1)[:, None]
    P, (x, y) = w @ p[q], np.clip((w @ uv[q] * [W, H]).astype(int), 0, [W - 1, H - 1]).transpose(2, 0, 1)
    t, b = t[y, x], b[y, x]
    off = np.linalg.norm(mixed(p, full, t.ravel(), b.reshape(-1, 2)).reshape(P.shape) - P, axis=2)
    bad = np.flatnonzero(((t >= 0) & (off > 0.6)).mean(1) > 0.1)
    near = cKDTree(p[full].mean(1)).query(p[q[bad]].mean(1))[1]
    i, k = q[bad].ravel(), len(p)
    q = q.copy()
    q[bad] = np.arange(k, k + len(i)).reshape(-1, 3)
    return *(np.concatenate([a, a[i]]) for a in (p, n)), np.concatenate([uv, np.repeat(uv[full[near]].mean(1), 3, 0)]), np.concatenate([c, c[i]]), q


def studded(data, k, tier, far, mesh):
    """Junta os cristais à rocha já simplificada."""
    p, n, uv, c, q, flat, fine = [data[f'g{k}-{x}'] for x in ('p', 'n', 'uv', 'c', 'q', 'far', 'fine')]
    if far or not tier:
        p, q = flat, q[~fine]
    u, q = np.unique(q, return_inverse=True)
    return *(np.concatenate([a, b[u]]) for a, b in zip(mesh, (p, n, uv, c))), np.concatenate([mesh[4], q.reshape(-1, 3) + len(mesh[0])])


def export(world, data):
    out = PUBLIC / world.id
    out.mkdir(parents=True, exist_ok=True)
    jpeg(out / 'grao.jpg', world.grain(1024), 14)
    jpeg(out / 'grao-leve.jpg', world.grain(512), 14)
    for tier, (width, loss) in (world.sheets or SHEETS).items():
        jpeg(out / f'folha-{tier}.jpg', planes(cv2.resize(data['sheet'], (width, width // 2), interpolation=cv2.INTER_AREA)), loss)
        meshes = []
        for i in range((world.arches + world.rubble) * 2):
            k, far = divmod(i, 2)
            p, n, uv, c, q = [data[f'{i}-{x}'] for x in ('p', 'n', 'uv', 'c', 'q')]
            full, q = q, reduce(p, q, ((world.far or FAR) if far else NEAR)[tier][k >= world.arches], far, far and tier and world.far)
            if (world.sealed or world.spare) and not far:
                p, n, uv, c, q = mend(p, n, uv, c, full, q)
            u, q = np.unique(q, return_inverse=True)
            p, n, uv, c, q = p[u], n[u], uv[u], c[u], q.reshape(-1, 3)
            if far and world.sealed:
                # A beirada de baixo, que a simplificação roeu, volta a ser reta: fica debaixo do chão.
                p[:, 1] = np.where(p[:, 1] < -11.2, -13, p[:, 1])
            # O pé desce mais um pouco, para alcançar o chão também onde o terreno cai para os lados.
            p[:, 1] -= 2.5 * smooth(11.5, 12.9, -p[:, 1])
            if world.gems and k < world.arches:
                p, n, uv, c, q = studded(data, k, tier, far, (p, n, uv, c, q))
            name = f'portal{k}' if k < world.arches else f'pedras{k - world.arches}'
            meshes.append((name + '-longe' * far, p, n, uv, c, q))
        meshes += world.more(tier, data) if world.more else []
        raw = WORK / f'portais-{tier}.glb'
        glb(raw, meshes)
        subprocess.run(['npx', '--yes', '@gltf-transform/cli@4.5.1', 'meshopt', str(raw), str(out / raw.name), '--level', 'high'], check=True, stdout=subprocess.DEVNULL)
    for f in sorted([*out.glob('portais-*'), *out.glob('folha-*'), *out.glob('grao*')]):
        log(f.name, f.stat().st_size // 1024, 'kB')


def make(world):
    """Do nada aos arquivos do jogo, em public/mundos/<id>."""
    export(world, cached('assado', lambda: build(world)))
