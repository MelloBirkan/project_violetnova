"""Esculpe os portais de rocha da Lua e assa a luz deles em public/mundos/lua.

    python scripts/lua-portais.py <pasta de trabalho>

Foi o primeiro dos scripts de portais e não usa formacoes.py, que nasceu dele.

Precisa de numpy<2.6 scipy numba scikit-image opencv-python-headless embreex xatlas trimesh pillow
fast-simplification meshoptimizer, e de npx. Baixa as rochas escaneadas da Poly Haven (CC0) e guarda
cada etapa na pasta de trabalho: apague um arquivo de lá para refazer aquela etapa. Leva uns 40 minutos em dois núcleos.
Com `pedras` no fim do comando, só refaz as pedras do pé dos níveis 1 e 0 a partir das do nível 2 já publicado: leva
segundos e não usa a pasta de trabalho.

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
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

WORK = Path(sys.argv[1] if len(sys.argv) > 1 else 'rascunho-rochas')
OUT = Path(__file__).resolve().parent.parent / 'public' / 'mundos' / 'lua'
# O mesmo sol de CFG.sun; na peça espelhada ele vem do outro lado.
AZ, EL = np.radians(130), np.radians(24)
SUN = np.array([-np.sin(AZ) * np.cos(EL), np.sin(EL), -np.cos(AZ) * np.cos(EL)])
SUNS = (SUN, SUN * [-1, 1, 1])
# Claridade da poeira do chão e da rocha, que é mais escura: a poeira pousada aparece, e o portal se destaca do chão.
DUST, ROCK = 0.08, 0.058

ROCKS = ['boulder_01', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'moon_rock_02', 'moon_rock_03', 'moon_rock_04', 'moon_rock_06', 'moon_rock_05']
MAPS = {'rock_face_03': ('disp', 'diff', 'nor'), 'rock_boulder_dry': ('disp', 'diff'), 'moon_macro_01': ('nor',)}

# Triângulos em cada nível (portal, pedras do pé), de perto e de longe, antes de sair o que ninguém vê.
NEAR = {2: (16500, 4400), 1: (8800, 1900), 0: (3200, 380)}
FAR = {2: (1700, 220), 1: (1700, 220), 0: (800, 110)}
# Largura da folha e perda do JPEG em cada nível.
SHEETS = {2: (4096, 5.5), 1: (3072, 8.6), 0: (1536, 7.2)}

# tubes: espinha do maciço, em pontos (x, y, z, raio, achatamento em z).
# hole: o vão é um arco aberto até o chão. Metade da largura à esquerda e à direita, altura até o ponto mais largo e quanto é quadrado.
# ridge: a crista de baixo. Metade da largura no alto, quanto abre para baixo à esquerda e à direita, e para que lado pende.
# size: raio das rochas escaneadas que cobrem o maciço.
# blocks: lados de um bloco de fratura em metros e giro dele em graus, em z e em x.
# joints: fraturas longas, que atravessam vários blocos: plano (nx, ny, nz, distância).
ARCHES = [
    # Cúpula: serve em qualquer altura.
    dict(seed=4, top=11.4, hole=(7.3, 7.0, 12, 3.2), ridge=(3.2, 0.62, 0.34, 0.25), size=(2.4, 4.6), blocks=(3.6, 2.6, 2.4, 24, 12), joints=[(0.82, 0.5, 0.28, -3.9), (-0.42, 0.88, 0.2, 6.4)],
         tubes=[[(-11.4, -14, 0.8, 5.4, 1.15), (-9.9, -4, 0.4, 4.1, 1.2), (-8.0, 2.5, 0.2, 4.0, 1.25), (-3.8, 6.6, 0, 4.5, 1.4), (0.6, 7.3, 0, 4.4, 1.45), (4.6, 5.4, 0, 4.1, 1.4), (7.9, 1.4, 0.1, 3.5, 1.25), (9.3, -4.5, 0.3, 3.4, 1.15), (11.0, -14, 0.8, 4.9, 1.15)]]),
    # Penhasco de um lado, arco do outro.
    dict(seed=11, top=11.3, hole=(6.1, 6.7, 12, 3.2), ridge=(3.1, 0.34, 0.7, -0.4), size=(2.4, 4.6), blocks=(4.2, 2.8, 2.6, -18, 10), joints=[(0.93, 0.2, 0.3, -6.6), (0.3, 0.93, 0.2, 5.2), (-0.7, 0.66, 0.2, -3.4)],
         tubes=[[(-14.4, -14, 1.5, 7, 1.1), (-13, 0, 0.8, 6, 1.1), (-12, 7, 0.3, 5, 1.15), (-10.6, 11.6, 0.1, 3.4, 1.2)], [(-10, 5.6, 0.2, 5, 1.3), (-3.6, 7.2, 0, 4.4, 1.45), (1.6, 7.4, 0, 4.1, 1.45), (6.4, 4.7, 0, 3.5, 1.3), (9.2, 0, 0.2, 3.0, 1.2), (10.4, -5, 0.4, 3.2, 1.1), (12.4, -14, 0.9, 4.8, 1.1)]]),
    # Tenda: pico de um lado e ombro longo do outro.
    dict(seed=27, top=11.3, hole=(7.2, 7.2, 12, 3.2), ridge=(3.1, 0.45, 0.5, 0.5), size=(2.4, 4.6), blocks=(3.4, 3.2, 2.2, 38, 14), joints=[(0.35, 0.92, 0.15, 7.4), (0.9, -0.3, 0.3, 6.6)],
         tubes=[[(-12.2, -14, 0.7, 5.0, 1.15), (-10, -4, 0.2, 3.7, 1.1), (-8.2, 1.4, 0.1, 3.2, 1.2), (-4.6, 5.0, 0, 3.4, 1.35), (0.2, 7.4, 0, 4.1, 1.45), (1.8, 10.6, 0, 3.0, 1.5)], [(1.5, 8.2, 0, 4, 1.45), (6.6, 5.4, 0.1, 4.3, 1.3), (10.2, 0, 0.4, 4.1, 1.15), (12, -6, 0.8, 4.7, 1.1), (14.2, -14, 1.2, 6.4, 1.1)]]),
    # Arco redondo, para vãos do meio para cima.
    dict(seed=35, top=7.4, hole=(6.9, 6.7, 12.4, 3.1), ridge=(3, 0.5, 0.42, -0.3), size=(1.8, 3.6), blocks=(3.0, 2.2, 1.9, -28, 12), joints=[(0.8, 0.5, 0.3, -4.9), (-0.55, 0.8, 0.2, -6.0)],
         tubes=[[(-12.8, -14, 0.8, 4.9, 1.15), (-10.9, -5, 0.3, 3.5, 1.1), (-9.0, 0.6, 0.1, 2.9, 1.15), (-5.5, 4.1, 0, 2.65, 1.2), (-0.6, 5.3, 0, 2.5, 1.25), (4.6, 4.3, 0, 2.6, 1.2), (8.5, 0.9, 0.1, 2.8, 1.15), (10.6, -5, 0.4, 3.4, 1.1), (12.8, -14, 0.9, 5.0, 1.1)]]),
    # Ponte entre uma torre e um pé fino, só para os vãos altos.
    dict(seed=63, top=6.6, hole=(6.7, 7.5, 12.4, 3), ridge=(3, 0.3, 0.55, 0.4), size=(1.7, 3.2), blocks=(2.8, 2.3, 1.8, 14, -14), joints=[(0.9, 0.3, 0.3, -7.6), (0.5, -0.8, 0.2, 7.6)],
         tubes=[[(-13.8, -14, 0.9, 5.8, 1.15), (-12.0, -4, 0.5, 4.4, 1.1), (-10.4, 2.5, 0.2, 3.6, 1.15), (-8.8, 5.9, 0.1, 2.7, 1.2)], [(-9.4, 4.0, 0.1, 2.8, 1.2), (-4.6, 5.0, 0, 2.3, 1.2), (0.5, 5.2, 0, 2.1, 1.2), (5.2, 4.2, 0, 2.05, 1.15), (9.3, 0.9, 0.1, 2.3, 1.1), (11.3, -5.5, 0.3, 3.0, 1.05), (13.2, -14, 0.7, 4.5, 1.1)]]),
]
STONES = 3
COUNT = len(ARCHES) + STONES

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


def download():
    def get(url, path):
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            urllib.request.urlretrieve(url, path)

    def files(name):
        request = urllib.request.Request(f'https://api.polyhaven.com/files/{name}', headers={'User-Agent': 'curl/8'})
        return json.load(urllib.request.urlopen(request))

    src = WORK / 'fontes'
    for name in ROCKS:
        if not (src / name / f'{name}.gltf').exists():
            g = files(name)['gltf']['1k']['gltf']
            for k, v in g['include'].items():
                if k.endswith('.bin'):
                    get(v['url'], src / name / k)
            get(g['url'], src / name / f'{name}.gltf')
    for name, maps in MAPS.items():
        wanted = [m for m in maps if not list((src / name).glob(f'{m}.*'))]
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
# Metros entre os pontos da grade larga e da fina do maciço.
COARSE, FINE = 0.3, 0.1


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
def opening(x, y, hole):
    """Metros até a beirada do vão: negativo no ar. O alto dele fica um dedo acima da borda que bate."""
    a, b, p = hole[0] if x < 0 else hole[1], hole[2], hole[3]
    X, Y = abs(x) / a, abs(y - 2.84 + b) / b
    g = (X**p + Y**p) ** (1 / p) + 1e-9
    return (g - 1) / np.sqrt(((X / g) ** (p - 1) / a) ** 2 + ((Y / g) ** (p - 1) / b) ** 2 + 1e-9)


@jit
def lump(x, y, z, size, s):
    return noise(x / size, y / size, z / size, s)


@jit
def body(x0, y0, z0, cones, G, inst, hole, ridge, top, seed):
    """Distância até o maciço ainda sem fraturas: espinha, miolo no caminho da nave, rochas escaneadas, vão e crista."""
    side = ramp(2.6, 6.0, abs(x0))
    # Perto da borda que bate nada se mexe; longe dela a massa ondula.
    far = max(side, 0.5 * ramp(3.6, 7.0, y0))
    x = x0 + far * (1.3 * lump(x0, y0, z0, 7.5, seed) + 0.5 * lump(x0, y0, z0, 3.1, seed + 1))
    y = y0 + far * (1.2 * lump(x0, y0, z0, 7.5, seed + 2) + 0.5 * lump(x0, y0, z0, 3.1, seed + 3))
    z = z0 + (0.25 + 0.9 * far) * (0.9 * lump(x0, y0, z0, 6.0, seed + 4) + 0.35 * lump(x0, y0, z0, 2.7, seed + 5))
    f = outline = 1e3
    for q in range(len(cones)):
        f = smin(f, cone(x, y, z, cones[q]), 1.6)
        outline = min(outline, cone(x, y, cones[q][2], cones[q]))
    # Uma reentrância funda para numa parede, em vez de virar buraco.
    f = min(f, max(outline + 1.1, z0 - 0.2))
    # No caminho da nave a rocha tem a profundidade que bate e passa do teto.
    f = smin(f, box(x0, y0 - (2.7 + top) / 2, z, min(3.5, 1.4 + top * 0.5), (top - 2.7) / 2, 2.0, 1.2), 1.4)
    for q in range(len(inst)):
        I = inst[q]
        R = I[4]
        a, b, c = (x - I[1]) / R, (y - I[2]) / R, (z - I[3]) / R
        u, v, w = I[5] * a + I[6] * b + I[7] * c, I[8] * a + I[9] * b + I[10] * c, I[11] * a + I[12] * b + I[13] * c
        if max(abs(u), max(abs(v), abs(w))) < 1.1:
            f = smin(f, smax(sample(G[int(I[0])], u, v, w) * R, f - 0.25 * R, 1.0), 0.6)
    # A barriga para a frente cresce para os lados e para o pé.
    f = smax(f, z - (2.3 + side * (2.0 + 1.6 * ramp(0.0, 7.0, -y0)) + 0.3 * max(0.0, abs(y0) - 4.5)), 0.9)
    # Nos lados a beirada do vão é irregular; no caminho da nave é a que bate.
    wx = x0 + side * (0.9 * lump(x0, y0, z0, 4.2, seed + 7) + 0.35 * lump(x0, y0, z0, 1.6, seed + 8))
    wy = y0 + side * (0.8 * lump(x0, y0, z0, 4.2, seed + 9) + 0.3 * lump(x0, y0, z0, 1.6, seed + 10))
    f = smax(f, -opening(wx, wy, hole), 0.8)
    # A crista: mais larga para baixo, com um ombro de cada lado.
    low = max(0.0, -2.9 - y0)
    k = ramp(0.0, 3.0, low)
    rx = x0 - ridge[3] * low * 0.3 + k * (0.9 * lump(x0, y0, z0, 3.6, seed + 11) + 0.4 * lump(x0, y0, z0, 1.7, seed + 12))
    rz = z0 + (0.2 + 0.8 * k) * (0.7 * lump(x0, y0, z0, 4.0, seed + 13) + 0.35 * lump(x0, y0, z0, 1.9, seed + 14))
    crest = 0.03 * min(x0 * x0, 9.0) + ramp(2.3, 3.9, abs(x0)) * (0.5 + 0.7 * lump(x0, 0.0, z0, 2.2, seed + 15))
    wide = ridge[0] + (ridge[1] if rx < 0 else ridge[2]) * low
    return smin(f, box(rx, y0 + 8.7 + crest, rz - 0.24 * max(0.0, -4.2 - y0), wide, 6.06, 2.0, 1.1), 0.9)


@pjit
def field(xs, ys, zs, guide, cones, G, inst, hole, ridge, top, seed):
    """O maciço numa grade. `guide` é o mesmo campo numa grade COARSE: longe da superfície vale ele, e a conta sai rápida."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        for j in range(len(ys)):
            for k in range(len(zs)):
                if guide.size:
                    a, b, c = (xs[i] - xs[0]) / COARSE, (ys[j] - ys[0]) / COARSE, (zs[k] - zs[0]) / COARSE
                    p, q, r = min(int(a), guide.shape[0] - 2), min(int(b), guide.shape[1] - 2), min(int(c), guide.shape[2] - 2)
                    u, v, w = min(a - p, 1.0), min(b - q, 1.0), min(c - r, 1.0)
                    g = 0.0
                    for d in (0, 1):
                        for e in (0, 1):
                            for t in (0, 1):
                                g += guide[p + d, q + e, r + t] * (u if d else 1 - u) * (v if e else 1 - v) * (w if t else 1 - w)
                    if abs(g) > 1.3:
                        o[i, j, k] = g
                        continue
                o[i, j, k] = body(xs[i], ys[j], zs[k], cones, G, inst, hole, ridge, top, seed)
    return o


