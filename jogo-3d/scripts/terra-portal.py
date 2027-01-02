"""Portal da Terra: muralhas de calcário em ruínas, tomadas pela hera, com a luz assada.

Cada bloco é esculpido sozinho (campo de distância, quina gasta, lasca, trinca) e assentado em fiadas. A hera cresce por
cima, folha por folha. Depois o sol, a sombra das folhas na pedra e a luz que volta do campo são calculados com traçado de
raios e guardados numa folha de textura. Cada vértice sabe de que bloco é: é assim que a muralha se desfaz no jogo.

Uso: python -I terra-portal.py <trabalho> [python com bpy, para refazer os ramos]
Refaz public/mundos/terra/portais-*.glb, folha-*.jpg, faces-*.webp e hera-*.webp. Fontes, todas CC0: Poly Haven e ambientCG.
"""
import ctypes
import json
import struct
import subprocess
import sys
import time
import zipfile
from functools import cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.spatial import Delaunay

WORK = Path(sys.argv[1])
SRC = WORK / 'fontes'
OUT = Path(__file__).resolve().parent.parent / 'public' / 'mundos' / 'terra'
began = time.time()

# O par destes números está em src/config.ts (CFG.sun).
AZ, EL = np.radians(130), np.radians(24)
SUN = np.array([-np.sin(AZ) * np.cos(EL), np.sin(EL), -np.cos(AZ) * np.cos(EL)])
# A peça espelhada é a mesma peça com o sol do outro lado.
SUNS = (SUN, SUN * [-1, 1, 1])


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

STONES = ('large_sandstone_blocks_01', 'medieval_blocks_03')
LEAFSETS = ('LeafSet017', 'LeafSet029')


def download():
    def get(url, path):
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(['curl', '-sSfL', '-o', str(path), url], check=True)

    for name in STONES:
        if not (SRC / name / 'disp.png').exists():
            j = json.loads(subprocess.run(['curl', '-sSf', f'https://api.polyhaven.com/files/{name}'], check=True, capture_output=True).stdout)
            get(j['Diffuse']['4k']['jpg']['url'], SRC / name / 'diff.jpg')
            get(j['Displacement']['4k']['png']['url'], SRC / name / 'disp.png')
    for name in LEAFSETS:
        pack = SRC / name / f'{name}.zip'
        get(f'https://ambientcg.com/get?file={name}_2K-JPG.zip', pack)
        with zipfile.ZipFile(pack) as z:
            for f in z.namelist():
                if f.endswith('.jpg') and not (SRC / name / Path(f).name).exists():
                    (SRC / name / Path(f).name).write_bytes(z.read(f))


# ---------------------------------------------------------------- faces de pedra

# Blocos inteiros medidos nos exames (x0, x1, y0, y1, em pixels do arquivo de 4096). O ladrilho dá a volta.
BLOCKS = {
    'large_sandstone_blocks_01': [
        (1075, 2375, 300, 1268), (2395, 3640, 310, 1268), (3670, 5140, 300, 1268), (845, 2050, 1290, 2335), (2085, 3435, 1290, 2330), (3460, 4911, 1290, 2330),
        (1205, 1770, 2360, 3380), (1795, 3780, 2355, 3380), (3800, 5281, 2355, 3380), (560, 2110, 3400, 4380), (2130, 2955, 3400, 4370), (2985, 4626, 3400, 4370)],
    'medieval_blocks_03': [
        (580, 1905, 25, 805), (1945, 3165, 25, 805), (3190, 4646, 25, 805), (195, 1130, 850, 1640), (1170, 2690, 850, 1640), (2735, 3440, 850, 1640), (3480, 4251, 850, 1640),
        (95, 1530, 1685, 2485), (1568, 2325, 1685, 2485), (2365, 4156, 1685, 2485), (3905, 5351, 2535, 3315), (1290, 3055, 2535, 3315), (3090, 3870, 2535, 3315),
        (785, 2100, 3350, 4090), (2650, 4106, 3350, 4090), (45, 750, 3350, 4090), (1795, 2790, 2355, 3380), (2790, 3780, 2355, 3380)],
}
# Os dois últimos são metades do bloco mais comprido do primeiro exame: preenchem a grade.
HALVES = 2
# Colunas e linhas do atlas de faces. O par está em LIMESTONE.faces, src/worlds/terra/gates.ts.
COLS, ROWS = 6, 5