def frame(blocks):
    """Leva metros para contas de bloco de fratura."""
    a, b = np.radians(blocks[3:])
    z = np.array([[np.cos(a), np.sin(a), 0], [-np.sin(a), np.cos(a), 0], [0, 0, 1]])
    x = np.array([[1, 0, 0], [0, np.cos(b), np.sin(b)], [0, -np.sin(b), np.cos(b)]])
    return (x @ z) / np.array(blocks[:3])[:, None]


def plates(F, axes, J, r):
    """Um plano por bloco: rente à massa naquele ponto, um pouco tombado e empurrado ao acaso."""
    o, h = np.array([a[0] for a in axes]), axes[0][1] - axes[0][0]
    u = np.array([[a[-i] for a, i in zip(axes, c)] for c in np.ndindex(2, 2, 2)]) @ J.T
    lo = np.floor(u.min(0)) - 1
    n = (np.ceil(u.max(0)) + 2 - lo).astype(int)
    C = np.stack(np.meshgrid(*[np.arange(k) for k in n], indexing='ij'), -1) + 0.5 + r.uniform(-0.42, 0.42, (*n, 3))
    X = (C + lo).reshape(-1, 3) @ np.linalg.inv(J).T
    D = np.gradient(F, h)
    at = lambda A: map_coordinates(A, ((X - o) / h).T, order=1, mode='nearest')
    for _ in range(2):
        X = X - unit(np.stack([at(d) for d in D], 1)) * np.clip(at(F), -4, 4)[:, None]
    g = unit(np.stack([at(d) for d in D], 1))
    N = unit(g + 0.17 * r.normal(size=g.shape))
    off = (X * N).sum(1) + 0.17 * np.clip(r.normal(size=len(X)), -1.6, 1.6)
    return np.concatenate([C, N.reshape(*n, 3), off.reshape(*n, 1)], -1), lo


@jit
def facet(x, y, z, B, J, lo):
    """Distância até o plano do bloco em que o ponto caiu, e quanto falta para a divisa, em blocos."""
    a = J[0, 0] * x + J[0, 1] * y + J[0, 2] * z - lo[0]
    b = J[1, 0] * x + J[1, 1] * y + J[1, 2] * z - lo[1]
    c = J[2, 0] * x + J[2, 1] * y + J[2, 2] * z - lo[2]
    i, j, k = int(np.floor(a)), int(np.floor(b)), int(np.floor(c))
    first = second = 1e9
    total = plane = 0.0
    for p in range(max(0, i - 1), min(B.shape[0], i + 2)):
        for q in range(max(0, j - 1), min(B.shape[1], j + 2)):
            for r in range(max(0, k - 1), min(B.shape[2], k + 2)):
                t = B[p, q, r]
                d = (t[0] - a) ** 2 + (t[1] - b) ** 2 + (t[2] - c) ** 2
                w = np.exp(-18 * d)
                total += w
                plane += w * (t[3] * x + t[4] * y + t[5] * z - t[6])
                if d < first:
                    first, second = d, first
                elif d < second:
                    second = d
    return plane / max(total, 1e-30), (np.sqrt(second) - np.sqrt(first)) * 0.5


@pjit
def split(o, xs, ys, zs, B, J, lo, size, joints, seed):
    """Troca a massa lisa por blocos: faces planas com degraus entre elas e sulcos em parte das divisas."""
    for i in nb.prange(len(xs)):
        for j in range(len(ys)):
            x, y = xs[i], ys[j]
            # Na borda que bate as faces só se mexem uns dedos.
            lip = (1 - ramp(2.2, 4.4, abs(x))) * max(1 - ramp(0.5, 2.2, abs(y - 2.8)), 1 - ramp(0.4, 1.8, abs(y + 2.75)))
            reach = 0.75 * (1 - 0.9 * lip)
            for k in range(len(zs)):
                f, z = o[i, j, k], zs[k]
                if abs(f) > 1.1:
                    continue
                wx = x + 0.42 * lump(x, y, z, 1.9, seed + 20) + 0.07 * lump(x, y, z, 0.5, seed + 21)
                wy = y + 0.42 * lump(x, y, z, 1.9, seed + 22) + 0.07 * lump(x, y, z, 0.5, seed + 23)
                wz = z + 0.42 * lump(x, y, z, 1.9, seed + 24) + 0.07 * lump(x, y, z, 0.5, seed + 25)
                p, e = facet(wx, wy, wz, B, J, lo)
                # Partes mais gastas ficam redondas.
                worn = ramp(-0.15, 0.5, lump(x, y, z, 5.5, seed + 26) + 0.4 * lump(x, y, z, 2.2, seed + 27))
                # O sulco é em V: em poucas divisas e ao longo das fraturas longas.
                cut = ramp(0.1, 0.6, lump(x, y, z, 3.4, seed + 30)) * (1 - min(1.0, e * size / 0.2)) ** 2
                for t in range(len(joints)):
                    Q = joints[t]
                    d = Q[0] * x + Q[1] * y + Q[2] * z - Q[3] + 0.5 * lump(x, y, z, 2.6, seed + 40 + t) + 0.12 * lump(x, y, z, 0.7, seed + 50 + t)
                    cut = max(cut, ramp(-0.5, 0.3, lump(x, y, z, 2.4, seed + 60 + t)) * (1 - min(1.0, abs(d) / 0.2)) ** 2)
                o[i, j, k] = f + (min(max(p, f - reach), f + reach) - f) * (0.95 - 0.5 * worn) + 0.5 * cut * (1 - 0.7 * lip)