def faces_sheet(w=2048, h=1024):
    """As faces lado a lado: a claridade escaneada vezes o sol nas rugas da pedra. Devolve também a proporção e a cor média de cada uma."""
    cw, ch = w / COLS, h / ROWS
    out, shape, mean = np.zeros((h, w, 3), np.float32), [], []
    todo = [(n, r) for n in STONES for r in BLOCKS[n]]
    todo = [(STONES[0] if i >= len(todo) - HALVES else n, r) for i, (n, r) in enumerate(todo)]
    scans = {}
    for n in STONES:
        c = cv2.cvtColor(cv2.imread(str(SRC / n / 'diff.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255
        d = cv2.imread(str(SRC / n / 'disp.png'), cv2.IMREAD_UNCHANGED).astype(np.float32)
        d = (d if d.ndim == 2 else d[..., 0]) / 65535
        scans[n] = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4), d
    for i, (n, (x0, x1, y0, y1)) in enumerate(todo):
        c, d = scans[n]
        rows, cols = np.arange(y0, y1) % 4096, np.arange(x0, x1) % 4096
        c, d = c[np.ix_(rows, cols)], d[np.ix_(rows, cols)]
        left, top = round((i % COLS) * cw), round((i // COLS) * ch)
        W, H = round((i % COLS + 1) * cw) - left, round((i // COLS + 1) * ch) - top
        c, d = cv2.resize(c, (W, H), interpolation=cv2.INTER_AREA), cv2.resize(d, (W, H), interpolation=cv2.INTER_AREA)
        # Relevo miúdo, sem a barriga larga do bloco: essa é esculpida.
        d = d - cv2.GaussianBlur(d, (0, 0), 14)
        d *= 1.5 / max(d.std(), 1e-4)
        gy, gx = np.gradient(d)
        N = np.dstack([-gx * 0.55, gy * 0.55, np.ones_like(d)])
        light = np.clip(N @ SUN / np.linalg.norm(N, axis=2), 0, None) / SUN[2]
        # Sombra curta: quem está mais alto do lado do sol tapa a luz.
        shade = np.ones_like(d)
        for s in (1.5, 3, 5, 8):
            M = np.float32([[1, 0, -SUN[0] / SUN[2] * s * 0.75], [0, 1, SUN[1] / SUN[2] * s * 0.75]])
            over = cv2.warpAffine(d, M, (W, H), borderMode=cv2.BORDER_REPLICATE) - d - s * 0.75
            shade *= 1 - 0.65 * np.clip(over, 0, 1)
        grey = c @ [0.2126, 0.7152, 0.0722]
        # Calcário lavado pelo tempo: cinza, com só um resto do amarelo de cada bloco. O sol já é amarelo o bastante.
        c = grey[..., None] * [0.92, 1.0, 1.08] * 0.87 + c * 0.13
        c = c / grey.mean() * (0.6 * 0.19 + 0.4 * np.clip(grey.mean() * 0.8, 0.09, 0.3))
        # Líquen: crostas claras, comidas na borda, e uma ou outra mancha cor de ferrugem. Há pedras sem nenhum.
        x, y = np.meshgrid(np.arange(W), np.arange(H))
        spots = np.column_stack([x.ravel(), y.ravel(), np.full(W * H, 999.0 * i)])
        torn = 0.6 * fbm(spots, 7, 11, 4, 1.0).reshape(H, W) + 0.3 * d + 0.5 * cell(i, 0, 0, 5) - 0.25
        for size, rare, tone in ((46, 0.5, (0.27, 0.29, 0.25)), (17, 1.25, (0.25, 0.165, 0.055))):
            crust = 0.65 * smooth(rare, rare + 0.4, fbm(spots, size, 21 + size, 2, 1.0).reshape(H, W) + torn)[..., None]
            c = c * (1 - crust) + crust * np.array(tone) * (0.7 + 0.3 * grey / grey.mean())[..., None]
        c = c * (light * shade)[..., None]
        out[top : top + H, left : left + W] = c
        shape.append((x1 - x0) / (y1 - y0))
        mean.append(c.mean((0, 1)))
    return out, np.array(shape), np.array(mean)


def srgb(c):
    c = np.clip(c, 0, 1)
    return (np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055) * 255 + 0.5).astype(np.uint8)


# ---------------------------------------------------------------- a planta

# Medidas a partir do meio do vão, em metros: x para a direita, y para cima, z para a câmera.
LOW, SILL = -13.4, -2.66
# A frente da muralha fica em z = 2: é onde a colisão começa.
FACE = 2.0


class Plan:
    """Um portal: abertura, contorno partido e o que salta para a frente. `next`: meio do arco vizinho, de que só sobrou o começo."""

    def __init__(self, seed, half, arch, top, piers, bands=(), slits=(), lintel=None, holes=0.05, next=None):
        self.seed, self.half, self.arch, self.top, self.piers, self.bands, self.slits, self.lintel, self.holes, self.next = seed, half, arch, np.array(top, float), piers, bands, slits, lintel, holes, next
        if arch:
            spring, crown = arch
            rise = crown - spring
            self.R = (half**2 + rise**2) / (2 * rise)
            self.cy = crown - self.R

    def head(self, x):
        """Altura do alto da abertura em x."""
        if not self.arch:
            return np.full_like(np.asarray(x, float), self.lintel)
        return self.cy + np.sqrt(np.maximum(self.R**2 - np.asarray(x, float) ** 2, 0))

    def open(self, x, y):
        return (np.abs(x) < self.half) & (y > SILL) & (y < self.head(x))

    def front(self, x, y):
        """Quanto a frente avança além de FACE."""
        z = np.where((np.abs(x) > self.piers[0]) & (np.abs(x) < self.piers[1]), 0.34, 0.0)
        z = np.where(np.abs(x) >= self.piers[1], -0.25, z)
        for y0, y1, x0, x1, out in self.bands:
            z = np.where((y > y0) & (y < y1) & (x > x0) & (x < x1), z + out, z)
        return z

    def crest(self, x):
        return np.interp(x, self.top[:, 0], self.top[:, 1])

    def solid(self, x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        rock = (y < self.crest(x)) & ~self.open(x, y)
        # Embaixo do que sobrou do arco vizinho, a muralha desce em degraus.
        return rock & ((x < self.piers[1]) | (y > self.head(x - self.next)) | (y < SILL - 1.3 * (x - self.piers[1]))) if self.next else rock

    def ray(self, x, y):
        """Distância ao centro do arco mais perto."""
        return np.min([np.hypot(x - c, y - self.cy) for c in (0, self.next or 0)], 0)


# As três primeiras passam do teto mesmo com o vão na altura mais baixa; a última é leve, para os vãos altos.
PLANS = [
    # Muralha com arco, a crista roída, seteiras.
    Plan(3, 6.25, (1.5, 4.15), [(-12.7, -14), (-12.3, 1.5), (-11.7, 5.2), (-10.9, 8.3), (-9.6, 9.3), (-9.3, 13.2), (-7.0, 13.9), (-6.3, 12.6), (-5.6, 11.6), (-2.6, 11.5), (0.4, 11.4), (2.9, 11.7), (4.4, 12.2), (7.4, 11.9), (8.1, 10.2), (10.2, 9.4), (11.2, 5.6), (11.8, 2.2), (12.6, -14)],
         (6.25, 9.5), bands=[(7.05, 7.4, -12, 12, 0.22)], slits=[(-4.1, 8.4), (4.3, 8.5)]),
    # Portal de lintel com cornijas, duas torres partidas em alturas diferentes e alas que descem em degraus.
    Plan(7, 6.1, None, [(-12.8, -14), (-12.7, -8.8), (-12.2, -6.2), (-11.3, -4.9), (-10.7, -2.6), (-9.95, -1.2), (-9.85, 9.2), (-9.5, 12.6), (-8.4, 13.3), (-6.6, 13.1), (-5.7, 12.3), (-4.9, 11.35), (-1.5, 11.4), (2.6, 11.35), (4.9, 11.3), (5.8, 11.9), (7.6, 11.6), (9.0, 10.1), (9.75, 7.9), (9.8, 2.2), (10.5, 1.0), (11.2, -1.8), (12.3, -4.0), (12.8, -14)],
         (6.1, 9.9), bands=[(3.9, 4.3, -10.1, 10.1, 0.3), (6.5, 6.95, -10.2, 10.2, 0.42)], lintel=3.42, holes=0.04),
    # Torre à direita e a muralha desabada à esquerda.
    Plan(12, 6.35, (1.0, 3.95), [(-12.6, -14), (-12.2, -3.4), (-10.9, -0.6), (-9.8, 2.4), (-8.3, 4.6), (-7.2, 6.4), (-5.6, 8.1), (-4.2, 10.3), (-2.9, 11.6), (1.5, 11.9), (3.2, 12.1), (11.2, 12.1), (11.9, 11.0), (12.0, 1.0), (12.5, -14)],
         (6.35, 11.9), bands=[(8.3, 8.65, 2.9, 12.2, 0.25)], slits=[(8.9, 5.6), (8.9, 9.6), (8.9, 0.2)], holes=0.06),
    # Aqueduto partido: um arco inteiro, com o canal em cima, e à direita só o começo do seguinte.
    Plan(21, 6.2, (0.9, 4.35), [(-12.6, -14), (-12.1, -8.2), (-11.4, -5.6), (-10.6, -3.4), (-10.0, -0.4), (-9.6, 2.4), (-9.2, 4.6), (-8.2, 6.1), (-6.6, 6.9), (-5.5, 7.25), (-1, 7.2), (2.5, 7.1), (5.2, 7.3), (8.3, 7.25), (10.6, 7.1), (11.6, 6.3), (12.3, 5.2), (12.6, 3.4), (12.7, -14)],
         (6.2, 9.4), bands=[(6.1, 6.45, -10, 13, 0.28), (1.0, 1.35, -10, 9.6, 0.2)], holes=0.03, next=15.6),
]


def spread(r, a, b, mean, avoid):
    """Divide [a, b] em blocos de tamanhos diferentes, com as juntas longe das da fiada de baixo."""
    if b - a < mean * 0.45:
        return [a, b]
    best, cost = None, 1e9
    for _ in range(24):
        n = max(1, round((b - a) / mean + r.uniform(-0.6, 0.6)))
        w = r.uniform(0.55, 1.5, n)
        cuts = a + np.r_[0, np.cumsum(w / w.sum())] * (b - a)
        near = min((np.abs(np.subtract.outer(cuts[1:-1], avoid)).min() if n > 1 and len(avoid) else 1), 0.3)
        c = -near * 6 + (np.diff(cuts).max() / mean - 1.5).clip(0) * 3 + (0.5 - np.diff(cuts).min() / mean).clip(0) * 4
        if c < cost:
            best, cost = cuts, c
    return list(best)


def layout(k):
    """Blocos do portal k: centro, meia medida, giro, sorteio e o que corta cada um (o arco)."""
    plan = PLANS[k]
    r = np.random.default_rng(plan.seed)
    marks = sorted({plan.arch[0] if plan.arch else plan.lintel, *(y for b in plan.bands for y in b[:2])})
    ring = 0.78 if plan.arch else 0
    out = []
    grid = np.arange(-13, 13.01, 0.05)
    # Cada trecho da frente foi assentado por uma turma: as fiadas de um pilar não batem com as do pano de parede ao lado.
    ends = [-13.1, -plan.piers[1], -plan.piers[0], plan.piers[0], plan.piers[1], 13.1]
    for west, east in zip(ends[:-1], ends[1:]):
        edges = [SILL]
        while edges[0] > LOW:
            edges.insert(0, edges[0] - r.uniform(0.62, 1.15))
        for m in (*marks, 14.2):
            while m - edges[-1] > 1.5:
                edges.append(edges[-1] + r.uniform(0.5, 1.05))
            # O que falta até a cornija, numa fiada ou em duas.
            if m - edges[-1] > 1.05:
                edges.append(edges[-1] + (m - edges[-1]) * r.uniform(0.42, 0.58))
            edges.append(m)
        last = {}
        for y0, y1 in zip(edges[:-1], edges[1:]):
            ym, hy = (y0 + y1) / 2, (y1 - y0) / 2
            on = plan.solid(grid, ym) & (grid > west) & (grid < east)
            if ring:
                # As aduelas do arco são assentadas à parte; aqui entra o que fica por fora delas.
                on &= ~((ym > plan.arch[0]) & (plan.ray(grid, ym) < plan.R + ring * 0.55) & ((np.abs(grid) < plan.half + ring) | (grid > plan.piers[1])))
            zf = plan.front(grid, ym)
            cut = np.flatnonzero((np.diff(on.astype(int)) != 0) | (on[1:] & (np.abs(np.diff(zf)) > 0.05)))
            joints = {}
            for s in np.split(np.arange(len(grid)), cut + 1):
                if not on[s[0]] or len(s) < 5:
                    continue
                a, b, z = grid[s[0]] - 0.025, grid[s[-1]] + 0.025, FACE + zf[s[len(s) // 2]]
                row = 0
                while z > -FACE + 0.3:
                    deep = min(r.uniform(0.8, 1.2), z + FACE)
                    if z - deep < -FACE + 0.5:
                        deep = z + FACE
                    cuts = spread(r, a, b, 0.75 + hy * 1.75, np.array(last.get(row, [])))
                    joints.setdefault(row, []).extend(cuts[1:-1])
                    for xa, xb in zip(cuts[:-1], cuts[1:]):
                        # Aqui e ali o pedreiro completou a fiada com duas pedras baixas.
                        part = [0, r.uniform(0.38, 0.62), 1] if r.random() < (0.3 if hy > 0.45 else 0.07) and hy > 0.3 else [0, 1]
                        for v0, v1 in zip(part[:-1], part[1:]):
                            out.append([(xa + xb) / 2, y0 + (v0 + v1) * hy, z - deep / 2, (xb - xa) / 2, (v1 - v0) * hy, deep / 2, 0, row, 0])
                    z -= deep
                    row += 1
            last = joints
    if ring:
        # Aduelas: um leque de blocos em volta do arco, mais fundos que largos.
        end = np.arcsin(min(plan.half / plan.R, 1))
        n = 2 * round(plan.R * end / 0.62 / 2) * 2 + 1
        for c, z in ((0, FACE), (plan.next, FACE - 0.25)):
            row = 0
            while c is not None and z > -FACE + 0.1:
                deep = min(r.uniform(0.9, 1.3), z + FACE)
                deep = z + FACE if z - deep < -FACE + 0.6 else deep
                w = r.uniform(0.8, 1.2, n)
                a = -end + np.r_[0, np.cumsum(w / w.sum())] * 2 * end
                for a0, a1 in zip(a[:-1], a[1:]):
                    t, rr = (a0 + a1) / 2, plan.R + ring / 2
                    if c + rr * np.sin(t) < 12.4:
                        out.append([c + rr * np.sin(t), plan.cy + rr * np.cos(t), z - deep / 2 + 0.06 * (row == 0), (plan.R + ring * 0.85) * np.sin((a1 - a0) / 2), ring / 2, deep / 2, -t, row, 1])
                z -= deep
                row += 1
    B = np.array(out)
    # O que o tempo derrubou: mais perto da crista partida, e um ou outro bloco da frente.
    edge = plan.crest(B[:, 0]) - B[:, 1]
    side = np.minimum(*(np.abs(np.interp(B[:, 1], *t) - B[:, 0]) for t in sides(plan)))
    path = np.abs(B[:, 0]) < 3.1
    luck = r.random(len(B))
    gone = luck < np.where(path, 0, 0.55 * np.exp(-np.maximum(edge - B[:, 4], 0) / 0.5) + 0.4 * np.exp(-side / 0.5))
    lip = (np.abs(B[:, 0]) < plan.half + 1.6) & (B[:, 1] > SILL - 1) & (B[:, 1] < plan.head(0) + 1.6)
    hole = (B[:, 7] == 0) & (luck > 1 - plan.holes) & ~lip & (edge > 1.5)
    for x, y in plan.slits:
        hole |= (B[:, 7] == 0) & (np.abs(B[:, 0] - x) < 0.3) & (np.abs(B[:, 1] - y) < 0.8)
    left = ~gone & ((B[:, 8] == 1) | (edge > -0.1))
    # Os vizinhos seguram o que está em cima de um buraco: só a crista partida derruba o que se apoiava nela.
    left[left] = standing(B[left], plan)
    return B[left & ~hole], plan


def standing(B, plan):
    """O que tem onde se apoiar. Sem isto sobrariam blocos no ar onde a crista caiu."""
    keep = np.zeros(len(B), bool)
    for i in np.argsort(B[:, 1] - B[:, 4]):
        x, y, z, hx, hy, hz = B[i, :6]
        foot = y - hy
        beam = abs(x) - hx < plan.half and SILL + 1 < foot < plan.head(0) + 0.1
        if B[i, 8] == 1 or foot < LOW + 1 or beam or plan.arch and plan.ray(x, foot) < plan.R + 1.2:
            keep[i] = True
            continue
        on = B[keep & (np.abs(B[:, 1] + B[:, 4] - foot) < 0.05)]
        rests = [np.clip(np.minimum(on[:, a] + on[:, 3 + a], c + h) - np.maximum(on[:, a] - on[:, 3 + a], c - h), 0, None) for a, c, h in ((0, x, hx), (2, z, hz))]
        keep[i] = (rests[0] * rests[1]).sum() > 0.4 * 4 * hx * hz
    return keep


def sides(plan):
    """O contorno visto de lado: x da beirada esquerda e da direita em função da altura."""
    x, y = plan.top.T
    m = np.argmax(y)
    yl, yr = np.maximum.accumulate(y[: m + 1]), np.maximum.accumulate(y[m:][::-1])
    return (yl, x[: m + 1]), (yr, x[m:][::-1])


# ---------------------------------------------------------------- raios

from embreex.mesh_construction import TriangleMesh  # noqa: E402
from embreex.rtcore_scene import EmbreeScene  # noqa: E402


def unit(n):
    return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def scene(p, q):
    s = EmbreeScene()
    TriangleMesh(s, p.astype(np.float32)[q])
    return s


def free(sc, P, D):
    return np.asarray(sc.run(P.astype(np.float32), np.broadcast_to(D, P.shape).astype(np.float32), query='OCCLUDED')) != 0


def hit(sc, P, D):
    return sc.run(P.astype(np.float32), np.broadcast_to(D, P.shape).astype(np.float32), query='INTERSECT', output=True)


CUBE = np.array([[x, y, z] for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)], float)
# Faces do bloco na ordem -x, +x, -y, +y, -z, +z, cada uma com dois triângulos voltados para fora.
FACES = np.array([[0, 4, 6, 2], [1, 3, 7, 5], [0, 1, 5, 4], [2, 6, 7, 3], [0, 2, 3, 1], [4, 5, 7, 6]])
OUTWARD = np.array([[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]], float)


def turned(v, a):
    """Gira em torno de z; `a` pode ser um ângulo por linha."""
    c, s = np.cos(a), np.sin(a)
    return np.stack([v[..., 0] * c - v[..., 1] * s, v[..., 0] * s + v[..., 1] * c, v[..., 2]], -1)


def boxes(B, grow=0.0):
    p = turned(CUBE * (B[:, None, 3:6] + grow), B[:, None, 6]) + B[:, None, :3]
    q = (FACES[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3) + np.arange(len(B))[:, None, None] * 8).reshape(-1, 3)
    return p.reshape(-1, 3), q


# De onde a câmera vê a peça: sempre de frente, pelo meio. Ela passa pelo mesmo vão que a nave.
CAMS = np.array([(0, y, z) for z in (110, 60, 36, 24, 15, 10, 6, 3.2) for y in ((-7, 0, 8) if z > 40 else (-5, -1, 3, 7) if z > 15 else (-1.8, 0, 1.8))], float)


def exposed(B):
    """Por bloco e por lado: se está solto (sem vizinho encostado) e se a câmera o vê."""
    u, v = np.meshgrid((-0.8, 0, 0.8), (-0.8, 0, 0.8))
    spots = np.zeros((6, 9, 3))
    for i, n in enumerate(OUTWARD):
        k = np.flatnonzero(n)[0]
        spots[i, :, k] = n[k]
        spots[i, :, [a for a in range(3) if a != k]] = u.ravel(), v.ravel()
    P = turned(spots[None] * B[:, None, None, 3:6], B[:, None, None, 6]) + B[:, None, None, :3]
    N = turned(np.broadcast_to(OUTWARD[None, :, None], P.shape), B[:, None, None, 6])
    sc = scene(*boxes(B, -0.004))
    flat = lambda a: a.reshape(-1, 3)
    near = hit(sc, flat(P + N * 0.002), flat(N))
    loose = ((near['primID'] < 0) | (near['tfar'] > 0.09)).reshape(len(B), 6, 9).mean(2)
    seen = np.zeros(len(B) * 54, bool)
    p, n = flat(P + N * 0.02), flat(N)
    for c in CAMS:
        i = np.flatnonzero(~seen & (((c - p) * n).sum(1) > 0))
        seen[i[free(sc, p[i], unit(c - p[i]))]] = True
    # Basta um canto descoberto para o lado existir: sem ele, a saliência de uma fiada seria um buraco.
    return loose > 0.1, seen.reshape(len(B), 6, 9).any(2)


# ---------------------------------------------------------------- a escultura de cada bloco

import numba as nb  # noqa: E402
from skimage.measure import marching_cubes  # noqa: E402

nb.set_num_threads(min(2, nb.get_num_threads()))
jit = nb.njit(cache=True, fastmath=True, inline='always')


@jit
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


@jit
def smax(a, b, k):
    h = max(k - abs(a - b), 0.0) / k
    return max(a, b) + h * h * k * 0.25


@nb.njit(parallel=True, cache=True, fastmath=True)
def carve(xs, ys, zs, half, rec, gap, wear, seed, chips, crack, arc):
    """Distância até a pedra, nas medidas do bloco. `rec`: recuo da argamassa em cada lado (zero onde há vizinho)."""
    f = np.empty((len(xs), len(ys), len(zs)), np.float32)
    s = seed * 31
    for i in nb.prange(len(xs)):
        for j in range(len(ys)):
            for k in range(len(zs)):
                x, y, z = xs[i], ys[j], zs[k]
                # Nenhuma face é plana de todo, e a quina se gasta mais aqui do que ali.
                bx = abs(x + 0.028 * noise(x * 1.1, y * 1.3, z * 1.3, s)) - half[0] + gap
                by = abs(y + 0.024 * noise(x * 1.2, y * 1.1, z * 1.3, s + 1)) - half[1] + gap
                bz = abs(z + 0.03 * noise(x * 1.2, y * 1.3, z * 1.1, s + 2)) - half[2] + gap * 0.3
                r = wear * (0.45 + 2.3 * max(0.0, noise(x * 2.1, y * 2.1, z * 2.1, s + 3)) + 0.6 * max(0.0, noise(x * 6, y * 6, z * 6, s + 4)))
                qx, qy, qz = bx + r, by + r, bz + r
                d = np.sqrt(max(qx, 0.0) ** 2 + max(qy, 0.0) ** 2 + max(qz, 0.0) ** 2) + min(max(qx, qy, qz), 0.0) - r
                # Rugas largas, carcomido e furos.
                n1 = noise(x * 2.6, y * 3.4, z * 2.6, s + 5)
                n2 = noise(x * 7.1, y * 8.3, z * 7.1, s + 6)
                n3 = noise(x * 17.0, y * 17.0, z * 17.0, s + 7)
                d += 0.016 * n1 + 0.009 * n2 + 0.005 * n3 + 0.02 * max(0.0, n2 - 0.45) * (1 + n1)
                for c in range(len(chips)):
                    d = smax(d, chips[c, 0] * x + chips[c, 1] * y + chips[c, 2] * z - chips[c, 3] + 0.03 * noise(x * 5, y * 5, z * 5, s + 8 + c) + 0.006 * n3, 0.02)
                if crack[3] > 0:
                    t = crack[0] * x + crack[1] * y - crack[2] + 0.07 * noise(x * 2.3, y * 2.3, z * 2.3, s + 20) + 0.02 * noise(x * 9, y * 9, z * 9, s + 21)
                    d = max(d, -max(abs(t) - crack[3], half[2] - 0.16 - z))
                if arc[2] > 0:
                    d = smax(d, arc[2] - np.sqrt((x - arc[0]) ** 2 + (y - arc[1]) ** 2), 0.02)
                mx = max(x - half[0] + rec[1], -x - half[0] + rec[0])
                my = max(y - half[1] + rec[3], -y - half[1] + rec[2])
                mz = max(z - half[2] + rec[5], -z - half[2] + rec[4])
                m = max(mx, my, mz) + 0.012 * noise(x * 9, y * 9, z * 9, s + 30)
                # Onde há vizinho a argamassa vai exatamente até a divisa.
                if rec[0] == 0 and -x - half[0] > -0.02 or rec[1] == 0 and x - half[0] > -0.02 or rec[2] == 0 and -y - half[1] > -0.02 or rec[3] == 0 and y - half[1] > -0.02 or rec[4] == 0 and -z - half[2] > -0.02:
                    m = max(mx, my, mz)
                f[i, j, k] = min(d, m)
    return f


def sculpt(b, loose, seen, plan, seed):
    """Um bloco: pontos no mundo, triângulos e normais, só do lado de fora."""
    r = np.random.default_rng(seed)
    half = b[3:6].copy()
    close = abs(b[0]) < plan.half + 1.5 and SILL - 1.2 < b[1] < plan.head(0) + 1.8
    step = 0.024 if close else 0.03
    arch = b[8] == 1
    rec = np.where(loose, r.uniform(0.045, 0.085, 6), 0.0)
    rec[3] = min(rec[3], 0.045)
    gap, wear = r.uniform(0.006, 0.016), r.uniform(0.028, 0.062) * (1.35 if loose.sum() > 2 else 1)
    chips = []
    for _ in range(r.choice([0, 1, 2, 3], p=[0.22, 0.33, 0.28, 0.17]) + (loose.sum() > 2)):
        # Uma lasca corta uma quina: o plano olha para fora e para a frente.
        side = np.array([r.choice([-1, 1]), r.choice([-1, 1]), 1.0]) * r.uniform([0.3, 0.3, 0.5], [1, 1, 1])
        if r.random() < 0.55:
            side[r.integers(0, 2)] = 0
        side /= np.linalg.norm(side)
        chips.append([*side, np.abs(side * half).sum() - r.uniform(0.03, 0.16)])
    a = r.uniform(0.3, 1.1) * r.choice([-1, 1])
    crack = [np.cos(a), np.sin(a), r.uniform(-0.3, 0.3) * half[0], r.uniform(0.006, 0.012) if r.random() < 0.13 and half[0] > 0.45 else 0]
    arc = [0, 0, 0]
    if plan.arch and not arch and plan.ray(*b[:2]) < plan.R + 0.78 + np.hypot(*half[:2]) and b[1] > plan.arch[0]:
        arc = [(plan.next if b[0] > plan.piers[1] else 0) - b[0], plan.cy - b[1], plan.R + 0.76]
    # Só se esculpe até onde a vista entra; o fundo do bloco some atrás dos vizinhos.
    back = -half[2] if loose[:4].any() or loose[4] else max(-half[2], half[2] - 0.3)
    ax = [np.arange(-h - 2 * step, h + 2.5 * step, step) for h in half]
    ax[2] = np.arange(back - 2 * step * (back == -half[2]), half[2] + 2.5 * step, step)
    f = carve(*ax, half, rec, gap, wear, seed, np.array(chips).reshape(-1, 4), np.array(crack), np.array(arc, float))
    if f.min() > 0:
        return None
    p, q, n, _ = marching_cubes(f, 0, spacing=(step,) * 3)
    p += [ax[0][0], ax[1][0], ax[2][0]]
    # As faces encostadas no vizinho não existem para ninguém.
    shut = np.zeros(len(p), np.int8)
    for i, o in enumerate(OUTWARD):
        if not loose[i]:
            shut |= ((p @ o > half @ np.abs(o) - 0.35 * step).astype(np.int8)) << i
    if back > -half[2]:
        shut |= ((p[:, 2] < back + step).astype(np.int8)) << 6
    q = q[(shut[q[:, 0]] & shut[q[:, 1]] & shut[q[:, 2]]) == 0]
    used, q = np.unique(q, return_inverse=True)
    p, n, q = p[used], -n[used], q.reshape(-1, 3)
    # Cada bloco assentou do seu jeito: um fio torto, um dedo para fora.
    tilt = r.normal(0, [0.009, 0.011, 0.009]) * (0.4 if arch else 1)
    R = np.array([[1, -tilt[2], tilt[1]], [tilt[2], 1, -tilt[0]], [-tilt[1], tilt[0], 1]])
    move = np.array([r.normal(0, 0.004), r.normal(0, 0.003), r.normal(0, 0.03)])
    return turned(p @ R.T + move, b[6]) + b[:3], q, turned(n @ R.T, b[6])


def stone(k):
    """A muralha inteira, densa: pontos, triângulos, normais, o bloco de cada triângulo e os blocos que alguém vê."""
    B, plan = layout(k)
    loose, seen = exposed(B)
    core = backing(B, loose)
    keep = seen.any(1)
    P, Q, N, O, n = [], [], [], [], 0
    index = np.flatnonzero(keep)
    for i, j in enumerate(index):
        made = sculpt(B[j], loose[j], seen[j], plan, plan.seed * 5000 + j)
        if made is None:
            continue
        P.append(made[0]), Q.append(made[1] + n), N.append(made[2]), O.append(np.full(len(made[1]), i, np.int32))
        n += len(made[0])
    log('esculpiu', k, len(index), 'blocos', sum(map(len, Q)) // 1000, 'mil triângulos')
    return dict(p=np.concatenate(P).astype(np.float32), q=np.concatenate(Q).astype(np.int32), n=np.concatenate(N).astype(np.float32), owner=np.concatenate(O), B=B[index], loose=loose[index], seen=seen[index], core=core)


def backing(B, loose):
    """Miolo escuro atrás das juntas: sem ele o céu apareceria por uma fresta entre dois blocos."""
    lo = np.where(loose[:, 0::2], 0.2, -0.02)
    hi = np.where(loose[:, 1::2], 0.2, -0.02)
    C = B.copy()
    C[:, 3:6] = np.maximum(B[:, 3:6] - (lo + hi) / 2, 0.02)
    C[:, :3] += turned((lo - hi) / 2, B[:, 6])
    return C


# ---------------------------------------------------------------- malhas leves

# Malha de perto, por nível: em partes de quantos metros se divide cada lado dos blocos em volta do vão (e na crista) e o dos
# outros. MITRE é uma parte só, com a moldura das quinas gastas em volta; FLAT, nem a moldura.
MITRE, FLAT = 9.0, 0.0
NEAR = {2: (0.55, MITRE), 1: (MITRE, FLAT), 0: (FLAT, FLAT)}
# Lados de projeção: frente, -x, +x, cima e baixo; e que eixos viram (u, v) em cada um.
SIDES = np.array([[0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]], float)
AXES = [(0, 1), (2, 1), (2, 1), (0, 2), (0, 2)]


def normals(p, q):
    return np.cross(p[q[:, 1]] - p[q[:, 0]], p[q[:, 2]] - p[q[:, 0]])


def stations(h, opened, cells):
    """Divisas de um lado do bloco: a beirada, o fim da quina gasta e, entre elas, `cells` partes iguais."""
    a, b = [min(0.15 if o else 0.08, 0.4 * h) for o in opened]
    return np.r_[-h, np.linspace(a - h, h - b, cells + 1), h]


def light_face(side, half, loose, part, sc, place):
    """Um lado do bloco em poucos triângulos, assentados na pedra esculpida, com as quinas gastas no lugar."""
    axis = side // 2
    u, v = [k for k in range(3) if k != axis]
    U, V = [stations(half[k], loose[2 * k : 2 * k + 2], max(1, round(2 * half[k] / part)) if part else 1) for k in (u, v)]
    i, j = np.meshgrid(np.arange(len(U)), np.arange(len(V)), indexing='ij')
    p, out = np.zeros((*i.shape, 3)), np.zeros((*i.shape, 3)) + OUTWARD[side]
    p[..., axis], p[..., u], p[..., v] = half[axis] * OUTWARD[side][axis], U[i], V[j]
    for k, at, last in ((u, i, len(U) - 1), (v, j, len(V) - 1)):
        for end, way in ((0, 2 * k), (last, 2 * k + 1)):
            # Onde há vizinho, a beirada desce até o fundo da junta; onde não há, ela é a quina com o lado seguinte.
            if loose[way]:
                out[at == end] += OUTWARD[way]
            else:
                p[at == end] -= OUTWARD[way] * 0.006
    p, out = p.reshape(-1, 3), unit(out.reshape(-1, 3))
    r = hit(sc, place(p + out * 0.3), place(out, False) * -1)
    far = np.where((r['primID'] >= 0) & (r['tfar'] < 0.75), r['tfar'] - 0.3, np.nan)
    # Onde falta pedra, a beirada vai com o meio do lado.
    far = np.where(np.isnan(far), np.nanmedian(far) if np.isfinite(far).any() else 0.05, far)
    shut = np.zeros(p.shape)
    for k, at, last in ((u, i, len(U) - 1), (v, j, len(V) - 1)):
        for end, way in ((0, 2 * k), (last, 2 * k + 1)):
            if not loose[way]:
                shut[(at == end).ravel()] += OUTWARD[way] * 0.011
    # Na junta as beiradas dos dois vizinhos descem à mesma fundura e se cruzam: não sobra fresta entre elas.
    down = p + shut - out * np.where(shut.any(1), np.maximum(far, 0.1), far)[:, None]
    a, b = len(U) - 1, len(V) - 1
    at = lambda i, j: i * (b + 1) + j
    if not part:
        # Do tamanho do bloco, na fundura em que o meio do lado está.
        outer, inner = [[at(i, j), at(a - i, j), at(a - i, b - j), at(i, b - j)] for i, j in ((0, 0), (1, 1))]
        p[outer, axis] = down[inner, axis]
        quads = np.array([outer])
    else:
        # As partes do meio e, em volta, a moldura: nas pontas ela corta em diagonal, do canto do lado ao canto de dentro.
        p = down
        rim = lambda i, last: 0 if i == 1 else last if i == last - 1 else i
        quads = [[at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] for i in range(1, a - 1) for j in range(1, b - 1)]
        for i in range(1, a - 1):
            s, e = rim(i, a), rim(i + 1, a)
            quads += [[at(s, 0), at(e, 0), at(i + 1, 1), at(i, 1)], [at(i, b - 1), at(i + 1, b - 1), at(e, b), at(s, b)]]
        for j in range(1, b - 1):
            s, e = rim(j, b), rim(j + 1, b)
            quads += [[at(0, s), at(1, j), at(1, j + 1), at(0, e)], [at(a - 1, j), at(a, s), at(a, e), at(a - 1, j + 1)]]
        # A divisa de cada quadrado é a mais curta.
        quads = np.array(quads)
        turn = np.linalg.norm(p[quads[:, 0]] - p[quads[:, 2]], axis=1) > np.linalg.norm(p[quads[:, 1]] - p[quads[:, 3]], axis=1)
        quads[turn] = np.roll(quads[turn], 1, 1)
    if np.cross(np.eye(3)[u], np.eye(3)[v]) @ OUTWARD[side] < 0:
        quads = quads[:, [0, 3, 2, 1]]
    used, q = np.unique(quads[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3), return_inverse=True)
    return place(p[used]), q.reshape(-1, 3)


def visible(p, q, o):
    """A malha só com os triângulos que a câmera alcança."""
    g = unit(normals(p, q))
    c = p[q]
    keep, sc = np.zeros(len(q), bool), scene(p, q)
    for w in ([1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8], [3, 3, 0.3], [0.3, 3, 3], [3, 0.3, 3]):
        s = (c * (np.array(w) / np.sum(w))[None, :, None]).sum(1) + g * 0.025
        for cam in CAMS:
            i = np.flatnonzero(~keep & (((cam - s) * g).sum(1) > 0))
            keep[i[free(sc, s[i], unit(cam - s[i]))]] = True
    return p, q[keep], o[keep]


def light_stone(D, tier):
    """Poucos triângulos por bloco, mais em volta do vão e na crista, e nenhum onde ninguém vê."""
    B, loose, seen = D['B'], D['loose'], D['seen']
    order = np.argsort(D['owner'], kind='stable')
    starts = np.searchsorted(D['owner'][order], np.arange(len(B) + 1))
    away = np.hypot(np.maximum(np.abs(B[:, 0]) - 6.5, 0), np.maximum(np.abs(B[:, 1] - 0.8) - 3.6, 0))
    P, Q, O, n = [], [], [], 0
    for i, b in enumerate(B):
        q = D['q'][order[starts[i] : starts[i + 1]]]
        if not len(q):
            continue
        used, q = np.unique(q, return_inverse=True)
        sc = scene(D['p'][used], q.reshape(-1, 3))
        place = lambda v, move=True: turned(v, b[6]) + (b[:3] if move else 0)
        part = NEAR[tier][0 if away[i] < 1 or loose[i, :4].sum() > 1 else 1]
        for side in np.flatnonzero(seen[i] & loose[i] & [1, 1, 1, 1, 0, 1]):
            p, q = light_face(side, b[3:6], loose[i], part, sc, place)
            P.append(p), Q.append(q + n), O.append(np.full(len(q), i, np.int32))
            n += len(p)
    return visible(np.concatenate(P), np.concatenate(Q), np.concatenate(O))


def shade(wall):
    """O vulto da muralha, que basta para a sombra no chão: o contorno em duas folhas, a 1,5 m do meio para a frente e para trás
    (o par deste número está em `clearOf`, src/worlds/kit/rock.ts). O mapa de sombra é torto e só acerta nos vértices: nenhum
    triângulo passa de uns 4 m."""
    wall = cv2.morphologyEx(wall, cv2.MORPH_CLOSE, np.ones((9, 9)))
    P, Q, n = [], [], 0
    for z in (1.5, -1.5):
        # Só contam os vãos: por um bloco que falta a luz não passa.
        loops = [a for a in cv2.findContours((wall >= z).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0] if cv2.contourArea(a) > 3000]
        solid = cv2.drawContours(np.zeros(wall.shape, np.uint8), loops, -1, 1, cv2.FILLED)
        rim = []
        for a in (cv2.approxPolyDP(loop, 4, True)[:, 0].astype(float) for loop in loops):
            for p, q in zip(a, np.roll(a, -1, 0)):
                rim.append(p + (q - p) * np.linspace(0, 1, int(np.hypot(*(q - p)) / 70) + 1, endpoint=False)[:, None])
        inner = np.stack(np.meshgrid(np.arange(35, len(wall), 65), np.arange(35, len(wall), 65)), -1).reshape(-1, 2)
        p = np.concatenate([*rim, inner[cv2.distanceTransform(solid, cv2.DIST_L2, 5)[inner[:, 1], inner[:, 0]] > 25]])
        q = Delaunay(p).simplices
        x, y = np.round(p[q].mean(1)).astype(int).T
        q = q[solid[y, x] > 0]
        P.append(np.column_stack([GRID[0] + 0.05 * p, np.full(len(p), z)])), Q.append(q + n)
        n += len(p)
    return np.concatenate(P), np.concatenate(Q)


def dark_core(D, plan, wall):
    """O miolo na malha leve: panos escuros logo atrás da pedra, para não se ver o céu por uma junta."""
    P = []

    def pane(side, level, u0, u1, v0, v1):
        axis, u, v = [(0, 2, 1), (1, 0, 2), (2, 0, 1)][side // 2]
        quad = np.zeros((4, 3))
        quad[:, axis], quad[:, u], quad[:, v] = level, (u0, u1, u1, u0), (v0, v0, v1, v1)
        P.append(quad if np.cross(quad[1] - quad[0], quad[2] - quad[0]) @ OUTWARD[side] > 0 else quad[::-1])

    # De frente: a muralha em quadrados de 25 cm, cada um na fundura que cabe atrás da pedra, juntados em retângulos.
    fine = cv2.erode(cv2.morphologyEx(wall, cv2.MORPH_CLOSE, np.ones((9, 9))), np.ones((3, 3)))[: len(wall) // 5 * 5, : len(wall) // 5 * 5] - 0.12
    deep = fine.reshape(len(fine) // 5, 5, -1, 5).min((1, 3))
    last = np.zeros(deep.shape, bool)
    for level in (1.45, 0.45, -0.55, -1.5):
        on = deep >= level
        # Cada pano passa um pouco por trás do que fica à frente dele.
        todo, near = on & ~last, on & cv2.dilate((on & ~last).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
        while todo.any():
            y, x = np.argwhere(todo)[0]
            x1 = x
            while x1 < on.shape[1] and near[y, x1]:
                x1 += 1
            while x > 0 and near[y, x - 1]:
                x -= 1
            y1 = y
            while y1 < len(on) and near[y1, x:x1].all():
                y1 += 1
            todo[y:y1, x:x1] = False
            # Na beirada da muralha, o pano ainda avança até onde houver pedra à frente dele.
            a, b, c, d = 5 * x, 5 * x1, 5 * y, 5 * y1
            for _ in range(4):
                a -= (fine[c:d, a - 1] >= level).all()
                b += (fine[c:d, b] >= level).all()
                c -= (fine[c - 1, a:b] >= level).all()
                d += (fine[d, a:b] >= level).all()
            pane(5, level, *(GRID[0] - 0.025 + 0.05 * np.array([a, b, c, d])))
        last |= on
    # Em volta do vão, um pano por lado; nos tocos acima da crista, um por fiada.
    inside = (0.15 - FACE, FACE - 0.25)
    foot = plan.arch[0] + 0.3 if plan.arch else plan.lintel + 0.3
    pane(0, plan.half + 0.25, *inside, SILL - 0.3, foot), pane(1, -plan.half - 0.25, *inside, SILL - 0.3, foot)
    pane(3, SILL - 0.25, -plan.half - 0.3, plan.half + 0.3, *inside)
    # Esses panos ficam atrás de uma junta funda. Quem passa por dentro do vão a vê de través, e na última fiada apareceria o
    # céu: um colarinho fecha o fundo dela, rente às costas da muralha.
    back = 0.05 - FACE
    pane(5, back, plan.half + 0.04, plan.half + 0.5, SILL - 0.3, foot), pane(5, back, -plan.half - 0.5, -plan.half - 0.04, SILL - 0.3, foot)
    pane(5, back, -plan.half - 0.3, plan.half + 0.3, SILL - 0.5, SILL - 0.04)
    C, seen = backing(D['B'], D['loose']), D['seen'] & ((np.abs(D['B'][:, 0]) > plan.half + 2) | (D['B'][:, 1] > plan.head(0) + 1))[:, None]
    for side in (0, 1, 3):
        axis, u, v = [(0, 2, 1), (1, 0, 2)][side // 2]
        mine = C[seen[:, side] & (C[:, 8] == 0)]
        rows = np.column_stack([mine[:, axis] + OUTWARD[side][axis] * mine[:, 3 + axis], mine[:, v] - mine[:, 3 + v], mine[:, v] + mine[:, 3 + v], mine[:, u] - mine[:, 3 + u], mine[:, u] + mine[:, 3 + u]])
        runs = []
        for r in rows[np.lexsort((rows[:, 3], *np.round(rows[:, 2::-1] / 0.07).T))]:
            if runs and np.abs(runs[-1][:3] - r[:3]).max() < 0.07 and r[3] - runs[-1][4] < 0.05:
                runs[-1][4] = max(runs[-1][4], r[4])
            else:
                runs.append(r.copy())
        for level, v0, v1, u0, u1 in runs:
            pane(side, level, u0, u1, v0, v1)
    if plan.arch:
        end = np.arcsin(min(plan.half / plan.R, 1))
        a = np.linspace(-end, end, 13)
        ring = [np.column_stack([(plan.R + 0.2) * np.sin(a), plan.cy + (plan.R + 0.2) * np.cos(a), np.full(13, z)]) for z in inside]
        P += [np.stack([ring[0][i], ring[0][i + 1], ring[1][i + 1], ring[1][i]]) for i in range(12)]
        ring = [np.column_stack([r * np.sin(a), plan.cy + r * np.cos(a), np.full(13, back)]) for r in (plan.R + 0.05, plan.R + 0.5)]
        P += [np.stack([ring[0][i], ring[0][i + 1], ring[1][i + 1], ring[1][i]]) for i in range(12)]
    else:
        pane(2, plan.lintel + 0.25, -plan.half - 0.3, plan.half + 0.3, *inside)
        pane(5, back, -plan.half - 0.3, plan.half + 0.3, plan.lintel + 0.04, plan.lintel + 0.5)
    P = np.array(P)
    return P.reshape(-1, 3), (np.array([0, 1, 2, 0, 2, 3]) + np.arange(len(P))[:, None] * 4).reshape(-1, 3)


def far_stone(B, seen):
    """De longe: as faces à vista de cada bloco, lisas. As juntas estão pintadas nas faces de pedra."""
    # Um dedo maiores, para se cruzarem: encostadas, deixariam pontos de céu na divisa.
    p = turned(CUBE * (B[:, None, 3:6] + 0.006), B[:, None, 6]) + B[:, None, :3]
    q, o = [], []
    for i in range(6):
        on = np.flatnonzero(seen[:, i])
        f = FACES[i][[0, 1, 2, 0, 2, 3]].reshape(2, 3)
        q.append((f[None] + on[:, None, None] * 8).reshape(-1, 3)), o.append(np.repeat(on, 2))
    return p.reshape(-1, 3), np.concatenate(q), np.concatenate(o)


# ---------------------------------------------------------------- a folha de luz

# A folha inteira e quantos pixels por metro ela tem. Em cima, a frente de cada muralha num quadrado de SLOT; embaixo, o resto.
SHEET_W, SHEET_H, SLOT, DENSE = 4096, 2048, 1024, 40
# A folha vai de onde o chão está com o vão no alto até a ponta da torre mais alta.
X0, Y0 = -12.8, -11.9
GUTTER = 4
# O canto da folha onde nenhuma muralha chega guarda um quadrado escuro, para o miolo. Este é o meio dele, em pixels.
DARK = 8
# De que face do bloco (na ordem de FACES) é cada lado de SIDES.
FACE_OF = np.array([5, 0, 1, 3, 2])


class Chart:
    """Um recorte da folha: um plano da muralha visto de frente, ou o teto do arco desenrolado."""

    def __init__(self, side, origin, R, lo, hi, dense=DENSE, arch=None, reach=0.16, own=None):
        self.side, self.origin, self.R, self.lo, self.hi, self.dense, self.arch = side, np.array(origin, float), R, np.array(lo, float), np.array(hi, float), dense, arch
        # Os blocos do recorte, se outra pedra encostada puder tapar a vista deles.
        self.own = own
        # De quantos metros à frente do plano se olha para a pedra.
        self.reach = reach
        self.size = np.ceil((self.hi - self.lo) * dense).astype(int) + 2 * GUTTER

    def flat(self, p):
        """Pontos do mundo no plano do recorte, em metros."""
        if self.arch:
            return np.stack([self.arch[1] * np.arctan2(p[:, 0] - self.origin[0], p[:, 1] - self.arch[0]), p[:, 2]], 1)
        return ((p - self.origin) @ self.R)[:, AXES[self.side]]

    def uv(self, p):
        a = np.clip(self.flat(p), self.lo - 0.05, self.hi + 0.05) - self.lo
        return np.stack([(self.x + GUTTER + a[:, 0] * self.dense) / SHEET_W, (self.y + self.size[1] - GUTTER - a[:, 1] * self.dense) / SHEET_H], 1)

    def rays(self, fine=2):
        """Pontos e direções que olham de frente para cada pixel, `fine` por lado."""
        w, h = self.size * fine
        u = self.lo[0] + ((np.arange(w) + 0.5) / fine - GUTTER) / self.dense
        v = self.lo[1] + (self.size[1] - GUTTER - (np.arange(h) + 0.5) / fine) / self.dense
        u, v = np.meshgrid(u, v)
        if self.arch:
            out = np.stack([np.sin(u / self.arch[1]), np.cos(u / self.arch[1]), 0 * u], -1)
            return (np.array([self.origin[0], self.arch[0], 0]) + out * (self.arch[1] - self.reach) + v[..., None] * [0, 0, 1]).reshape(-1, 3), out.reshape(-1, 3)
        P = np.zeros((h, w, 3))
        P[..., AXES[self.side][0]], P[..., AXES[self.side][1]] = u, v
        P += SIDES[self.side] * self.reach
        return self.origin + P.reshape(-1, 3) @ self.R.T, -np.broadcast_to(self.R @ SIDES[self.side], (w * h, 3))


def spin(a):
    return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])


def charts(k, B, seen):
    """Agrupa as faces vizinhas do mesmo plano. Devolve os recortes e, por bloco e lado, qual usar (-1: nenhum)."""
    plan, I = PLANS[k], np.eye(3)
    front = Chart(0, [0, 0, 3.2], I, [X0, Y0], [X0 + (SLOT - 2 * GUTTER) / DENSE, Y0 + (SLOT - 2 * GUTTER) / DENSE], reach=1.5)
    front.size[:] = SLOT
    out, which = [front], np.full((len(B), 5), -1)
    which[seen[:, 5], 0] = 0
    ring = B[:, 8] == 1
    for c, dense in ((0, DENSE), (plan.next, DENSE * 0.4)):
        soffit = np.flatnonzero(ring & seen[:, 2] & (np.abs(B[:, 0] - c) < plan.half + 1)) if c is not None else []
        if len(soffit):
            u = plan.R * np.arctan2(B[soffit, 0] - c, B[soffit, 1] - plan.cy)
            which[soffit, 4] = len(out)
            out.append(Chart(4, [c, 0, 0], I, [u.min() - 0.5, -FACE], [u.max() + 0.5, FACE + 0.1], dense, arch=(plan.cy, plan.R)))
    # A nave passa rente aos batentes, ao peitoril e ao teto do vão. O resto só se vê de longe e fica à parte.
    by = (np.abs(B[:, 0]) - B[:, 3] < plan.half + 0.1) & (B[:, 1] + B[:, 4] > SILL - 0.1) & (B[:, 1] - B[:, 4] < plan.head(0) + 0.1)
    for side in range(1, 5):
        axis = np.flatnonzero(SIDES[side])[0]
        u, v = AXES[side]
        mine = np.flatnonzero(seen[:, FACE_OF[side]] & (which[:, side] < 0))
        todo = set(mine.tolist())
        level = B[:, axis] + SIDES[side][axis] * B[:, 3 + axis]
        while todo:
            group, edge = [], [todo.pop()]
            while edge:
                i = edge.pop()
                group.append(i)
                if ring[i]:
                    continue
                near = [j for j in todo if not ring[j] and by[i] == by[j] and abs(level[i] - level[j]) < 0.12 and abs(B[i, u] - B[j, u]) < B[i, 3 + u] + B[j, 3 + u] + 0.06 and abs(B[i, v] - B[j, v]) < B[i, 3 + v] + B[j, 3 + v] + 0.06]
                todo -= set(near)
                edge += near
            g = np.array(group)
            which[g, side] = len(out)
            R = spin(B[g[0], 6])
            o = B[g[0], :3] if ring[g[0]] else np.zeros(3)
            c = np.zeros(3) if ring[g[0]] else B[g, :3]
            lo, hi = (np.atleast_2d(c - B[g, 3:6]).min(0), np.atleast_2d(c + B[g, 3:6]).max(0))
            o = o + R @ (np.eye(3)[axis] * (B[g[0], 3 + axis] * SIDES[side][axis] if ring[g[0]] else level[g].mean()))
            out.append(Chart(side, o, R, lo[[u, v]], hi[[u, v]], DENSE if by[g[0]] else DENSE * 0.4, own=g))
    return out, which


def shelve(sizes, width, top=0):
    """Arruma retângulos em prateleiras, cada uma com a altura do primeiro dela; os menores preenchem o que sobra à direita.
    Devolve o canto de cada um e a linha em que a última acaba."""
    shelves, spots = [], [None] * len(sizes)
    for i in sorted(range(len(sizes)), key=lambda i: (-sizes[i][1], -sizes[i][0])):
        w, h = sizes[i]
        s = next((s for s in shelves if s[2] >= h and s[0] + w <= width), None)
        if s is None:
            s = [0, top, h]
            shelves.append(s)
            top += h
        spots[i] = s[0], s[1]
        s[0] += w
    return spots, top


def pack(groups):
    """Arruma os recortes de todas as peças na metade de baixo da folha."""
    for k, g in enumerate(groups[: len(PLANS)]):
        g[0].x, g[0].y = k * SLOT, 0
    rest = [c for k, g in enumerate(groups) for c in (g[1:] if k < len(PLANS) else g)]
    spots, end = shelve([c.size for c in rest], SHEET_W, SLOT)
    for c, (x, y) in zip(rest, spots):
        c.x, c.y = x, y
    log('recortes', len(rest), 'até a linha', end, 'de', SHEET_H)
    assert end <= SHEET_H, 'os recortes não couberam na folha'


@nb.njit(parallel=True, cache=True)
def fbm(P, size, seed, octaves, squash):
    o = np.empty(len(P), np.float32)
    for i in nb.prange(len(P)):
        r, a, k = 0.0, 1.0, 1 / size
        for q in range(octaves):
            r += a * noise(P[i, 0] * k, P[i, 1] * k * squash, P[i, 2] * k, seed + q)
            a *= 0.5
            k *= 2.03
        o[i] = r
    return o


class Light:
    """O que chega a cada ponto: o sol dos dois lados e a luz do céu, do campo e da pedra em volta."""

    def __init__(self, D, leaves=None):
        self.p, self.q, self.n, self.owner = D['p'], D['q'], D['n'], D['owner']
        p, q = boxes(D['core'])
        self.stone = scene(np.concatenate([D['p'], p]), np.concatenate([D['q'], q + len(D['p'])]))
        self.leaves = scene(*leaves) if leaves else None

    def free(self, P, D):
        D = np.broadcast_to(D, P.shape)
        on = free(self.stone, P, D)
        if self.leaves:
            i = np.flatnonzero(on)
            on[i] = free(self.leaves, P[i], D[i])
        return on

    def normal(self, r, on):
        i, u, v = r['primID'][on], r['u'][on][:, None], r['v'][on][:, None]
        return unit(self.n[self.q[i, 0]] * (1 - u - v) + self.n[self.q[i, 1]] * u + self.n[self.q[i, 2]] * v)

    def direct(self, P, N, s, rng):
        """Sol que chega, já com a inclinação. Cada raio sai de um canto do disco do sol: a média deles é a penumbra."""
        out = np.clip(N @ s, 0, 1)
        m = np.flatnonzero(out > 0.01)
        out[m] *= self.free(P[m] + N[m] * 0.012, unit(s + rng.normal(0, 0.005, (len(m), 3))))
        return out

    def ambient(self, P, N, rays, rng):
        """Luz espalhada, em relação à do céu aberto: uma coluna por lado do sol. Pedra ao sol brilha tanto quanto o céu."""
        X = unit(np.cross(N, np.where(np.abs(N[:, :1]) > 0.7, [[0, 1, 0]], [[1, 0, 0]])))
        Y = np.cross(N, X)
        got = np.zeros((len(P), 2))
        for k in range(rays):
            g, a = (k + rng.random(len(P))) / rays, 2 * np.pi * ((k * 0.618034 + rng.random(len(P)) * 0.4) % 1)
            D = X * (np.sqrt(g) * np.cos(a))[:, None] + Y * (np.sqrt(g) * np.sin(a))[:, None] + N * np.sqrt(1 - g)[:, None]
            O = P + N * 0.015
            r = hit(self.stone, O, D)
            on = r['primID'] >= 0
            # Nada fica preto: a pedra em volta sempre devolve um resto, e a folha ao sol deixa passar quase metade do que o céu daria.
            sky = np.flatnonzero(~on)
            got += 0.2
            if self.leaves:
                through = free(self.leaves, O[sky], D[sky])
                got[sky[~through]] += 0.2
                sky = sky[through]
            got[sky] += np.where(D[sky, 1] > 0, 0.8, 0.3)[:, None]
            rock = np.flatnonzero(on & (r['primID'] < len(self.q)) & (r['tfar'] < 9))
            H, M = O[rock] + D[rock] * r['tfar'][rock][:, None], self.normal(r, rock)
            for j, s in enumerate(SUNS):
                nl = np.clip(M @ s, 0, 1)
                lit = np.flatnonzero(nl > 0.05)
                got[rock[lit], j] += 1.5 * nl[lit] * self.free(H[lit] + M[lit] * 0.012, s)
        return got / rays / (0.75 + 0.25 * N[:, 1:2])

    def bake(self, chart, seed, fine=2, rays=3):
        """Sol, sol espelhado, sombra, sombra espelhada e musgo de cada pixel do recorte; e quanto do pixel é pedra."""
        P, D = chart.rays(fine)
        raw, on = np.zeros((len(P), 5), np.float32), np.zeros(len(P), bool)
        rng = np.random.default_rng(seed)
        if chart.own is not None:
            mine = np.flatnonzero(np.isin(self.owner, chart.own))
            own = scene(self.p, self.q[mine])
        for at in range(0, len(P), 300000):
            s = slice(at, at + 300000)
            r = hit(self.stone if chart.own is None else own, P[s], D[s])
            k = np.flatnonzero((r['primID'] >= 0) & (r['primID'] < len(self.q)) & (r['tfar'] < (8 if chart.reach > 1 else 0.5)))
            H = P[s][k] + D[s][k] * r['tfar'][k][:, None]
            if chart.own is not None:
                r['primID'][k] = mine[r['primID'][k]]
            N = self.normal(r, k)
            amb = self.ambient(H, N, rays, rng)
            # O musgo gosta do que olha para cima e dos cantos úmidos, e cresce em manchas; a água que escorre deixa riscos.
            moss = 0.75 * smooth(0.2, 0.8, N[:, 1]) + 0.55 * smooth(0.8, 0.25, amb.min(1)) + 0.5 * fbm(H, 1.9, 40, 3, 0.7) + 0.2 * fbm(H, 0.22, 50, 2, 1.0) + 0.4 * fbm(H, 0.4, 60, 2, 0.12) - 0.1
            raw[k + at] = np.column_stack([self.direct(H, N, SUNS[0], rng), self.direct(H, N, SUNS[1], rng), amb, np.clip(moss, 0, 1)])
            on[k + at] = True
        w, h = chart.size
        on = on.reshape(h, fine, w, fine).swapaxes(1, 2).reshape(h, w, fine**2, 1)
        raw = (raw.reshape(h, fine, w, fine, 5).swapaxes(1, 2).reshape(h, w, fine**2, 5) * on).sum(2) / np.maximum(on.sum(2), 1)
        raw, on = raw.astype(np.float32), on.mean(2).astype(np.float32)
        # A luz espalhada muda devagar: um borrão de um pixel tira dela o chuvisco dos poucos raios.
        blur = lambda a: cv2.GaussianBlur(a, (0, 0), 0.9).reshape(h, w, -1)
        raw[..., 2:4] = blur(raw[..., 2:4] * on) / np.maximum(blur(on), 1e-6)
        return raw, on[..., 0]


def fill(a, on, steps):
    """Estica a borda de cada recorte para fora dele: o filtro da textura não pode misturar o vazio."""
    a, on = a.copy(), (on > 0).astype(np.float32)
    k = np.ones((3, 3), np.float32)
    for _ in range(steps):
        near = cv2.filter2D(on, -1, k, borderType=cv2.BORDER_CONSTANT)
        grow = (on == 0) & (near > 0)
        if not grow.any():
            break
        for c in range(a.shape[2]):
            a[..., c][grow] = (cv2.filter2D(a[..., c] * on, -1, k, borderType=cv2.BORDER_CONSTANT) / np.maximum(near, 1))[grow]
        on[grow] = 1
    a[on == 0] = a[on > 0].mean(0) if on.any() else 0
    return a


def packed(raw):
    """Sol e sombra num número só: até 0,22 é sombra, com a luz espalhada que chega ali; de 0,28 em diante, sol direto."""
    sun, amb = raw[..., :2], np.clip(raw[..., 2:4], 0, 1)
    lit = np.clip(sun / 0.03, 0, 1)
    return np.concatenate([(1 - lit) * 0.22 * amb + lit * (0.28 + 0.72 * np.clip(sun, 0, 1)), raw[..., 4:]], -1)


# ---------------------------------------------------------------- arquivos

# YCbCr a menos de uma volta: o preto e o branco da luz vão quase inteiros para o canal que o JPEG guarda melhor.
# O inverso está em PLANES e OFFSET, src/worlds/kit/rock.ts.
YCC = np.array([[0.299, 0.587, 0.114], [-0.168736, -0.331264, 0.5], [0.5, -0.418688, -0.081312]])
BASE, SPAN = np.array([64, -36, -45]), np.array([127, 72, 90])


def planes(a):
    """Três planos de 0 a 1 em cores que o JPEG aguenta."""
    return np.clip((a * SPAN + BASE) @ np.linalg.inv(YCC).T + 0.5, 0, 255).astype(np.uint8)


def jpeg(path, rgb, loss):
    """`loss`: passo da quantização. As duas cores pesam tanto quanto a claridade, ao contrário de uma foto."""
    step = loss * (1 + 0.33 * np.add.outer(np.arange(8), np.arange(8)))
    tables = [np.clip(t.ravel() + 0.5, 1, 255).astype(int).tolist() for t in (step, step * 0.64)]
    Image.fromarray(rgb).save(path, qtables=tables, subsampling=0, optimize=True, progressive=True)


def glb(path, meshes):
    """`meshes`: nome, atributos e triângulos. As normais ficam de fora: o jogo as tira dos triângulos."""
    blob, views, accessors, out = b'', [], [], []
    forms = dict(POSITION=(5126, 'VEC3'), TEXCOORD_0=(5126, 'VEC2'), TEXCOORD_1=(5126, 'VEC2'), COLOR_0=(5121, 'VEC4'))

    def add(x, component, kind, target, **more):
        nonlocal blob
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=x.nbytes, target=target))
        accessors.append(dict(bufferView=len(views) - 1, componentType=component, count=len(x), type=kind, **more))
        blob += x.tobytes() + b'\0' * (-x.nbytes % 4)
        return len(accessors) - 1

    for name, attributes, q in meshes:
        at = {}
        for key, x in attributes.items():
            component, kind = forms[key]
            more = dict(min=x.min(0).tolist(), max=x.max(0).tolist()) if key == 'POSITION' else dict(normalized=True) if key == 'COLOR_0' else {}
            at[key] = add(x.astype('<f4' if component == 5126 else 'u1'), component, kind, 34962, **more)
        out.append(dict(name=name, primitives=[dict(attributes=at, indices=add(q.astype('<u4').ravel(), 5125, 'SCALAR', 34963))]))
    head = json.dumps(dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(out))))], nodes=[dict(mesh=i, name=m['name']) for i, m in enumerate(out)], meshes=out, accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(blob))])).encode()
    head += b' ' * (-len(head) % 4)
    path.write_bytes(struct.pack('<III', 0x46546C67, 2, 28 + len(head) + len(blob)) + struct.pack('<II', len(head), 0x4E4F534A) + head + struct.pack('<II', len(blob), 0x4E4942) + blob)


# Eixos do bloco que viram (direita, alto) da face escaneada: o sol que ela já traz vem sempre da esquerda e de cima.
ACROSS = [((1, 0, 0), (0, 1, 0)), ((0, 0, -1), (0, 1, 0)), ((0, 0, -1), (0, 1, 0)), ((1, 0, 0), (0, 0, 1)), ((1, 0, 0), (0, 0, 1))]


def suit(B, shape, seed):
    """Que face escaneada veste cada lado de cada bloco, e que parte dela: a pedra não pode parecer esticada."""
    r = np.random.default_rng(seed)
    cell, crop = np.zeros((len(B), 5), int), np.zeros((len(B), 5, 4))
    for side, (a, b) in enumerate(ACROSS):
        want = np.abs(B[:, 3:6] @ np.array(a)) / np.abs(B[:, 3:6] @ np.array(b))
        for i, w in enumerate(want):
            near = np.argsort(np.abs(np.log(shape / w)))[:7]
            c = cell[i, side] = r.choice(near)
            k = w / shape[c]
            cut = 1 if 1 / 1.3 < k < 1.3 else min(k, 1 / k) * 1.15
            u0 = 0 if k >= 1 or r.random() < 0.5 else 1 - cut
            v0 = 0 if k < 1 or r.random() < 0.5 else 1 - cut
            crop[i, side] = [u0, v0, cut if k < 1 else 1, cut if k > 1 else 1]
    return cell, crop


def tints(B, seed):
    """Cada bloco veio de um canto da pedreira: uns claros, uns queimados, um ou outro avermelhado."""
    r = np.random.default_rng(seed)
    n = len(B)
    light = np.exp(r.normal(0, 0.17, n)) * np.where(r.random(n) < 0.07, 0.6, 1)
    warm = np.maximum(r.normal(0, 0.05, n), -0.03) + np.where(r.random(n) < 0.06, 0.13, 0)
    return light[:, None] * np.column_stack([1 + warm, np.ones(n), 1 - 1.4 * warm])


def looks(B, shape, seed):
    """A face e a tinta de cada bloco."""
    return (*suit(B, shape, seed), tints(B, seed))


def joined(B, seen, which, look, shape, mean):
    """A muralha como se vê de longe: cada face à vista vira um bloco. Na frente todas ficam, com a cor de cada uma; em cima e
    dos lados, que só se veem de raspão, as vizinhas do mesmo plano se juntam num bloco só, com a cor média."""
    B, ring = B.copy(), B[:, 8] == 1
    # As aduelas de trás somem: as da frente vão de fora a fora.
    B[ring, 2], B[ring, 5] = 0.03, FACE + 0.03
    M, runs = [], []
    for s, side in enumerate(FACE_OF):
        axis = side // 2
        u, v = (2, 1) if axis == 0 else (0, 3 - axis)
        level = B[:, axis] + OUTWARD[side][axis] * B[:, 3 + axis]
        mine = np.flatnonzero(seen[:, side] & ~(ring & (B[:, 7] > 0)))
        last = None
        for i in mine[np.lexsort((B[mine, u], np.round(B[mine, v], 1), np.round(level[mine], 1)))]:
            start, end = B[i, u] - B[i, 3 + u], B[i, u] + B[i, 3 + u]
            same = last is not None and not ring[i] and which[i, s] == which[last, s] and abs(level[i] - level[last]) < 0.04 and np.abs(B[i, [v, 3 + v]] - B[last, [v, 3 + v]]).max() < 0.03
            if same and s > 0 and start - stop < 0.06 and end - begin < 9:
                begin, stop = min(begin, start), max(stop, end)
                M[-1][[u, 3 + u]] = (begin + stop) / 2, (stop - begin) / 2
                runs[-1][1].append(i)
            else:
                begin, stop = start, end
                M.append(B[i].copy()), runs.append((s, [i]))
            last = i
    M, sides = np.array(M), np.array([s for s, _ in runs])
    first = np.array([r[0] for _, r in runs])
    cell, crop = suit(M, shape, 0)
    alone = np.array([len(r) == 1 for _, r in runs])
    cell[alone], crop[alone] = look[0][first[alone]], look[1][first[alone]]
    tint = np.array([np.average(look[2][r] * mean[look[0][r, s]], axis=0, weights=B[r, 3:6].prod(1)) / mean[c[s]] for (s, r), c in zip(runs, cell)])
    return M, FACE_OF[sides][:, None] == np.arange(6), which[first], (cell, crop, tint)


def dress(B, look, cs, which, p, q, o, R=None):
    """Põe a malha na folha de luz e no atlas de faces. Os pontos da divisa entre dois lados de um bloco se repetem."""
    R = np.array([spin(a) for a in B[:, 6]]) if R is None else R
    g = normals(p, q)
    score = np.einsum('ni,nij->nj', unit(g), R[o]) @ SIDES.T * [1.5, 1, 1, 1, 1]
    score[which[o] < 0] -= 9
    side = np.argmax(score + [0.01, 0, 0, 0, 0], 1)
    side[score.max(1) < -5] = 0
    u, t = np.unique(q * 5 + side[:, None], return_inverse=True)
    t = t.reshape(-1, 3)
    vs, v, vo = u % 5, u // 5, np.zeros(len(u), int)
    vo[t.ravel()] = np.repeat(o, 3)
    p = p[v]
    sheet, face = np.zeros((len(u), 2)), np.zeros((len(u), 2))
    chart = np.maximum(which[vo, vs], 0)
    for c in np.unique(chart):
        m = chart == c
        sheet[m] = cs[c].uv(p[m])
    cell, crop, tint = look
    local = np.einsum('ni,nij->nj', p - B[vo, :3], R[vo]) / B[vo, 3:6]
    for s, (a, b) in enumerate(ACROSS):
        m = vs == s
        x, y = [np.clip(local[m] @ np.array(e) * 0.5 + 0.5, 0.01, 0.99) for e in (a, b)]
        c, k = cell[vo[m], s], crop[vo[m], s]
        # A metade de baixo é dos batentes: a cópia espelhada não desvira essas faces.
        face[m] = np.column_stack([(c % COLS + k[:, 0] + x * k[:, 2]) / COLS, ((c // COLS + 1 - k[:, 1] - y * k[:, 3]) / ROWS + (s in (1, 2))) / 2])
    color = np.zeros((len(u), 4), np.uint8)
    color[:, :3] = np.clip(tint[vo] / 1.7, 0, 1) * 255 + 0.5
    return dict(POSITION=p, TEXCOORD_0=sheet, TEXCOORD_1=face, COLOR_0=color), t


def merge(at, t, more, q):
    """Duas malhas numa só."""
    return {k: np.concatenate([v, more[k]]) for k, v in at.items()}, np.concatenate([t, q + len(at['POSITION'])])


def with_core(at, t, p, q):
    """Junta o miolo escuro à malha. O alfa cheio diz ao jogo que ele só existe enquanto a muralha está de pé."""
    like = lambda *v: np.tile(v, (len(p), 1))
    return merge(at, t, dict(POSITION=p, TEXCOORD_0=like(DARK / SHEET_W, DARK / SHEET_H), TEXCOORD_1=like(0.5 / COLS, 0.25 / ROWS), COLOR_0=like(90, 90, 90, 255).astype(np.uint8)), q)


# ---------------------------------------------------------------- a hera

class Sprig:
    """Um ramo fotografado por terra-ramos.py: a foto, os metros que ela cobre e as folhas que a formam."""

    shapes = None

    def __init__(self, name):
        Sprig.shapes = Sprig.shapes or dict(np.load(WORK / 'ramos.npz'))
        self.px = np.load(WORK / 'ramos' / f'{name}.npy')
        self.lo, self.hi = np.array((WORK / 'ramos' / f'{name}.txt').read_text().split(), float).reshape(2, 2)
        self.leaves = Sprig.shapes[f'{name}.folhas'].reshape(-1, 14)
        self.size = self.hi - self.lo

    @cache
    def outline(self, rows):
        """O cartão em `rows` faixas justas ao ramo, de cima para baixo: altura e os dois lados de cada divisa."""
        on = self.px[..., 3] > 0.25
        h, w = on.shape
        tall = np.flatnonzero(on.any(1))
        cuts = np.linspace(tall[0], tall[-1] + 1, rows + 1)
        ends = []
        for a, b in zip(cuts[:-1], cuts[1:]):
            x = np.flatnonzero(on[int(a) : int(np.ceil(b))].any(0))
            ends.append((x[0], x[-1] + 1))
        ends = np.array(ends)
        left = np.minimum(np.r_[ends[:1, 0], ends[:, 0]], np.r_[ends[:, 0], ends[-1:, 0]])
        right = np.maximum(np.r_[ends[:1, 1], ends[:, 1]], np.r_[ends[:, 1], ends[-1:, 1]])
        return np.column_stack([self.hi[1] - cuts / h * self.size[1], self.lo[0] + left / w * self.size[0], self.lo[0] + right / w * self.size[0]])


KINDS = dict(pano=5, cacho=8, ponta=4, flor=4, capim=3, solta=4)
# Os ramos já fotografados, pelo nome. Quem enche é `gather`.
SPRIGS = {}


def gather():
    names = [f'{kind}{i}' for kind, n in KINDS.items() for i in range(n)]
    if not all((WORK / 'ramos' / f'{n}.npy').exists() for n in names):
        subprocess.run([sys.argv[2], '-I', str(Path(__file__).with_name('terra-ramos.py')), str(WORK)], check=True)
    SPRIGS.update({n: Sprig(n) for n in names})


# Faixas de cada cartão, por nível, de perto. De longe é um retângulo só.
ROWS_OF = {2: dict(pano=3, cacho=4, ponta=2, flor=1, capim=1), 1: dict(pano=2, cacho=3, ponta=1, flor=1, capim=1), 0: {}}
# Metade da faixa em que nada pode entrar no vão, com folga, e entre que alturas acaba a borda de cima.
LANE, EDGE = 2.6, (2.57, 2.72)

# Onde a hera cobre cada muralha: de x a x, de que altura (None: da crista) até que altura (None: a boca do vão).
GREEN = [
    [(-6.6, 7.4, 7.5, None), (-10.6, -7.4, None, 5.4), (1.8, 7.2, None, 9.7), (7.3, 9.3, 8.2, -1.2), (-9.8, -8.5, 3.6, -0.6)],
    [(-7.4, 8.6, 7.1, None), (-9.9, -5.6, None, 9.6), (4.6, 9.4, None, 9.0), (8.2, 9.9, 6.6, -1.8), (-10.1, -9.1, 4.2, 0.4)],
    [(-5.9, 5.2, 8.6, None), (-8.6, -6.3, None, 1.4), (9.6, 12.1, None, 3.4), (3.4, 7.0, None, 9.9), (6.5, 7.9, 2.6, -2.4)],
    [(-8.4, -0.6, None, None), (1.9, 7.4, None, None), (8.0, 12.5, None, 3.6), (7.3, 9.0, 2.6, -1.4), (-10.0, -8.4, 2.2, -3.0)],
]


GRID = np.arange(-13.5, 13.5, 0.05)


def facade(D):
    """Até onde a pedra avança em cada ponto da muralha vista de frente; -9 onde não há pedra."""
    X, Y = np.meshgrid(GRID, GRID)
    r = hit(scene(D['p'], D['q']), np.column_stack([X.ravel(), Y.ravel(), np.full(X.size, 6.0)]), np.array([0.0, 0, -1]))
    return dict(wall=np.where(r['primID'] >= 0, 6 - r['tfar'], -9).reshape(X.shape).astype(np.float32))


def sprout(k, D):
    """Os cartões de hera, flor e capim da muralha k: ramo, lugar, giro, inclinação, tamanho, camada e como ele se debruça."""
    plan, r = PLANS[k], np.random.default_rng(700 + k)
    wall, g, lo, step = D['wall'], GRID, GRID[0], GRID[1] - GRID[0]
    X, Y = np.meshgrid(g, g)
    bulge = cv2.dilate(wall, np.ones((9, 9)))
    at = lambda m, x, y: m[np.clip(np.round((np.asarray(y) - lo) / step).astype(int), 0, len(g) - 1), np.clip(np.round((np.asarray(x) - lo) / step).astype(int), 0, len(g) - 1)]
    flat = np.column_stack([X.ravel(), Y.ravel(), np.zeros(X.size)])
    noises = [fbm(flat, size, 90 * k + i, 2, 1.0).reshape(X.shape) for i, size in enumerate((1.2, 1.5, 1.1, 1.5))]
    rough = lambda i, x, y: float(at(noises[i], x, y))
    column = lambda x: np.flatnonzero(at(wall, np.full(len(g), x), g) > -5)
    top = lambda x: g[column(x)[-1]] if len(column(x)) else lo
    out = []

    def card(name, x, y, z, scale, layer, roll=0.0, pitch=0.0, yaw=0.0, drape=(0, 0, 0, 0, 0), tip=None):
        if z < -5:
            return
        c = (name, x, y, z, roll, pitch, yaw, scale, layer, *drape)
        p = corners(c, 1)
        if tip is not None:
            p[:, 1] += tip - p[:, 1].min()
            c = (name, x, y + tip - corners(c, 1)[:, 1].min(), *c[3:])
        (left, low, _), (right, high, _) = p.min(0), p.max(0)
        # No caminho da nave nada entra no vão, nem na peça nem na cópia espelhada dela.
        if min(abs(left), abs(right)) * (left * right > 0) < LANE and low < 2.56 and high > -2.57:
            return
        out.append(c)

    def hang(x, y, name, scale, layer, off, z=None, tip=None, free=False):
        """Um cacho preso em (x, y): passa por cima do que estiver saliente e dali cai reto. Devolve onde ele acaba em z."""
        d = at(bulge, x, y + SPRIGS[name].lo[1] * scale * np.linspace(0, 1, 5))
        line = [max(d[0], -9 if z is None else z)]
        for v in d[1:]:
            line.append(max(v, line[-1] - 0.05))
        line = np.full(5, z) if free else np.array(line)
        if line[0] > -5:
            card(name, x, y, line[0] + off, scale, layer, r.normal(0, 0.05), 0, r.normal(0, 0.15), tuple(line - line[0]), tip)
        return line[-1]

    strands = [f'cacho{i}' for i in range(8)]
    tall = {n: -SPRIGS[n].lo[1] for n in strands}

    def bloomed(x, y, z, low=-99, size=1.0):
        card(f'flor{r.integers(4)}', x, max(y, low + 0.2), z, size * r.uniform(0.55, 0.95), 3, r.normal(0, 0.5))

    def creep(x, y, n, way=np.pi / 2):
        """Um ramo que sobe pela pedra: cada tufo nasce encostado no anterior, cada vez menor, e a ponta fica solta."""
        size = r.uniform(0.8, 1.15)
        for i in range(n):
            z = float(at(bulge, x, y))
            if z < -5:
                return
            card(f'pano{r.integers(5)}', x + r.normal(0, 0.12), y + r.normal(0, 0.1), z + 0.05 + 0.1 * (i % 3), size * r.uniform(0.75, 1.1) * (1 - 0.5 * i / n), i % 3, r.normal(0, 0.5))
            way += r.normal(0, 0.5)
            x, y = x + 0.45 * size * np.cos(way), y + 0.45 * size * np.sin(way)
        card(f'ponta{r.integers(4)}', x, y, z + 0.1, r.uniform(0.6, 1.1), 1, way - np.pi / 2)

    def rope(x, y, tip):
        """Uma corda: cachos emendados de `y` até `tip`, com flores pelo caminho."""
        z, lane = None, abs(x) < LANE + 0.4 and tip < 3
        while y - tip > 0.3:
            left = y - tip
            name = r.choice([n for n in strands if tall[n] * 0.8 < left + 0.1] or [min(strands, key=tall.get)])
            scale = float(np.clip(left / tall[name], 0.7, 1.15)) if left < tall[name] * 1.25 else r.uniform(0.85, 1.15)
            long = tall[name] * scale
            end = long > left - 0.3
            z0, z = z, hang(x, y, name, scale, 2, 0.3, z, tip if end else None)
            if r.random() < 0.5:
                bloomed(x + r.normal(0, 0.12), y - r.uniform(0.1, 0.8) * long, max(z0 or z, z) + 0.42, 2.57 if lane else -99)
            y -= left if end else long * r.uniform(0.72, 0.88)
            x += r.normal(0, 0.06)

    for x0, x1, high, low in GREEN[k]:
        # Em cima a mancha não acaba numa linha: aqui e ali ela sobe pela parede.
        roof = lambda x: top(x) - 0.3 if high is None else high + 0.5 * rough(0, x, 3) + 2.2 * max(0.0, rough(0, x, 3) - 0.2)
        floor = lambda x: (float(plan.head(x)) + 0.1 if low is None and abs(x) < plan.half else low if low is not None else plan.head(0) - 1.2) + max(0.0, 1.5 * rough(1, x, 9) + 0.1)
        for layer, gap, size, off in ((0, 0.62, (1.0, 1.2), 0.05), (1, 0.78, (0.85, 1.1), 0.17), (2, 1.05, (0.7, 0.95), 0.3)):
            for x in np.arange(x0, x1, gap):
                for y in np.arange(floor(x), roof(x) + 0.1, gap):
                    px, py = x + r.uniform(-0.45, 0.45) * gap, y + r.uniform(-0.45, 0.45) * gap
                    inside = min(px - x0, x1 - px) + 0.9 * rough(2, px, py)
                    if inside < 0 or not floor(px) < py < roof(px) or rough(3, px, py) < (-0.42, -0.3, -0.1)[layer]:
                        continue
                    z = float(at(bulge, px, py))
                    if z > -5:
                        card(f'pano{r.integers(5)}', px, py, z + off, r.uniform(*size), layer, r.normal(0, 0.35), r.normal(-0.1, 0.12), r.normal(0, 0.16))
        for x in np.arange(x0, x1, 0.34) if high is not None else ():
            x += r.uniform(-0.2, 0.2)
            y = roof(x) + r.uniform(-0.2, 0.45)
            if at(bulge, x, y) > -5:
                card(f'ponta{r.integers(4)}', x, y, float(at(bulge, x, y)) + 0.05, r.uniform(0.7, 1.4), 1, r.normal(0, 0.5))
        # Cachos que escorrem da barra da mancha por cima da pedra.
        for x in np.arange(x0, x1, 0.5):
            x += r.uniform(-0.2, 0.2)
            y, name, scale = floor(x) + r.uniform(0.3, 0.8), r.choice(strands), r.uniform(0.75, 1.1)
            if y < roof(x) + 0.2 and y - tall[name] * scale > (float(plan.head(x)) if abs(x) < plan.half else -12):
                hang(x, y, name, scale, r.integers(1, 3), r.uniform(0.18, 0.36))
        # Cordas compridas na frente de tudo: são elas que dão à mancha o desenho das trepadeiras da arte original.
        x = x0 + r.uniform(0.2, 0.8)
        while x < x1:
            y0, y1 = roof(x) - r.random() ** 2 * 0.6 * max(roof(x) - floor(x), 0), floor(x) - r.uniform(0.2, 1.6)
            if abs(x) < plan.half:
                side = max(abs(x) - LANE, 0) / (plan.half - LANE)
                y1 = r.uniform(*EDGE) if abs(x) < LANE + 0.4 else float(plan.head(x)) - r.uniform(0.4, 1.2 + 2.4 * side)
            rope(x, y0, y1)
            x += r.uniform(0.5, 1.5)
        # As flores abrem em ramalhetes, não uma a uma.
        for _ in range(r.poisson(0.16 * max(x1 - x0, 0) * max(np.mean([roof(x) - floor(x) for x in np.linspace(x0, x1, 9)]), 0))):
            x = r.uniform(x0, x1)
            y = r.uniform(floor(x), max(roof(x), floor(x) + 0.1))
            for _ in range(r.integers(2, 6)):
                px, py = x + r.normal(0, 0.38), y + r.normal(0, 0.38)
                if floor(px) < py < roof(px) and at(bulge, px, py) > -5:
                    bloomed(px, py, float(at(bulge, px, py)) + 0.44, size=r.uniform(0.7, 1.05))

    # A franja do vão. No caminho da nave as pontas param onde a colisão começa; para os lados elas descem mais.
    last, x = -99, -plan.half + 0.15
    while x < plan.half - 0.1:
        head = float(plan.head(x))
        name, deep = strands[r.integers(8)], r.choice([0, 1, 2], p=[0.62, 0.2, 0.18])
        wide = np.abs([SPRIGS[name].lo[0], SPRIGS[name].hi[0]]).max() * 1.25
        if abs(x) - wide < LANE:
            edge = x - last > 0.3
            tip = r.uniform(*EDGE) if edge else r.uniform(EDGE[1], head - 0.2)
            last = x if edge else last
            deep = 0 if edge and deep == 2 else deep
        else:
            side = (abs(x) - LANE) / (plan.half - LANE)
            tip = head - r.uniform(0.3, 1.0) - r.random() ** 1.5 * (0.6 + 2.2 * side)
        need = head - tip + (0.2 if deep == 0 else 0)
        fit = [n for n in strands if 0.72 < need / SPRIGS[n].size[1] < 1.3] or [max(strands, key=lambda n: SPRIGS[n].size[1]) if need > 1 else 'cacho6']
        name = fit[r.integers(len(fit))]
        scale = float(np.clip(need / SPRIGS[name].size[1] * r.uniform(1, 1.1), 0.7, 1.3))
        y = tip - SPRIGS[name].lo[1] * scale
        if deep == 0:
            hang(x, y, name, scale, 2, 0.14, max(float(at(bulge, x, head + 0.2)), FACE), tip)
            if y < head + 0.1:
                more = strands[r.integers(5)]
                hang(x + r.uniform(-0.1, 0.1), y + r.uniform(0.5, 0.8), more, r.uniform(0.9, 1.15), 2, 0.1, max(float(at(bulge, x, head + 0.2)), FACE))
        else:
            hang(x, y, name, scale, 0, 0, r.uniform(0.2, 1.4) if deep == 1 else r.uniform(-1.9, -1.2), tip, True)
        if r.random() < 0.26:
            bloomed(x + r.normal(0, 0.06), y - r.uniform(0.1, 0.85) * SPRIGS[name].size[1] * scale, (FACE + 0.3 if deep == 0 else 0.5), 2.57 if abs(x) < 3.2 else -9)
        x += r.uniform(0.2, 0.34)

    # Brotos contra o céu na crista, e tufos nas quinas de fora, como na arte original.
    crowned = lambda x: any(a < x < b and high is None for a, b, high, _ in GREEN[k])
    x = -12.5
    while x < 12.4:
        # Em moitas: duas ou três juntas aqui, nenhuma ali.
        x += 0.1 + r.exponential(0.3)
        y = top(x)
        front = float(at(wall, x, y - 0.1))
        if y > 2 and crowned(x) and r.random() < 0.75:
            card(f'ponta{r.integers(4)}', x, y + r.uniform(0.05, 0.3), front - 0.12, r.uniform(0.7, 1.35), 1, r.normal(0, 0.3))
        elif y > -7 and rough(2, x, y) > 0.08:
            card(f'capim{r.integers(3)}', x, y - 0.06, front - r.uniform(0.15, 1.2), r.uniform(0.5, 1.5), 1, r.normal(0, 0.1))
    for side in (-1, 1):
        y = -11.5
        while y < 8:
            y += 0.7 + r.exponential(2.2)
            row = np.flatnonzero(at(wall, g, np.full(len(g), y)) > -5)
            if not len(row) or abs(g[row[[0, -1][side > 0]]]) < plan.half + 1:
                continue
            x = g[row[[0, -1][side > 0]]] - side * 0.15
            creep(x, y, r.integers(1, 7), np.pi / 2 + side * 0.25)
            if r.random() < 0.7:
                hang(x + side * 0.05, y - 0.1, strands[r.integers(3, 8)], r.uniform(0.7, 1.15), 2, 0.25, FACE)
            if r.random() < 0.6:
                bloomed(x, y, FACE + 0.5)
    # Ramos soltos na parte de baixo, que só aparece quando o vão está alto.
    for _ in range(6):
        x, y = r.uniform(-9.5, 9.5), r.uniform(-11, -4.5)
        for _ in range(r.integers(2, 6)):
            creep(x, y, r.integers(1, 7), np.pi / 2 + r.normal(0, 0.9))
        for _ in range(r.integers(0, 3)):
            hang(x + r.normal(0, 0.3), y + r.uniform(-0.2, 0.6), strands[r.integers(8)], r.uniform(0.7, 1.1), 2, 0.3)
    # Capim nas saliências: pontas do peitoril e cornijas.
    for _ in range(9):
        x = r.uniform(3.4, plan.half - 0.3) * r.choice([-1, 1])
        card(f'capim{r.integers(3)}', x, SILL + 0.02, r.uniform(-0.8, 1.7), r.uniform(0.7, 1.15), 1)
    for y0, y1, x0, x1, _ in plan.bands:
        for _ in range(7):
            x = r.uniform(x0 + 1, x1 - 1)
            if at(wall, x, y1 - 0.1) > -5:
                card(f'capim{r.integers(3)}', x, y1 - 0.04, float(at(wall, x, y1 - 0.1)) - 0.1, r.uniform(0.6, 1.0), 1)
    return out


def settle(c, p):
    """Leva pontos do espaço do ramo (metros, a partir do pé dele) para o lugar do cartão."""
    _, x, y, z, roll, pitch, yaw, scale, _, *drape = c
    p = p * scale
    s, n = np.sin(roll), np.cos(roll)
    length = max(-SPRIGS[c[0]].lo[1] * scale, 1e-3)
    lean = np.interp(np.clip(-p[:, 1] / length, 0, 1), np.linspace(0, 1, 5), drape)
    return np.column_stack([x + p[:, 0] * n - p[:, 1] * s, y + p[:, 0] * s + p[:, 1] * n, z + p[:, 2] + p[:, 0] * yaw + p[:, 1] * pitch + lean])


def corners(c, rows):
    """Os pontos do cartão no lugar dele, dois por divisa, de cima para baixo."""
    o = SPRIGS[c[0]].outline(rows)
    return settle(c, np.column_stack([o[:, 1:].ravel(), np.repeat(o[:, 0], 2), np.zeros(2 * len(o))]))


def fans(cards):
    """As folhas de verdade dos cartões, com poucos lados, para fazer sombra."""
    P, Q, n = [], [], 0
    for c in cards:
        leaves = SPRIGS[c[0]].leaves
        for kind in np.unique(leaves[:, 10]):
            f = leaves[leaves[:, 10] == kind]
            edge = Sprig.shapes[f'folha{int(kind)}']
            right = np.cross(f[:, 3:6], f[:, 6:9])
            p = f[:, None, :3] + f[:, None, 9:10] * (edge[None, :, :1] * right[:, None] + edge[None, :, 1:] * f[:, None, 3:6])
            P.append(settle(c, p.reshape(-1, 3)))
            m = len(edge)
            q = np.column_stack([np.zeros(m - 2, int), np.arange(1, m - 1), np.arange(2, m)])
            Q.append((q + (np.arange(len(f)) * m)[:, None, None]).reshape(-1, 3) + n)
            n += len(P[-1])
    return np.concatenate(P), np.concatenate(Q)


LEAF = np.array([[0.74, 0, 0], [0, 0.8, 0], [0, 0.2, 0.8]])
PETAL = np.array([0.58, 0.55, 0.9])


def atlas(w=2048, h=1024, pad=6):
    """Todos os ramos numa folha só, com a cor das folhas esticada por baixo do recorte. Anota em cada ramo onde ele ficou."""
    sprigs = list(SPRIGS.values())
    for scale in np.arange(1, 0.5, -0.01):
        sizes = [np.ceil(np.array(s.px.shape[1::-1]) * scale).astype(int) for s in sprigs]
        spots, end = shelve([a + 2 * pad for a in sizes], w)
        if end <= h:
            break
    log('ramos a', round(scale * 330), 'pixels por metro')
    out = np.zeros((h, w, 4), np.float32)
    for s, (x, y), (a, b) in zip(sprigs, spots, sizes):
        x, y = x + pad, y + pad
        out[y : y + b, x : x + a] = cv2.resize(s.px, (int(a), int(b)), interpolation=cv2.INTER_AREA)
        s.at = np.array([x / w, y / h, a / w, b / h])
    alpha = np.clip(out[..., 3], 0, 1)
    color = fill(out[..., :3] / np.maximum(alpha, 1e-3)[..., None], alpha > 0.5, 12)
    # O sol da tarde amarela tudo. Para chegarem certas à tela, a folha vai mais funda e azulada, e a flor mais magenta.
    pink = smooth(1.2, 2.0, color[..., 0] / np.maximum(color[..., 1], 1e-3))[..., None]
    return color @ LEAF.T * (1 - pink) + color * PETAL * pink, alpha


def light_cards(D, cards):
    """Sol, sol da peça espelhada e luz espalhada em cinco alturas dos dois lados de cada cartão. As folhas dele já estão na foto."""
    rng = np.random.default_rng(4)
    p, q = boxes(D['core'])
    stone = scene(np.concatenate([D['p'], p]), np.concatenate([D['q'], q + len(D['p'])]))
    fronts = [[c for c in cards if c[8] > layer and c[0][:4] != 'flor'] for layer in range(4)]
    above = [scene(*fans(front)) if front else None for front in fronts]
    out = []
    for c in cards:
        P = np.repeat(corners(c, 4) + [0, 0, 0.05], 24, 0)
        # O que pende solto dentro do vão recebe luz também por trás.
        loose = c[3] < FACE - 0.5
        light = []
        for s in SUNS:
            p = P + np.column_stack([rng.normal(0, 0.1, (len(P), 2)), np.zeros(len(P))])
            sky = rng.normal(size=p.shape) + [0, 0.25, 0 if loose else 1]
            sky[:, 2] = sky[:, 2] if loose else np.abs(sky[:, 2])
            got = []
            for d, soft in ((s + rng.normal(0, 0.01, p.shape), 1), (sky, 1)):
                d = unit(d)
                on = free(stone, p, d)
                if above[c[8]]:
                    i = np.flatnonzero(on)
                    on[i] = free(above[c[8]], p[i], d[i])
                got.append(on.reshape(-1, 24).mean(1))
            light.append(got)
        (sun, a), (twin, b) = light
        out.append(np.column_stack([sun, twin, 0.4 + 0.3 * (a + b)]))
    return np.array(out).reshape(-1, 5, 2, 3)


def ranked(cards, light):
    """A ordem em que os cartões fazem falta para a hera incompleta se parecer com a completa: primeiro a borda do vão, depois
    quem mais acerta a cor do que se vê de frente, em quadrados de 8 cm."""
    spots, color, depth, edge = [], [], [], []
    for c, near in zip(cards, light):
        s = SPRIGS[c[0]]
        px = s.px[::10, ::10]
        y, x = np.nonzero(px[..., 3] > 0.5)
        h, w = px.shape[:2]
        p = settle(c, np.column_stack([s.lo[0] + x / w * s.size[0], s.hi[1] - y / h * s.size[1], 0 * x]))
        sun, sky = [np.interp(y / h * 4, range(5), near[..., k].mean(1)) for k in (0, 2)]
        cell, of = np.unique(np.round(p[:, 1] / 0.08).astype(int) * 1000 + np.round(p[:, 0] / 0.08).astype(int) + 500500, return_inverse=True)
        mean = lambda v: np.bincount(of, v) / np.bincount(of)
        spots.append(cell), depth.append(mean(p[:, 2]))
        color.append(np.column_stack([mean(px[y, x, k] * (sun + 0.25 * sky)) for k in range(3)]))
        edge.append(abs(c[1]) < LANE + 0.5 and EDGE[0] - 0.01 < corners(c, 1)[:, 1].min() < EDGE[1] + 0.01)
    full, now, want = np.full(1001000, -99.0), np.full(1001000, -99.0), np.zeros((1001000, 3))
    for i, z, v in zip(spots, depth, color):
        on = z > full[i]
        full[i[on]], want[i[on]] = z[on], v[on]
    # Onde ainda não há folha, o erro é o de uma folha inteira e mais um pouco.
    miss = np.where(full > -99, want.sum(1) + 0.05, 0)

    def worth(i):
        on = depth[i] > now[spots[i]]
        at = spots[i][on]
        return 9e9 if edge[i] else (miss[at] - np.abs(color[i][on] - want[at]).sum(1)).sum()

    left, out = {i: worth(i) for i in range(len(cards))}, []
    while left:
        # Quase sempre o que um cartão acrescenta só diminui: basta refazer a conta de quem está na frente.
        i = max(left, key=left.get)
        value = worth(i)
        if value < left[i] - 1e-6:
            left[i] = value
            continue
        del left[i]
        out.append(i)
        on = depth[i] > now[spots[i]]
        at = spots[i][on]
        now[at], miss[at] = depth[i][on], np.abs(color[i][on] - want[at]).sum(1)
    return np.array(out)


def foliage(cards, light, rows, share):
    """A malha dos cartões: lugar, recorte na folha de ramos, que ocupa `share` da altura do arquivo, e luz. O alfa diz quanto o
    ponto balança."""
    P, U, T, L, n = [], [], [], [], 0
    # Os da frente primeiro: os de trás nem chegam a ser pintados onde ficam tapados.
    order = sorted(range(len(cards)), key=lambda i: -cards[i][8])
    cards = [cards[i] for i in order]
    for c, near in zip(cards, light[order]):
        s = SPRIGS[c[0]]
        o = s.outline(rows.get(c[0][:-1], 1))
        P.append(corners(c, len(o) - 1))
        U.append(s.at[:2] + np.column_stack([(o[:, 1:].ravel() - s.lo[0]) / s.size[0], (s.hi[1] - np.repeat(o[:, 0], 2)) / s.size[1]]) * s.at[2:])
        i = np.arange(len(o) - 1)[:, None] * 2
        T.append(np.concatenate([i + [0, 2, 1], i + [1, 2, 3]]) + n)
        at = np.linspace(0, 4, len(o))
        L.append(np.array([[[np.interp(a, range(5), near[:, side, k]) for k in range(3)] for side in range(2)] for a in at]).reshape(-1, 3))
        n += len(P[-1])
    sway = [np.clip((c[2] - p[:, 1]) / 1.2, 0, 1) ** 1.5 if c[0][:5] == 'cacho' else np.clip((p[:, 1] - c[2]) / 0.5, 0, 1) * (c[0][:5] in ('ponta', 'capim')) for c, p in zip(cards, P)]
    P, U, L = np.concatenate(P), np.concatenate(U) * [1, share], np.concatenate(L)
    color = (np.clip(np.column_stack([L, np.concatenate(sway)]), 0, 1) * 255 + 0.5).astype(np.uint8)
    return dict(POSITION=P, TEXCOORD_0=U, COLOR_0=color), np.concatenate(T)


# De longe, a hera de cada muralha é um retrato dela, visto de frente: a mesma folhagem de perto, num véu de poucos retângulos.
# Aqui, quantos pixels por metro ele tem: o que a tela mostra onde uma malha entra no lugar da outra.
PORTRAIT = {2: 34, 1: 26, 0: 20}
# O véu é cortado em quadros de LANE / 2 por TALL metros, e cada recorte leva RIM pixels de beirada.
TALL, RIM = 2.6, 2
# O canto de baixo do retrato, que tem 27 m de lado.
FRAME = np.array([-13.5, -12.5])


def flat(c):
    """Se o cartão cabe no véu, que fica na frente da muralha. O que nasce atrás da face dela, e o capim em pé nas saliências, que
    de baixo mal se vê, sairiam do lugar: eles continuam cartões."""
    return c[3] > FACE - 0.1 and c[0][:5] != 'capim'


def portrait(cards, light, rows, wall, photo, dense):
    """Os retângulos do véu de uma muralha: a foto de cada um, com beirada, e a malha dele, com a foto medida em pixels."""
    fine, size = 3, 27 * dense
    f32 = lambda a: a.astype(np.float32)
    at = f32((np.arange(size * fine) + 0.5) / (fine * dense))
    X, Y = np.meshgrid(FRAME[0] + at, FRAME[1] + 27 - at)
    depth = cv2.remap(wall, f32((X - GRID[0]) / 0.05), f32((Y - GRID[0]) / 0.05), cv2.INTER_NEAREST, borderValue=-9)
    seen, color, shine = np.zeros(depth.shape, np.float32), *np.zeros((2, *depth.shape, 3), np.float32)
    (high, wide), pixel = photo.shape[:2], lambda a: np.clip(((a - FRAME) * [1, -1] + [0, 27]) * dense * fine, 0, size * fine).astype(int)
    for c, near in zip(cards, f32(light)):
        s, (_, x, y, z, roll, pitch, yaw, scale, _, *drape) = SPRIGS[c[0]], c
        p = corners(c, rows.get(c[0][:-1], 1))[:, :2]
        lo, hi = p.min(0), p.max(0)
        (x0, y1), (x1, y0) = pixel(lo), pixel(hi)
        box = np.s_[y0 : y1 + 1, x0 : x1 + 1]
        dx, dy = X[box] - x, Y[box] - y
        px, py = dx * np.cos(roll) + dy * np.sin(roll), dy * np.cos(roll) - dx * np.sin(roll)
        u, v = f32((px / scale - s.lo[0]) / s.size[0]), f32((s.hi[1] - py / scale) / s.size[1])
        leaf = cv2.remap(photo, f32((s.at[0] + u * s.at[2]) * wide - 0.5), f32((s.at[1] + v * s.at[3]) * high - 0.5), cv2.INTER_LINEAR)
        deep = z + px * yaw + py * pitch + np.interp(np.clip(-py / max(-s.lo[1] * scale, 1e-3), 0, 1), np.linspace(0, 1, 5), drape)
        on = (leaf[..., 3] > 0.5) & (np.abs(u - 0.5) < 0.5) & (np.abs(v - 0.5) < 0.5) & (deep > depth[box])
        # O viço do cartão, pelo meio dele, em relação ao médio. O par desta conta está em src/worlds/terra/ivy.ts.
        a, b = np.abs(np.array([[1.7, 1.1], [0.8, -2.1]]) @ (lo + hi) / 2 % 1 * 2 - 1)
        tint = (np.array([0.92, 1, 0.95]) * (1 - a) + np.array([1.12, 1.03, 0.85]) * a) / [1.02, 1.015, 0.9] * (0.8 + 0.35 * b) / 0.975
        depth[box][on], seen[box][on], color[box][on] = deep[on], 1, leaf[on][:, :3] * tint
        shine[box][on] = cv2.remap(near, u, v * 4, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)[on]
    small = lambda a: cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)
    cover = small(seen)
    # As divisas do véu: nenhum quadro passa de dentro para fora do caminho da nave.
    edges = np.clip(np.round((np.arange(-11, 12) * LANE / 2 - FRAME[0]) * dense).astype(int), 0, size)
    levels = np.r_[np.arange(0, size, int(TALL * dense)), size]
    # Nos nós dessa grade, à frente de todas as folhas em volta, e a luz que muda devagar; o que sobra dela, de folha em folha,
    # fica na foto. Quem divide uma divisa divide os nós: não se abre fresta nem quando a muralha é vista de lado.
    front = np.where(seen > 0, depth, -9).reshape(size, fine, size, fine).max((1, 3))
    cells = np.pad(np.maximum.reduceat(np.maximum.reduceat(front, levels[:-1]), edges[:-1], 1), 1, constant_values=-9)
    lift = np.maximum(np.maximum(cells[1:, 1:], cells[:-1, 1:]), np.maximum(cells[1:, :-1], cells[:-1, :-1])) + 0.04
    blur = lambda a: cv2.GaussianBlur(a, (0, 0), 0.6 * dense)
    glow = (blur(small(shine)) + 1e-3 * shine[seen > 0].mean(0)) / (blur(cover)[..., None] + 1e-3)
    nodes = np.dstack([lift, glow[np.minimum(levels, size - 1)][:, np.minimum(edges, size - 1)]])

    def between(x, y):
        i, j = np.interp(y, levels, np.arange(len(levels))), np.interp(x, edges, np.arange(len(edges)))
        a, b = np.minimum(i.astype(int), len(levels) - 2), np.minimum(j.astype(int), len(edges) - 2)
        i, j = (i - a)[..., None], (j - b)[..., None]
        return (nodes[a, b] * (1 - j) + nodes[a, b + 1] * j) * (1 - i) + (nodes[a + 1, b] * (1 - j) + nodes[a + 1, b + 1] * j) * i

    lit = lambda l, k: (l[..., k] + 0.2 * l[..., 2])[..., None]
    even = between(*np.meshgrid(np.arange(size) + 0.5, np.arange(size) + 0.5))[..., 1:]
    color = sum(small(f32(color * lit(shine, k))) / np.maximum(cover[..., None] * lit(even, k), 1e-3) for k in (0, 1)) / 2
    image = cv2.copyMakeBorder(f32(np.dstack([fill(color, cover > 0.3, 8), cover])), *[RIM] * 4, cv2.BORDER_CONSTANT)
    out = []
    for a, b in zip(edges[:-1], edges[1:]):
        row = cv2.morphologyEx((cover[:, a:b] > 0.3).any(1).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((dense // 3, 1), np.uint8)).ravel()
        for top, end in np.flatnonzero(np.diff(np.r_[0, row, 0])).reshape(-1, 2):
            cols = np.flatnonzero((cover[top:end, a:b] > 0.3).any(0))
            left, right = a + cols[0], a + cols[-1] + 1
            y = np.r_[top, levels[(levels > top) & (levels < end)], end]
            x, y, i = np.tile([left, right], len(y)), np.repeat(y, 2), np.arange(len(y) - 1)[:, None] * 2
            z, *shade = between(x, y).T
            out.append((image[top : end + 2 * RIM, left : right + 2 * RIM], np.column_stack([FRAME[0] + x / dense, FRAME[1] + 27 - y / dense, z]), np.column_stack([x - left, y - top]) + RIM, np.column_stack(shade), np.concatenate([i + [0, 2, 1], i + [1, 2, 3]])))
    return out


def hang(veils, photo):
    """Pendura os véus embaixo dos ramos, no mesmo arquivo. Devolve a foto inteira e a malha do véu de cada muralha."""
    side = photo.shape[1]
    spots, end = shelve([v[0].shape[1::-1] for veil in veils for v in veil], side, len(photo))
    photo = np.concatenate([photo, np.zeros((end - len(photo), side, 4), np.float32)])
    spots, out = iter(spots), []
    for veil in veils:
        P, U, L, T, n = [], [], [], [], 0
        for (image, p, u, l, t), (x, y) in zip(veil, spots):
            photo[y : y + image.shape[0], x : x + image.shape[1]] = image
            P.append(p), U.append((u + [x, y]) / [side, end]), L.append(l), T.append(t + n)
            n += len(p)
        color = (np.clip(np.column_stack([np.concatenate(L), np.zeros(n)]), 0, 1) * 255 + 0.5).astype(np.uint8)
        out.append((dict(POSITION=np.concatenate(P), TEXCOORD_0=np.concatenate(U), COLOR_0=color), np.concatenate(T)))
    return photo, out


def singles(share):
    """As folhas avulsas e a flor em que a hera se desfaz quando a muralha se parte: um quadrado cada, com o meio na origem."""
    P, U = [], []
    for i in range(KINDS['solta']):
        s = SPRIGS[f'solta{i}']
        box = np.array([[0, 0], [1, 0], [0, 1], [1, 1]], float)
        P.append(np.column_stack([(box - 0.5) * s.size, np.zeros(4)]))
        U.append((s.at[:2] + np.column_stack([box[:, 0], 1 - box[:, 1]]) * s.at[2:]) * [1, share])
    n = len(P) * 4
    t = (np.arange(len(P))[:, None, None] * 4 + [[0, 1, 2], [2, 1, 3]]).reshape(-1, 3)
    return dict(POSITION=np.concatenate(P), TEXCOORD_0=np.concatenate(U), COLOR_0=np.tile(np.array([215, 215, 255, 0], np.uint8), (n, 1))), t


# ---------------------------------------------------------------- o pé da muralha

# Jogos de pedras caídas. São da metade direita, na altura do chão; o jogo espelha os da esquerda.
FEET = 3


def fallen(j):
    """Pedras grandes amontoadas no canto do pilar, de onde caíram, umas perdidas no capim e cascalho em volta; e o giro de cada uma."""
    r = np.random.default_rng(300 + j)
    P, Q, N, O, B, R, n = [], [], [], [], [], [], 0
    heap, pack, big = np.array([r.uniform(8.6, 11.0), 3.3]), 5 + j % 2, 8 + j % 2
    spots = []
    # Altura do que já está no chão, em quadrados de 10 cm: a pedra seguinte pousa em cima.
    pile = np.zeros((200, 120))
    for i in range(big + 20):
        half = np.array([r.uniform(0.34, 0.62), r.uniform(0.24, 0.36), r.uniform(0.28, 0.42)])
        # Esculpida miúda e ampliada, a pedra fica roída, de quina redonda; o cascalho é o contrário: encolhido, fica áspero.
        size = r.uniform(1.2, 1.9) * (1 if i < pack else 0.7) if i < big else r.uniform(0.2, 0.6)
        made = sculpt(np.r_[0, 0, 0, half, 0, 0, 0], np.ones(6, bool), None, PLANS[1], 9000 + 100 * j + i)
        yaw, tip, roll = r.uniform(-1.2, 1.2), r.normal(0, 0.22), r.normal(0, 0.28)
        Ry, Rx = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]]), np.array([[1, 0, 0], [0, np.cos(tip), -np.sin(tip)], [0, np.sin(tip), np.cos(tip)]])
        turn = Ry @ Rx @ spin(roll)
        p, q = made[0] * size @ turn.T, made[1]
        # De alguns lugares por perto, fica no mais baixo: o monte se espalha, em vez de virar coluna.
        tries = []
        for _ in range(4):
            x, z = heap + r.normal(0, [1.5, 0.6]) if i < pack else (r.uniform(5.6, 14.5), r.uniform(3.4, 7.5)) if i < big else spots[r.integers(big)] + r.normal(0, [1.3, 0.9])
            z = max(z, 2.9)
            under = tuple(np.clip(((p[:, [0, 2]] + [x, z]) * 10).astype(int), 0, np.array(pile.shape) - 1).T)
            low = np.full(pile.shape, np.inf)
            np.minimum.at(low, under, p[:, 1])
            tries.append((np.quantile((pile - low)[np.isfinite(low)], 0.9), x, z, under))
        rest, x, z, under = min(tries, key=lambda t: t[0])
        spots.append(np.array([x, z]))
        # O chão é macio: cada uma afundou um tanto.
        at = np.array([x, rest - half[1] * size * r.uniform(0.25, 0.7), z])
        p = p + at
        np.maximum.at(pile, under, p[:, 1])
        q = q[(p[q][:, :, 1] > -0.08).any(1)]
        P.append(p), Q.append(q + n), N.append(made[2] @ turn.T), O.append(np.full(len(q), i, np.int32))
        B.append([*at, *(half * size), 0, 0, 0]), R.append(turn)
        n += len(p)
    # A muralha atrás delas tapa metade do céu.
    return dict(p=np.concatenate(P).astype(np.float32), q=np.concatenate(Q).astype(np.int32), n=np.concatenate(N).astype(np.float32), owner=np.concatenate(O), B=np.array(B), R=np.array(R), core=np.array([[0, 4, 0, 12, 4.5, FACE, 0, 0, 0]], float), big=big)


def foot_charts(D):
    out = []
    for i, (b, R) in enumerate(zip(D['B'], D['R'])):
        for side in range(5):
            axis = np.flatnonzero(SIDES[side])[0]
            u, v = AXES[side]
            h = b[3:6] + 0.02
            out.append(Chart(side, b[:3] + R @ (SIDES[side] * b[3 + axis]), R, [-h[u], -h[v]], [h[u], h[v]], DENSE, own=[i]))
    return out, np.arange(len(out)).reshape(-1, 5)


def light_fallen(D, big, small):
    """A malha leve das pedras caídas: em que partes `light_face` divide as grandes e o cascalho (None: ele fica de fora)."""
    P, Q, O, n = [], [], [], 0
    for i, (b, R) in enumerate(zip(D['B'], D['R'])):
        part = big if i < D['big'] else small
        if part is None:
            continue
        used, q = np.unique(D['q'][D['owner'] == i], return_inverse=True)
        sc = scene(D['p'][used], q.reshape(-1, 3))
        for side in (0, 1, 3, 5):
            p, q = light_face(side, b[3:6], np.ones(6, bool), part, sc, lambda v, move=True: v @ R.T + (b[:3] if move else 0))
            P.append(p), Q.append(q + n), O.append(np.full(len(q), i, np.int32))
            n += len(p)
    return visible(np.concatenate(P), np.concatenate(Q), np.concatenate(O))


def weeds(j, D):
    """Touceiras na linha em que a muralha entra no chão e em volta das pedras, e brotos de hera que se arrastam."""
    r = np.random.default_rng(500 + j)
    out, flat = [], (0, 0, 0, 0, 0)
    for x in np.arange(0.2, 12.8, 0.3):
        for _ in range(2):
            out.append((f'capim{r.integers(3)}', x + r.uniform(-0.2, 0.2), -0.04, 2.38 + 0.9 * r.random() ** 2, r.normal(0, 0.08), 0.0, 0.0, r.uniform(0.9, 1.9) * (0.7 if x < 3 else 1), 1, *flat))
    for b in D['B'][: D['big']]:
        for _ in range(4):
            out.append((f'capim{r.integers(3)}', b[0] + r.uniform(-1, 1) * b[3] * 1.2, -0.04, b[2] + b[5] * r.uniform(0.6, 1.3), r.normal(0, 0.08), 0.0, 0.0, r.uniform(0.6, 1.1), 1, *flat))
    for _ in range(7):
        x = r.uniform(5.5, 12)
        out.append((f'pano{r.integers(5)}', x, r.uniform(0.1, 0.4), 2.42 + r.uniform(0, 0.25), r.normal(0, 0.4), 0.0, 0.0, r.uniform(0.7, 1.2), 0, *flat))
        out.append((f'ponta{r.integers(4)}', x + r.normal(0, 0.4), 0.25, 2.6 + r.uniform(0, 0.4), r.normal(0, 0.3), 0.0, 0.0, r.uniform(0.8, 1.3), 1, *flat))
    return out


# ---------------------------------------------------------------- tudo junto

# Por nível: largura da folha de luz e a perda do JPEG; largura dos dois atlas; como é cada lado das pedras caídas e do cascalho;
# e que parte dos cartões de hera fica.
SHEETS = {2: (4096, 28), 1: (2048, 19), 0: (1024, 14)}
ATLAS = {2: 2048, 1: 1024, 0: 512}
FALLEN = {2: (0.6, MITRE), 1: (MITRE, FLAT), 0: (MITRE, None)}
SHARE = {2: 1, 1: 0.7, 0: 0.4}


def build():
    """Cada peça: nome, a etapa em que a pedra densa dela está guardada, recortes na folha de luz e cartões."""
    pieces = []
    for k, plan in enumerate(PLANS):
        D = cached(f'pedra{k}', lambda: stone(k))
        pieces.append((f'portal{k}', f'pedra{k}', *charts(k, D['B'], D['seen']), sprout(k, cached(f'frente{k}', lambda: facade(D)))))
    for j in range(FEET):
        D = cached(f'caidas{j}', lambda: fallen(j))
        pieces.append((f'pedras{j}', f'caidas{j}', *foot_charts(D), weeds(j, D)))
    pack([p[2] for p in pieces])
    return pieces


def lights(D, cs, cards, seed):
    light, out = Light(D, fans(cards)), {}
    for i, c in enumerate(cs):
        out[f'a{i}'], out[f'm{i}'] = light.bake(c, seed * 1000 + i)
    return out


def export(tiers=(2, 1, 0)):
    OUT.mkdir(parents=True, exist_ok=True)
    gather()
    color, alpha = atlas()
    faces, shape, mean = faces_sheet()
    pieces = build()
    load = lambda stage: dict(np.load(WORK / 'etapas' / f'{stage}.npz'))
    sheet, clear = np.zeros((SHEET_H, SHEET_W, 3), np.float32), []
    for i, (name, stage, cs, _, cards) in enumerate(pieces):
        L = cached(f'luz-{name}', lambda: lights(load(stage), cs, cards, i))
        clear.append(cached(f'claro-{name}', lambda: dict(L=light_cards(load(stage), cards)))['L'])
        for j, c in enumerate(cs):
            sheet[c.y : c.y + c.size[1], c.x : c.x + c.size[0]] = packed(fill(L[f'a{j}'], L[f'm{j}'], 24))
    orders = [ranked(p[4], L) for p, L in zip(pieces, clear)]
    for tier in tiers:
        (width, loss), side = SHEETS[tier], ATLAS[tier]
        small = lambda a: cv2.resize(a, (side, side // 2), interpolation=cv2.INTER_AREA)
        # O canto do miolo. No nível 0, sem suavização, uma junta é um risco de um ponto só: escura assim, pareceria tinta.
        sheet[: 2 * DARK, : 2 * DARK] = [0.07, 0.07, 0.3] if tier else [0.2, 0.2, 0]
        jpeg(OUT / f'folha-{tier}.jpg', planes(cv2.resize(sheet, (width, width // 2), interpolation=cv2.INTER_AREA)), loss)
        Image.fromarray(srgb(small(faces))).save(OUT / f'faces-{tier}.webp', quality=66, method=6)
        picks = [order[: round(SHARE[tier] * len(order))] for order in orders]
        photo = np.dstack([small(color), small(alpha)]).astype(np.float32)
        veils = []
        for k, (p, L, pick) in enumerate(zip(pieces[: len(PLANS)], clear, picks)):
            pick = [c for c in pick if flat(p[4][c])]
            veils.append(portrait([p[4][c] for c in pick], L[pick], ROWS_OF[tier], load(f'frente{k}')['wall'], photo, PORTRAIT[tier]))
        photo, veils = hang(veils, photo)
        # O recorte vai em poucos degraus, que a placa de vídeo alisa e pesam a metade. O alfa nunca é zero: há navegador que
        # apaga a cor do que é transparente, e a beirada das folhas sairia preta.
        steps = np.where(np.arange(len(photo)) < side // 2, 7, 3)[:, None]
        cut = (np.maximum(np.round(photo[..., 3] * steps) / steps, 0.04) * 255 + 0.5).astype(np.uint8)
        out, rgb = OUT / f'hera-{tier}.webp', srgb(photo[..., :3]).astype(int)
        save = lambda c: Image.fromarray(np.dstack([np.clip(c, 0, 255).astype(np.uint8), cut])).save(out, quality=65, method=6, exact=True)
        save(rgb)
        # O WebP guarda um ponto de cor para cada quatro de luz, e o rosa das flores, miúdas, se perde no verde em volta: ele
        # vai reforçado com o que se perdeu na primeira vez.
        pink = cv2.dilate((rgb[..., 0] > 1.6 * rgb[..., 1]).astype(np.uint8), np.ones((3, 3)))[..., None]
        save(rgb + pink * (rgb - np.asarray(Image.open(out).convert('RGB'))))
        meshes, share = [], side / 2 / len(photo)
        for i, (name, stage, cs, which, cards) in enumerate(pieces):
            D = load(stage)
            look = looks(D['B'], shape, i)
            put = lambda m: dress(D['B'], look, cs, which, *m, D.get('R'))
            if i < len(PLANS):
                near = cached(f'leve{i}-{tier}', lambda: dict(zip('pqo', light_stone(D, tier))))
                M, seen, charted, mixed = joined(D['B'], D['seen'], which, look, shape, mean)
                wall = load(f'frente{i}')['wall']
                p, t = shade(wall)
                blank = {k: np.zeros((len(p), n), np.uint8) for k, n in (('TEXCOORD_0', 2), ('TEXCOORD_1', 2), ('COLOR_0', 4))}
                meshes += [(f'{name}-sombra', dict(POSITION=p, **blank), t), (name, *with_core(*put((near['p'], near['q'], near['o'])), *dark_core(D, PLANS[i], wall))), (f'{name}-longe', *dress(M, mixed, cs, charted, *far_stone(M, seen)))]
            else:
                meshes += [(name, *put(light_fallen(D, *FALLEN[tier]))), (f'{name}-longe', *put(light_fallen(D, FLAT, None)))]
            leaves = lambda pick, rows: foliage([cards[c] for c in pick], clear[i][pick], rows, share)
            far = merge(*veils[i], *leaves([c for c in picks[i] if not flat(cards[c])], {})) if i < len(PLANS) else leaves(picks[i], {})
            meshes += [(f'{name}-folhas', *leaves(picks[i], ROWS_OF[tier])), (f'{name}-longe-folhas', *far)]
            for n, at, t in meshes[-4:]:
                log(n, tier, len(t), 'triângulos', len(at['POSITION']), 'pontos')
        raw = WORK / f'portais-{tier}.glb'
        glb(raw, [*meshes, ('soltas', *singles(share))])
        subprocess.run(['npx', '--yes', '@gltf-transform/cli@4.5.1', 'meshopt', str(raw), str(OUT / raw.name), '--level', 'high', '--quantize-texcoord', '13'], check=True, stdout=subprocess.DEVNULL)
    for f in sorted(OUT.iterdir()):
        log(f.name, f.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    download()
    export()