# ---------------------------------------------------------------- escultura


def turn(r):
    w, x, y, z = unit(r.normal(size=4))
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def cover(v, r, base, xs, ys, zs, G):
    """Cobre a frente do maciço com rochas escaneadas encaixadas; só um pouco de cada uma aparece."""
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
        R = r.uniform(1.6, 2.8) if mid else r.uniform(*v['size']) * (1 - 0.45 * i / 6000)
        if any((x - a) ** 2 + (y - b) ** 2 < (0.4 * (R + c)) ** 2 for a, b, c in taken):
            continue
        taken.append((x, y, R))
        a, M = r.choice(len(ROCKS), p=[0.38, 0.16, 0.20, 0.04, 0.06, 0.06, 0.08, 0.02]), turn(r)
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


def relax(a, p, q, times):
    """Espalha os vértices por igual sem sair da superfície: a grade deixa triângulos finos, que riscam a luz."""
    for _ in range(times):
        n, d = normals(p, q), blur(a, p, 1) - p
        p = p + d - n * (d * n).sum(1, keepdims=True)
    return p.astype(np.float32)


def chip(p, M, J, size, tilt, step, r):
    """Lascas: cada pedacinho da face é plano, um pouco tombado e com um degrau até o vizinho. Diz quanto cada ponto anda."""
    i = r.choice(len(p), int(len(p) * 0.0022 / size**2), replace=False)
    N = unit(M[i] + tilt * r.normal(size=(len(i), 3)))
    off = (p[i] * N).sum(1) + step * np.clip(r.normal(size=len(i)), -2, 2)
    # Medidas na direção das fraturas, as lascas saem compridas e alinhadas como os blocos.
    T = J.T / np.cbrt(np.linalg.det(J))
    u = p + 0.16 * size * np.stack([fbm(p, 0.7 * size, k, 2) for k in (1, 2, 3)], 1)
    d, j = cKDTree(p[i] @ T).query(u @ T, k=4, workers=2)
    w = np.exp(-26 * (d**2 - d[:, :1] ** 2) / size**2)
    plane = np.einsum('ni,nki->nk', p, N[j]) - off[j]
    return -(w * plane).sum(1) / w.sum(1)


def arch(k):
    """Malha densa de um portal, com uns 5 cm entre vértices."""
    v = ARCHES[k]
    r = np.random.default_rng(v['seed'])
    G = np.stack([cached(f'grade-{n}', lambda: grid(n))['d'] for n in ROCKS])
    cones = np.array([[*a[:4], *b[:4], (a[4] + b[4]) / 2] for t in v['tubes'] for a, b in zip(t, t[1:])], float)
    rest = [np.array(v['hole'], float), np.array(v['ridge'], float), v['top'], v['seed']]
    coarse, fine = ((np.arange(-24, 24, h), np.arange(-13, 20, h), np.arange(-3.6, 9.6, h)) for h in (COARSE, FINE))
    none = np.zeros((0, 0, 0), np.float32)
    inst = cover(v, r, field(*coarse, none, cones, G, np.zeros((0, 14)), *rest), *coarse, G)
    f = field(*coarse, none, cones, G, inst, *rest)
    J = frame(v['blocks'])
    B, lo = plates(f, coarse, J, r)
    f = field(*fine, f, cones, G, inst, *rest)
    split(f, *fine, B, J, lo, np.mean(v['blocks'][:3]), np.array(v['joints'], float), v['seed'])
    assert min(f[:, :, -1].min(), f[:, -1].min(), f[[0, -1]].min()) > 0, 'a rocha passou da grade e ficaria aberta'
    f = gaussian_filter(f, 0.6)
    # Lascas finas demais somem.
    f = np.maximum(f, gaussian_filter(f, 0.5 / FINE) - 0.17)
    p, q = marching_cubes(f, 0)[:2]
    p, q = main_parts((p * FINE + [a[0] for a in fine]).astype(np.float32), q.astype(np.int32))
    # As costas nunca aparecem.
    p, q = compact(p, q[~((normals(p, q)[q].mean(1)[:, 2] < -0.75) | (p[q].mean(1)[:, 2] < -3.3))])
    p = relax(links(len(p), q), p, q, 4)
    p, q = subdivide(p, q)
    a, s = links(len(p), q), k * 100
    p = relax(a, p, q, 2)
    M = mass(normals(p, q), a, 8)
    # Na borda que bate e debaixo da poeira o relevo é menor.
    x, y = np.abs(p[:, 0]), p[:, 1]
    lip = (1 - smooth(2.2, 4.5, x)) * np.maximum(1 - smooth(0.3, 2, np.abs(y - 2.8)), 1 - smooth(0.3, 1.6, np.abs(y + 2.75)))
    dust = smooth(0.72, 0.92, M[:, 1])
    move = lambda p, M, d, a, b: (p + M * (d * (1 - a * dust) * (1 - b * lip))[:, None]).astype(np.float32)
    rough = smooth(-0.35, 0.45, fbm(p, 4.5, s + 1, 3))
    d = (0.4 + 0.6 * rough) * np.clip(chip(p, M, J, 1.1, 0.2, 0.05, r), -0.17, 0.17)
    d += (0.35 + 0.8 * rough) * (0.09 * wrap(p, M, height('rock_face_03'), 12, 0.4, 0.13) + 0.035 * wrap(p, M, height('rock_boulder_dry'), 6.3, 1.1, 0.57))
    p = move(p, M, d, 0.6, 0.55)
    M = mass(normals(p, q), a, 4)
    d = smooth(-0.35, 0.45, fbm(p, 2.1, s + 5, 3)) * np.clip(chip(p, M, J, 0.4, 0.3, 0.02, r), -0.07, 0.07)
    d += 0.022 * rough * wrap(p, M, height('rock_boulder_dry'), 2.4, 2.3, 0.31) + 0.014 * wrap(p, M, height('rock_face_03', 0.1), 2.9, -0.7, 0.77)
    p = move(p, M, d, 0.7, 0.3)
    M = mass(normals(p, q), a, 12)
    return move(p, M, clasts(p, M, s + 50)[1], 0.6, 0.7), q


def stones(k):
    """Pedras caídas ao pé do lado direito, com o chão em y = 0: poucas grandes, muitas pequenas."""
    r = np.random.default_rng(700 + k)
    names = ['boulder_01', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'moon_rock_02', 'moon_rock_06', 'moon_rock_04']
    src = {n: main_parts(*scan(n)) for n in names}
    P, Q, taken, count = [], [], [], 0
    for R in sorted(np.minimum(2.0, 0.3 * (1 - r.random(36)) ** (-1 / 1.35)), reverse=True)[:18]:
        for _ in range(60):
            x = r.uniform(5, 15)
            z = 5.2 + r.exponential(1.4) + 0.2 * R - 0.2 * max(0, x - 11)
            if all((x - a) ** 2 + (z - b) ** 2 > (0.8 * (R + c)) ** 2 for a, b, c in taken):
                break
        taken.append((x, z, R))
        v, f = src[names[r.choice(len(names), p=[0.30, 0.22, 0.22, 0.1, 0.08, 0.08])]]
        v = (v / np.linalg.norm(v, axis=1).max() @ turn(r).T * [1, r.uniform(0.75, 1), 1] * R).astype(np.float32)
        # A rocha escaneada vem com triângulos grandes: eles se dividem até uns 4 cm e ganham as mesmas lascas do portal.
        while np.sqrt(faces(v, f)[2].mean()) > 0.03:
            v, f = subdivide(v, f)
        a = links(len(v), f)
        v = relax(a, v, f, 3)
        M = mass(normals(v, f), a, 6)
        d = np.clip(chip(v, M, np.eye(3), 0.6 * R, 0.1, 0.01 * R, r), -0.06 * R, 0.06 * R) + np.clip(chip(v, M, np.eye(3), 0.2 * R, 0.16, 0.006 * R, r), -0.02 * R, 0.02 * R)
        at = v + r.uniform(0, 50, 3)
        d += min(1, R) * (0.009 * wrap(at, M, height('rock_boulder_dry'), 1.9, 2.3, 0.31) + 0.018 * wrap(at, M, height('rock_face_03'), 5, 0.4, 0.13))
        v = v + M * d[:, None]
        low, high = v[:, 1].min(), v[:, 1].max()
        v = v + [x, -low - 0.44 * (high - low), z]
        P.append(v)
        Q.append(f[v[f][:, :, 1].max(1) > -0.3] + count)
        count += len(v)
    return compact(np.vstack(P).astype(np.float32), np.vstack(Q))


# ---------------------------------------------------------------- luz


def scene(p, q):
    s = EmbreeScene()
    TriangleMesh(s, p.astype(np.float32)[q])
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


def bounce(p, q, sc, N, S, rays=24):
    """Luz que o chão e a própria rocha devolvem, em um salto. O céu da Lua não devolve nada."""
    rng = np.random.default_rng(0)
    out = np.zeros((len(p), 2), np.float32)
    X = unit(np.cross(N, np.where(np.abs(N[:, :1]) > 0.7, [[0, 1, 0]], [[1, 0, 0]])))
    Y = np.cross(N, X)
    for k in range(rays):
        g = (k + rng.random(len(N))) / rays
        a = 2 * np.pi * ((k * 0.618034 + rng.random(len(N)) * 0.9) % 1)
        D = X * (np.sqrt(g) * np.cos(a))[:, None] + Y * (np.sqrt(g) * np.sin(a))[:, None] + N * np.sqrt(1 - g)[:, None]
        r = hit(sc, p + N * 0.03, D)
        t = r['primID']
        m = t >= 0
        out[~m & (D[:, 1] < -0.02)] += DUST * SUN[1] * 1.4
        b = np.c_[r['u'][m], r['v'][m]]
        for c in (0, 1):
            out[m, c] += ROCK * mixed(S[c], q, t[m], b)
    return out / rays / 0.045


def dense(k):
    """Peça densa com tudo o que não depende da folha."""
    p, q = arch(k) if k < len(ARCHES) else stones(k)
    log('esculpiu', k, len(p))
    a, sc = links(len(p), q), scene(p, q)
    N = normals(p, q)
    hollow = np.einsum('ni,ni->n', blur(a, p, 12) - p, N) / 0.05
    light = blur(a, bounce(p, q, sc, N, [sunlight(sc, p, N, s) for s in SUNS]), 5)
    return dict(p=p, q=q, N=N, M=mass(N, a, 14), hollow=hollow.astype(np.float32), light=light.astype(np.float32))


# ---------------------------------------------------------------- malha leve e recortes

# Por onde a câmera passa, a partir do meio do vão: uns 2 m acima da nave, e nos últimos 24 m ela se ajeita ao vão.
NEAR_CAMS = [
    (0, y, z)
    for ys, zs in (((-6, -1, 2.5, 6, 9), (110, 70, 46, 32, 24)), ((-2.5, 0, 2.2, 4), (19, 15, 11, 8)), ((-1.9, 0, 1.9), (5.5, 3.5, 2, 0.8)))
    for z in zs
    for y in ys
]
FAR_CAMS = [(0, y, z) for z in (240, 130) for y in (-5, 0, 7)]
# O meio do vão na altura de cada peça: as pedras do pé têm a origem no chão, e a câmera passa uns 6 m acima.
LOW = (0, 6)


def seen(p, q, far, low):
    """Diz que triângulos a câmera (sempre vinda da frente, pelo meio) ou o sol alcançam, e os vizinhos deles."""
    p = p - [0, low, 0]
    c, n, _ = faces(p, q)
    keep, sc = np.zeros(len(q), bool), scene(p, q)
    spots = [c.mean(1)] + [c[:, k] * 0.9 + c.mean(1) * 0.1 for k in range(3)]

    def look(i, to):
        for P in spots:
            if not len(i):
                return
            d = unit(to(P[i]))
            v = free(sc, P[i] + n[i] * 0.03 + d * 0.03, d)
            keep[i[v]] = True
            i = i[~v]

    for cam in FAR_CAMS if far else NEAR_CAMS:
        look(np.flatnonzero((((cam - spots[0]) * n).sum(1) > 0) & ~keep), lambda P: cam - P)
    for s in () if far else SUNS:
        look(np.flatnonzero((n @ s > 0) & ~keep), lambda P: np.broadcast_to(s, P.shape))
    q = np.unique(p, axis=0, return_inverse=True)[1].reshape(-1)[q]
    near = np.zeros(len(p), bool)
    near[q[keep]] = True
    return near[q].any(1) & (c[:, :, 1].max(1) > -12.9)


def thin(p, q, n):
    """Simplifica em etapas: de uma vez só, a conta para antes do alvo."""
    while len(q) > n * 1.06:
        k = len(q)
        p, q = fs.simplify(p, q, target_count=int(max(n, k / 12)), agg=7)
        if len(q) > k * 0.97:
            break
    return p, q


_simplify = meshoptimizer.simplifier.lib.meshopt_simplifyWithAttributes
_simplify.restype = ctypes.c_size_t
_simplify.argtypes = [ctypes.c_void_p] * 2 + [ctypes.c_size_t, ctypes.c_void_p] + [ctypes.c_size_t] * 2 + [ctypes.c_void_p, ctypes.c_size_t] * 2 + [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_float, ctypes.c_uint, ctypes.c_void_p]


def reduce(p, q, tris, far, stone):
    """
    Simplifica só trocando a lista de triângulos: as costuras da folha continuam fechadas. No portal, lasca que viraria farelo
    some (8). O monte de pedras se reduz pedra por pedra, cada uma com o seu quinhão: junto, o simplificador apagava as menores
    inteiras e o monte encolhia à vista na troca de longe para perto.
    """
    q, p = np.ascontiguousarray(q, np.uint32), np.ascontiguousarray(p, np.float32)
    # De perto, a beirada do vão no caminho da nave fica como está: a borda visível tem de ser a que bate.
    x, y, z = np.abs(p).T
    lip = np.ascontiguousarray((x < 2.1) & (abs(y - 2.7) < 0.35) & (z < 2) & (not far), np.uint8)

    def fewer(q, tris):
        q = np.ascontiguousarray(q).ravel()
        out = np.zeros_like(q)
        k = _simplify(out.ctypes.data, q.ctypes.data, len(q), p.ctypes.data, len(p), 12, None, 0, None, 0, lip.ctypes.data, tris * 3, 0.5, 0 if stone else 8, None)
        return out[:k].reshape(-1, 3).astype(np.int32)

    if not stone:
        return fewer(q, tris)
    each = pebbles(p, q)
    share = np.bincount(each) * tris / len(q)
    return np.vstack([fewer(q[each == k], max(10, round(n))) for k, n in enumerate(share)])


def pebbles(p, q):
    """De que pedra é cada triângulo."""
    u, at = np.unique(np.round(p, 5), axis=0, return_inverse=True)
    w = at.ravel()[q]
    joined = coo_matrix((np.ones(len(w) * 2), (w[:, :2].ravel(), w[:, 1:].ravel())), (len(u), len(u)))
    return np.unique(connected_components(joined)[1][w[:, 0]], return_inverse=True)[1]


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


def flatten(p, q, uv, chart):
    """Desestica os recortes: na folha, cada triângulo procura a forma e o tamanho que tem na pedra (ARAP)."""
    n, i, j = len(p), q.ravel(), q[:, [1, 2, 0]].ravel()
    e = p[q[:, [1, 2, 0]]] - p[q]
    x = unit(e[:, 0])
    y = np.cross(unit(np.cross(e[:, 0], e[:, 1])), x)
    e = np.stack([(e * x[:, None]).sum(2), (e * y[:, None]).sum(2)], 2)
    # Cada lado pesa a cotangente do canto oposto.
    a, b = -e[:, [1, 2, 0]], e[:, [2, 0, 1]]
    w = np.maximum((a * b).sum(2) / np.maximum(np.abs(a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]), 1e-9), 0.01)
    W = coo_matrix((w.ravel(), (i, j)), (n, n))
    W = (W + W.T).tocsr()
    # Um ponto de cada recorte fica preso onde está.
    pin = np.zeros(n)
    pin[np.unique(chart, return_index=True)[1]] = 1
    solve, start = splu((diags(np.asarray(W.sum(1)).ravel() + pin) - W).tocsc()).solve, uv * pin[:, None]
    for _ in range(5):
        S = np.einsum('te,tei,tej->tij', w, uv[q[:, [1, 2, 0]]] - uv[q], e)
        t = np.arctan2(S[:, 1, 0] - S[:, 0, 1], S[:, 0, 0] + S[:, 1, 1])
        c, s = np.cos(t)[:, None], np.sin(t)[:, None]
        r = np.stack([c * e[..., 0] - s * e[..., 1], s * e[..., 0] + c * e[..., 1]], 2).reshape(-1, 2) * w.reshape(-1, 1)
        uv = solve(start + np.stack([np.bincount(j, r[:, k], n) - np.bincount(i, r[:, k], n) for k in (0, 1)], 1))
    return uv


def unwrap(p, q, small, low):
    """Vértices repetidos nas costuras, triângulos, coordenadas em metros e o recorte de cada vértice. `low`: altura da câmera."""
    side, (count, l) = charts(p, q, small)
    u, i = np.unique(q.astype(np.int64) * count + l[:, None], return_inverse=True)
    v, chart = u // count, u % count
    of = np.zeros(count, int)
    of[l] = side
    uv = np.zeros((len(v), 2))
    for k in range(5):
        m = of[chart] == k
        uv[m] = project(p[v[m]], k)
    q = i.reshape(-1, 3)
    # O que a câmera vê mais de perto, em volta do vão, ganha mais texels.
    x, y = (np.bincount(chart, p[v, k]) / np.bincount(chart) for k in (0, 1))
    return v, q, flatten(p[v], q, uv, chart) * np.clip(9 / np.hypot(x, y - low), 0.8, 1.45)[chart, None], chart


PAGE, PAGES = 2048, 2


def pack(parts):
    """Encaixa os recortes de todas as peças em duas folhas lado a lado, no maior tamanho que couber."""

    def go(scale):
        at = xatlas.Atlas()
        for _, _, q, uv, chart in parts:
            at.add_uv_mesh(uv.astype(np.float32), q.astype(np.uint32), chart[q[:, :1]].astype(np.uint32))
        o = xatlas.PackOptions()
        o.padding, o.resolution, o.texels_per_unit, o.bilinear, o.rotate_charts = 6, PAGE, scale, True, True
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
        spin = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
        out.append((v[vm], q.astype(np.int32), uv, (spin * np.bincount(of, spin)[of] > 0) & (page[q] < PAGES).all(1)))
    log('folha:', round(lo, 1), 'texels por metro, uso', round(at.utilization, 2))
    return out


# ---------------------------------------------------------------- cor e assado


def clasts(P, M, seed):
    """Pedaços de outra rocha presos na brecha: quanto cada um clareia ou escurece, e quanto salta ou afunda.
    Quase todos estão rentes à parede; uns saltam, outros caíram e deixaram o buraco."""
    r, n = np.random.default_rng(seed), 42000
    C, R = r.uniform([-20, -14, -4], [20, 15, 9], (n, 3)), np.minimum(0.07 * (1 - r.random(n)) ** (-1 / 1.75), 0.75)
    luck = r.random(n)
    gone = (luck > 0.86) & (R > 0.1) & (R < 0.45)
    proud = np.where(luck < 0.14, r.uniform(0.15, 0.5, n), 0.04) * (R > 0.1)
    value = np.where(gone, -0.1, np.where(r.random(n) < 0.6, r.uniform(0.12, 0.5, n), r.uniform(-0.4, -0.12, n)))
    A = np.array([turn(r) for _ in range(n)]) / (R[:, None] * r.uniform(0.6, 1.25, (n, 3)))[:, :, None]
    facets = unit(r.normal(size=(13, 3))) / r.uniform(0.84, 1.1, (13, 1))
    shade, up = np.zeros((2, len(P)), np.float32)
    for lo, hi in ((0.07, 0.14), (0.14, 0.3), (0.3, 0.8)):
        s = np.flatnonzero((R >= lo) & (R <= hi))
        d, i = cKDTree(C[s]).query(P, k=3, distance_upper_bound=hi * 1.5, workers=2)
        for k in range(3):
            m = np.isfinite(d[:, k])
            j = s[i[m, k]]
            u, v = (np.einsum('nij,nj->ni', A[j], x) for x in (P[m] - C[j], M[m]))
            l = np.maximum.reduce([np.linalg.norm(u, axis=1), *(u @ f for f in facets)]) + 0.15 * fbm(P[m], 0.3, seed + 9, 2)
            shade[m] += (value[j] - shade[m]) * (1 - smooth(0.9, 1.02, l))
            # Salta no máximo até a face de fora do pedaço; em volta fica uma vala.
            a, b = (v * v).sum(1), (u * v).sum(1)
            out = (np.sqrt(np.maximum(b * b - a * ((u * u).sum(1) - 1), 0)) - b) / a
            round_ = R[j] * np.sqrt(np.clip(1 - l * l, 0, 1))
            h = np.where(l < 1, np.clip(out, 0, round_) * proud[j], -0.2 * R[j] * (1 - smooth(1, 1.25, l)) * np.minimum(proud[j] * 2, 1))
            h = np.where(gone[j], -0.55 * round_, h)
            up[m] = np.where(np.abs(h) > np.abs(up[m]), h, up[m])
    return shade, up


@pjit
def rim(P, hole):
    o = np.empty(len(P))
    for i in nb.prange(len(P)):
        o[i] = abs(opening(P[i, 0], P[i, 1], hole))
    return o


def albedo(P, M, N, hollow, k):
    """Claridade da rocha em cada ponto e quanto de poeira está pousada ali."""
    s, mid = k * 100, fbm(P, 1.5, k * 100 + 40, 3)
    a = 0.3 * fbm(P, 7, s + 30, 3) + 0.17 * mid + 1.8 * clasts(P, M, s + 50)[0]
    a += 0.18 * wrap(P, M, tone('rock_boulder_dry'), 2.4, 2.3, 0.31) + 0.16 * wrap(P, M, tone('rock_face_03'), 12, 0.4, 0.13)
    a = ROCK * np.exp(a) * (1 - 0.5 * smooth(0, 1, hollow))
    if k < len(ARCHES):
        # A beirada do vão quebrou há menos tempo: mais clara.
        a *= 1 + 0.3 * (1 - smooth(0.1, 1.1, rim(P.astype(float), np.array(ARCHES[k]['hole'], float)) + 0.5 * mid))
    d = smooth(0.50, 0.80, 0.5 * N[:, 1] + 0.5 * M[:, 1] + 0.16 * fbm(P, 0.9, s + 60, 3) + 0.1 * smooth(0, 1, hollow))
    return a * (1 - d) + DUST * (1 + 0.05 * mid) * d, d


def tint(P, d, k):
    """Cinza um pouco quente, com raras manchas de ferrugem; a poeira tem a cor do chão."""
    w = fbm(P, 6, k * 100 + 70, 3)
    rust = smooth(0.25, 0.8, fbm(P, 2.4, k * 100 + 80, 3) + 0.25 * w)[:, None] * 0.5
    c = np.array([1.035, 0.998, 0.962]) + w[:, None] * [0.025, 0, -0.03]
    c = c * (1 - rust) + c * [1.2, 0.98, 0.78] * rust
    return c * (1 - d[:, None]) + np.array([0.98, 1, 1.05]) * d[:, None]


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


def bake(k, D, p, q, uv, paint, flat, sheet, done):
    """Assa a peça na folha: R = sol e sombra, G = o mesmo com a peça espelhada, B = claridade da rocha."""
    H, W = done.shape
    dp, dq = D['p'], D['q']
    sc, n, tree, corner = scene(dp, dq), normals(p, q), cKDTree(dp), np.empty(len(dp), int)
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
            d = [np.where(tries[0]['primID'] >= 0, 0, 9)]
        else:
            tries = [hit(sc, P - N * g * 1e-3, N * g) for g in (1, -1)]
            d = [np.where(r['primID'] >= 0, r['tfar'], 9) for r in tries]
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
            a, _ = albedo(P, unit(mixed(D['M'], dq, t, b)), N, mixed(D['hollow'], dq, t, b), k)
            sheet.reshape(-1, 3)[at, 2] = np.sqrt(np.clip(a / 0.2, 0, 1))
            done.ravel()[at] = True
    m = count > 0
    sheet.reshape(-1, 3)[m, :2] = light[m] / count[m, None]


def build():
    """Malhas com as coordenadas da folha, e a folha."""
    parts = []
    for k in range(COUNT):
        D, stone = cached(f'densa-{k}', lambda: dense(k)), k >= len(ARCHES)
        p, q = thin(D['p'], D['q'], NEAR[2][stone])
        parts.append((k, False, D, (p, *unwrap(p, q, 0.12 if stone else 0.5, LOW[stone]))))
        p, q = compact(p, reduce(p, q, FAR[2][stone], True, stone))
        # A distante é um recorte só, visto de frente.
        parts.append((k, True, D, (p, np.arange(len(p)), q, p[:, :2] * 1.1, np.zeros(len(p), int))))
        log('malha', k, [len(x[3][2]) for x in parts[-2:]], 'recortes', parts[-2][3][4].max() + 1)
    H, W = PAGE, PAGE * PAGES
    sheet, done, out = np.zeros((H, W, 3), np.float32), np.zeros((H, W), bool), {}
    for i, ((k, far, D, (p, *_)), (v, q, uv, paint)) in enumerate(zip(parts, pack([x[3] for x in parts]))):
        bake(k, D, p[v], q, uv, paint, far, sheet, done)
        near = cKDTree(D['p']).query(p)[1]
        d = albedo(p, D['M'][near], D['N'][near], D['hollow'][near], k)[1]
        n = D['M'][near] if far else normals(p, v[q])
        color = np.clip(np.c_[tint(p, d, k) / 1.4, d] * 255 + 0.5, 0, 255).astype(np.uint8)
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


def grain(size):
    """Ladrilho de pedra escaneada para a câmera de perto: RG = inclinação, B = claridade."""
    fit = lambda a: cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)

    def slope(name):
        n = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'nor.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 * 2 - 1
        n = fit(n)
        s = -n[..., :2] / np.maximum(n[..., 2:], 0.2) * [1, -1]
        return s - gaussian_filter(s, (0.06 * size, 0.06 * size, 0), mode='wrap')

    s = 0.8 * slope('rock_face_03') + 0.55 * slope('moon_macro_01')
    # Furo é escuro e quina é clara: a altura entra na claridade.
    t = 0.6 * fit(tone('rock_face_03', 0.06)) + 0.4 * fit(tone('rock_boulder_dry', 0.06)) + 0.5 * fit(height('rock_face_03', 0.02)) + 0.4 * fit(height('rock_boulder_dry', 0.04))
    return (np.clip(np.dstack([s * 0.5, t * 0.15]) + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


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


def published(tier):
    """As peças de um nível como estão em public, no formato que `glb` escreve."""
    raw = (OUT / f'portais-{tier}.glb').read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    head, blob = json.loads(raw[20 : 20 + size]), raw[28 + size :]

    def view(i):
        m = head['bufferViews'][i]['extensions']['EXT_meshopt_compression']
        data, n, stride = blob[m['byteOffset'] :][: m['byteLength']], m['count'], m['byteStride']
        if m['mode'] == 'TRIANGLES':
            return meshoptimizer.decode_index_buffer(n, stride, data).tobytes()
        out = np.ascontiguousarray(meshoptimizer.decode_vertex_buffer(n, stride, data))
        if m.get('filter') == 'OCTAHEDRAL':
            meshoptimizer.decoder.lib.meshopt_decodeFilterOct(out.ctypes.data_as(ctypes.c_void_p), ctypes.c_size_t(n), ctypes.c_size_t(stride))
        return out.tobytes()

    def read(i):
        a = head['accessors'][i]
        kind = np.dtype({5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        wide, v = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']], head['bufferViews'][a['bufferView']]
        step = v['extensions']['EXT_meshopt_compression']['byteStride'] if a['type'] != 'SCALAR' else kind.itemsize
        x = np.ndarray((a['count'], wide), kind, view(a['bufferView']), a.get('byteOffset', 0), (step, kind.itemsize))
        return x / np.iinfo(kind).max if a.get('normalized') else x.copy()

    out = []
    for node in head['nodes']:
        part = head['meshes'][node['mesh']]['primitives'][0]
        p, n, uv, c = [read(part['attributes'][k]) for k in ('POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0')]
        p = p * node.get('scale', [1, 1, 1]) + node.get('translation', [0, 0, 0])
        out.append((node['name'], p.astype(np.float32), unit(n.astype(np.float32)), uv.astype(np.float32), np.round(c * 255).astype(np.uint8), read(part['indices']).reshape(-1, 3).astype(np.int32)))
    return out


def stones_again():
    levels = {tier: published(tier) for tier in SHEETS}
    fine = {m[0]: m for m in levels[2]}
    for tier in (1, 0):
        for i, (name, *_) in enumerate(levels[tier]):
            if name.startswith('pedras') and not name.endswith('-longe'):
                _, p, n, uv, c, q = fine[name]
                u, q = np.unique(reduce(p, q, NEAR[tier][1], False, True), return_inverse=True)
                levels[tier][i] = (name, p[u], n[u], uv[u], c[u], q.reshape(-1, 3))
    same_size(levels)
    for tier in (1, 0):
        publish(tier, levels[tier])


def same_size(levels):
    """Nenhum nível, nem a forma de longe, pode ser mais estreito ou mais baixo que os outros: na troca, um pedaço sumiria à vista."""
    sizes = {}
    for meshes in levels.values():
        for name, p, *_, q in meshes:
            x, y, _ = p[q.ravel()].T
            sizes.setdefault(name.removesuffix('-longe'), []).append([x.min(), x.max(), y.max()])
    for name, boxes in sizes.items():
        gap = np.ptp(np.array(boxes), axis=0)
        # Nas pedras, as miúdas da ponta do monte faltam de longe.
        assert gap.max() < (1.0 if 'pedras' in name else 0.6), f'{name} muda de tamanho entre os níveis (esquerda, direita, alto): {gap.round(2)} m'


def publish(tier, meshes):
    raw = WORK / f'portais-{tier}.glb'
    raw.parent.mkdir(parents=True, exist_ok=True)
    glb(raw, meshes)
    subprocess.run(['npx', '--yes', '@gltf-transform/cli@4.5.1', 'meshopt', str(raw), str(OUT / raw.name), '--level', 'high'], check=True, stdout=subprocess.DEVNULL)


def export(data):
    OUT.mkdir(parents=True, exist_ok=True)
    jpeg(OUT / 'grao.jpg', grain(1024), 14)
    jpeg(OUT / 'grao-leve.jpg', grain(512), 14)
    levels = {}
    for tier, (width, loss) in SHEETS.items():
        jpeg(OUT / f'folha-{tier}.jpg', planes(cv2.resize(data['sheet'], (width, width // 2), interpolation=cv2.INTER_AREA)), loss)
        meshes = levels[tier] = []
        for i in range(COUNT * 2):
            k, far = divmod(i, 2)
            stone = k >= len(ARCHES)
            p, n, uv, c, q = [data[f'{i}-{x}'] for x in ('p', 'n', 'uv', 'c', 'q')]
            # O que ninguém vê só sai no fim: reduzir uma malha já furada abriria os furos.
            q = reduce(p, q, (FAR if far else NEAR)[tier][stone], far, stone)
            u, q = np.unique(q[seen(p, q, far, LOW[stone])], return_inverse=True)
            p, n, uv, c, q = p[u], n[u], uv[u], c[u], q.reshape(-1, 3)
            # O pé desce mais um pouco, para alcançar o chão também onde o terreno cai para os lados.
            p[:, 1] -= 2.5 * smooth(11.5, 12.9, -p[:, 1])
            name = f'pedras{k - len(ARCHES)}' if stone else f'portal{k}'
            meshes.append((name + '-longe' * far, p, n, uv, c, q))
    same_size(levels)
    for tier, meshes in levels.items():
        publish(tier, meshes)
    for f in sorted([*OUT.glob('portais-*'), *OUT.glob('folha-*'), *OUT.glob('grao*')]):
        log(f.name, f.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    if sys.argv[2:] == ['pedras']:
        stones_again()
    else:
        download()
        export(cached('assado', build))
