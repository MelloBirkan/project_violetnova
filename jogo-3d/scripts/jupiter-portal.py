"""Faz as torres de nuvem de Júpiter e assa a luz delas em public/mundos/jupiter.

    python scripts/jupiter-portal.py <pasta de trabalho>

Leva meia hora. As ferramentas, e o que é preciso instalar, estão em formacoes.py. Não usa nenhum arquivo de fora:
a forma e a luz são calculadas aqui.

Cada torre nasce como um volume de gotinhas: golfadas de ar quente o incham, como numa nuvem de verdade, e dão bolotas
de 3 a 5 m feitas de bolotas de 1 m, feitas de outras de 20 cm. A luz do sol e a do céu andam por dentro dele em milhões
de caminhos, com dezenas de desvios cada um. O jogo recebe o próprio volume, mais ralo: em cada ponto, a distância até a
nuvem e a claridade. Recebe também um ladrilho de bolotas miúdas, que repõe o que se perdeu, e um miolo opaco e leve.
"""
from formacoes import *
from scipy.fft import fftfreq, irfftn, next_fast_len, rfftfreq, rfftn

OUT = PUBLIC / 'jupiter'

# Caixa do volume, lado de cada célula e quantas delas cabem numa célula da conta da luz espalhada.
LO, HI, CELL, COARSE = np.array([-19.2, -14.7, -5.4]), np.array([19.2, 14.7, 8.64]), 0.06, 3

# Cada torre, antes de crescer: tubos (x, y, z, raio) e bolotas postas à mão; vão (meia largura à esquerda e à direita,
# meia altura e quadratura); topo no caminho da nave; meia largura do pé debaixo do vão; contorno (altura, até onde a nuvem
# vai à esquerda e à direita): fora dele ela evapora.
TOWERS = [
    dict(seed=3, top=12.0, win=(6.2, 6.0, 2.66, 2.6), sill=10.5,
         reach=[(-15, 17.5, 18.0), (-8, 15.5, 16.0), (-2, 13.5, 14.0), (4, 11.8, 12.6), (8, 9.6, 10.8), (11, 7.4, 8.6), (13, 4.5, 6.0), (14.5, 2, 2)],
         tubes=[[(-13, -15, 1.0, 5.6), (-11.4, -6, 1.2, 4.9), (-10.2, 0, 0.8, 3.9), (-8.0, 5.0, 0.4, 3.7), (-3.6, 7.6, 0, 3.7), (3.0, 8.0, 0.3, 4.1), (8.2, 5.4, 0.4, 4.0), (10.2, 0, 0.5, 4.0), (12.0, -7, 1.2, 4.9), (13.8, -15, 1.4, 5.7)]],
         lobes=[(4.6, 7.2, 2.8, 3.1), (6.8, 4.4, 3.2, 2.3), (8.8, -3.6, 4.0, 2.9), (8.6, -9.2, 4.6, 3.5), (-9.6, -2.0, 3.4, 2.8), (-10.6, -8.2, 4.0, 3.6), (-7.2, 5.8, 2.4, 2.6), (-5.0, 8.8, 0.6, 2.2), (4.5, 9.4, 0.6, 2.7), (-1.0, 8.6, 1.0, 2.3)]),
    dict(seed=8, top=12.0, win=(6.5, 5.7, 2.66, 2.5), sill=10.5,
         reach=[(-15, 15.5, 19), (-8, 14, 17.5), (-2, 12.8, 16), (4, 12.0, 14.4), (8, 10.2, 12), (11, 8.2, 9.5), (13, 5, 6), (14.5, 2, 2)],
         tubes=[[(-11.5, -15, 1.2, 4.6), (-10.6, -6, 1.0, 3.7), (-10.0, 0, 0.6, 3.2), (-8.6, 4.8, 0.6, 3.6), (-4.4, 7.6, 0.4, 4.1), (1.8, 7.8, 0, 3.8), (7.0, 6.2, 0.2, 4.2), (10.6, 1.0, 0.5, 4.8), (12.6, -6, 1.2, 5.6), (14.2, -15, 1.4, 6.2)]],
         lobes=[(-6.4, 5.2, 3.0, 2.9), (-4.6, 7.8, 2.2, 2.8), (9.6, 3.2, 3.2, 3.0), (10.8, -3.0, 4.0, 3.5), (11.0, -9.4, 4.4, 3.8), (7.6, 7.8, 1.0, 2.6), (-11.2, -5.0, 3.2, 2.3), (-11.4, -10.6, 4.0, 3.0), (1.5, 8.6, 1.2, 2.3), (9.4, 6.8, 0.6, 2.4)]),
    dict(seed=21, top=12.0, win=(6.0, 6.2, 2.66, 2.7), sill=9.5,
         reach=[(-15, 17, 17.5), (-8, 14.5, 15), (-2, 12.6, 13), (3, 12.2, 12.6), (6, 13.5, 14), (9, 14.0, 14.5), (11.5, 11, 11.5), (13, 6, 6), (14.5, 2, 2)],
         tubes=[[(-12.5, -15, 1.0, 5.0), (-10.8, -7, 1.0, 4.2), (-9.6, -1, 0.6, 3.5), (-9.2, 4.4, 0.4, 3.7), (-6.0, 7.2, 0.2, 3.8), (0, 7.6, 0, 3.8), (6.0, 7.4, 0.2, 3.8), (9.4, 4.2, 0.4, 3.6), (9.8, -1, 0.6, 3.5), (11.0, -7, 1.0, 4.3), (12.8, -15, 1.2, 5.2)], [(-11, 7.6, 0, 2.6), (-8, 7.6, 0, 2.6)], [(8, 8.0, 0, 2.6), (11.5, 8.0, 0, 2.6)]],
         lobes=[(-10.0, 6.8, 1.8, 2.6), (10.4, 7.2, 1.8, 2.7), (-3.0, 7.0, 2.7, 2.6), (3.6, 6.6, 2.6, 2.5), (-9.6, -3.0, 3.4, 2.6), (9.8, -3.4, 3.6, 2.7), (-10.8, -9.6, 4.0, 3.3), (10.6, -9.8, 4.2, 3.4), (0.4, 8.6, 1.2, 2.5), (7.4, 5.0, 2.4, 2.2)]),
    # Mais leve, só para vãos altos.
    dict(seed=34, top=7.4, win=(6.3, 6.1, 2.66, 2.6), sill=10.5,
         reach=[(-15, 18, 17.5), (-8, 16, 15.5), (-2, 13.5, 13), (2, 11.6, 11), (5, 8.6, 8.2), (7, 5, 4.6), (9, 2, 2)],
         tubes=[[(-13.6, -15, 1.2, 5.6), (-11.8, -7, 1.2, 4.7), (-10.0, -1.4, 0.7, 3.8), (-7.2, 3.0, 0.4, 3.2), (-2.4, 4.5, 0.1, 2.5), (3.0, 4.5, 0.1, 2.5), (7.4, 2.6, 0.4, 3.0), (9.9, -1.6, 0.6, 3.7), (11.6, -7, 1.2, 4.6), (13.2, -15, 1.2, 5.5)]],
         lobes=[(-7.8, 3.2, 1.8, 2.7), (-9.8, -2.2, 3.2, 2.8), (-11.2, -8.6, 4.0, 3.6), (9.4, -2.6, 3.4, 2.8), (10.0, -9.2, 4.2, 3.5), (7.2, 3.2, 2.0, 2.2), (-2.6, 4.8, 1.3, 1.7), (2.6, 5.0, 1.2, 1.7)]),
]


# ---------------------------------------------------------------- ruído


@nb.njit(inline='always')
def bits(i, j, k, s):
    return int(cell(i, j, k, s) * 4294967296.0)


@jit
def bump(x, y, z, s):
    """Cocurutos redondos com um vinco em volta, cada um do seu tamanho: 1 no alto, 0 no vinco mais fundo."""
    i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    best = 9.0
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            for dk in (-1, 0, 1):
                h = bits(i + di, j + dj, k + dk, s)
                a = i + di + 0.08 + 0.84 * (h & 1023) / 1023.0 - x
                b = j + dj + 0.08 + 0.84 * ((h >> 10) & 1023) / 1023.0 - y
                c = k + dk + 0.08 + 0.84 * ((h >> 20) & 1023) / 1023.0 - z
                best = min(best, (a * a + b * b + c * c) * (0.75 + 0.6 * ((h >> 5) & 255) / 255.0))
    return max(0.0, 1.0 - best / 0.9)


@pjit
def windows(P, win):
    out = np.empty(len(P))
    for i in nb.prange(len(P)):
        out[i] = window(P[i, 0], P[i, 1], win)
    return out


@jit
def crisp(x, y, z, seed):
    """Onde a nuvem é crespa (1) e onde é lisa e esfumada (0)."""
    c = 0.55 + 0.95 * noise(x / 3.6, y / 3.6, z / 3.6, seed + 50) + 0.45 * noise(x / 1.5, y / 1.5, z / 1.5, seed + 51)
    return min(1.0, max(0.0, c))


@pjit
def crisps(P, seed):
    out = np.empty(len(P))
    for i in nb.prange(len(P)):
        out[i] = crisp(P[i, 0], P[i, 1], P[i, 2], seed)
    return out


# ---------------------------------------------------------------- a nuvem cresce

# Grade do fluido: lado da célula, cantos e duração de cada passo. Golfadas: raio, quantas, e de quando até quando saem.
AIR, FROM, TO, DT, STEPS = 0.18, np.array([-19.8, -15.3, -6.3]), np.array([19.8, 17.1, 9.9]), 0.08, 56
PUFFS = [(2.4, 30, 0.0, 0.55), (1.7, 120, 0.05, 0.75), (1.15, 380, 0.2, 0.9), (0.75, 1000, 0.35, 0.97)]


@jit
def tri(g, x, y, z):
    """Valor interpolado, em coordenadas da grade."""
    nx, ny, nz = g.shape
    x, y, z = min(max(x, 0.0), nx - 1.001), min(max(y, 0.0), ny - 1.001), min(max(z, 0.0), nz - 1.001)
    i, j, k = int(x), int(y), int(z)
    u, v, w = x - i, y - j, z - k
    return ((g[i, j, k] * (1 - w) + g[i, j, k + 1] * w) * (1 - v) + (g[i, j + 1, k] * (1 - w) + g[i, j + 1, k + 1] * w) * v) * (1 - u) + (
        (g[i + 1, j, k] * (1 - w) + g[i + 1, j, k + 1] * w) * (1 - v) + (g[i + 1, j + 1, k] * (1 - w) + g[i + 1, j + 1, k + 1] * w) * v
    ) * u


@jit
def front(x, y):
    """Até onde a nuvem pode avançar para a câmera: junto ao vão fica rente à parede que bate, e dali em diante se debruça."""
    return min(6.5, 1.5 + 0.55 * max(0.0, abs(y) - 3.4) + 1.3 * max(0.0, abs(x) - 2.4))


@jit
def clearance(x, y, z, win, seed):
    """Metros até onde a nuvem não pode entrar: o vão e, no caminho da nave, o que fica à frente da parede que bate."""
    side = ramp(2.6, 5.0, abs(x))
    wx = x + side * (noise(x / 3.5, y / 3.5, z / 3.5, seed + 7) + 0.3 * noise(x / 1.2, y / 1.2, z / 1.2, seed + 8))
    wy = y + side * (0.8 * noise(x / 3.5, y / 3.5, z / 3.5, seed + 9) + 0.3 * noise(x / 1.2, y / 1.2, z / 1.2, seed + 10))
    # A garganta fica no meio; para a frente e para trás o vão se abre um pouco.
    hole = window(wx, wy, win) - 0.07 * max(0.0, abs(z) - 0.8) ** 1.6 - 0.5 * side * (1 - bump(x / 1.3, y / 1.3, z / 1.3, seed + 12))
    return min(hole, front(x, y) + 0.9 * bump(x / 1.9, y / 1.9, 0.3, seed + 11) + 0.4 * bump(x / 0.8, y / 0.8, 0.7, seed + 13) - z)


@pjit
def start(f, S, win, top, sill, seed):
    """
    O embrião: bolas juntas, o pé debaixo do vão e a verga em cima dele. E a distância de cada ponto ao vão e ao miolo
    que nunca se desfaz: um aro em volta do vão que, no caminho da nave, vai até perto da parede que bate.
    """
    nx, ny, nz = f.shape
    free, core = np.empty_like(f), np.empty_like(f)
    for i in nb.prange(nx):
        x = FROM[0] + i * AIR
        for j in range(ny):
            y = FROM[1] + j * AIR
            for k in range(nz):
                z = FROM[2] + k * AIR
                d = 5.0
                for s in range(len(S)):
                    d = smin(d, np.sqrt((x - S[s, 0]) ** 2 + (y - S[s, 1]) ** 2 + (z - S[s, 2]) ** 2) - S[s, 3], 0.6)
                d = smin(d, box(x, y + 10.0, z + 0.2, sill, 6.6, 1.5, 0.5), 1.0)
                f[i, j, k] = smin(d, box(x, y - (3.2 + top - 1.5) / 2, z + 0.2, 5.0, (top - 4.7) / 2, 1.5, 0.5), 1.0)
                free[i, j, k] = clearance(x, y, z, win, seed)
                knob = bump(x / 1.3, y / 1.3, z / 1.3, seed + 14)
                ring = max(window(x, y, win) - 2.8, abs(z) - 1.2)
                core[i, j, k] = min(ring, box(x, abs(y) - 4.1, z, 3.6, 1.5, 1.5, 0.7)) + 0.15 - 0.5 * knob
    return free, core


@pjit
def carry(q, u, v, w, a):
    """Leva `q` com o vento: cada ponto recebe o que estava no lugar de onde o ar dele veio."""
    nx, ny, nz = q.shape
    out = np.empty_like(q)
    for i in nb.prange(nx):
        for j in range(ny):
            for k in range(nz):
                x, y, z = i - 0.5 * a * u[i, j, k], j - 0.5 * a * v[i, j, k], k - 0.5 * a * w[i, j, k]
                out[i, j, k] = tri(q, i - a * tri(u, x, y, z), j - a * tri(v, x, y, z), k - a * tri(w, x, y, z))
    return out


@pjit
def sharpen(q, one, two, u, v, w, a):
    """Desfaz o borrão de levar: vai, volta e desconta a diferença, sem passar do que já havia em volta."""
    nx, ny, nz = q.shape
    for i in nb.prange(nx):
        for j in range(ny):
            for k in range(nz):
                x = min(max(i - a * u[i, j, k], 0.0), nx - 1.001)
                y = min(max(j - a * v[i, j, k], 0.0), ny - 1.001)
                z = min(max(k - a * w[i, j, k], 0.0), nz - 1.001)
                lo, hi = 1e9, -1e9
                for e in range(int(x), int(x) + 2):
                    for g in range(int(y), int(y) + 2):
                        for h in range(int(z), int(z) + 2):
                            lo, hi = min(lo, q[e, g, h]), max(hi, q[e, g, h])
                one[i, j, k] = min(hi, max(lo, one[i, j, k] + 0.5 * (q[i, j, k] - two[i, j, k])))
    return one


def advect(q, V):
    one = carry(q, *V, DT / AIR)
    return sharpen(q, one, carry(one, *V, -DT / AIR), *V, DT / AIR)


@pjit
def blow(push, c, heat, P):
    """Cada golfada é uma fonte de ar quente, e é nuvem no meio. P: lugar, raio, força e quanto falta para acabar."""
    nx, ny, nz = push.shape
    for i in nb.prange(nx):
        x = FROM[0] + i * AIR
        for s in range(len(P)):
            r = P[s, 3]
            if abs(x - P[s, 0]) > r:
                continue
            for j in range(max(0, int((P[s, 1] - r - FROM[1]) / AIR)), min(ny, int((P[s, 1] + r - FROM[1]) / AIR) + 2)):
                for k in range(max(0, int((P[s, 2] - r - FROM[2]) / AIR)), min(nz, int((P[s, 2] + r - FROM[2]) / AIR) + 2)):
                    d = ((x - P[s, 0]) ** 2 + (FROM[1] + j * AIR - P[s, 1]) ** 2 + (FROM[2] + k * AIR - P[s, 2]) ** 2) / (r * r)
                    if d < 1:
                        push[i, j, k] += P[s, 4] * (1 - d) ** 2
                    if d < 0.36:
                        heat[i, j, k] = 1
                    if d < 0.23:
                        c[i, j, k] = 1


@pjit
def swirl(u, v, w, e):
    """Devolve aos redemoinhos miúdos a força que a grade lhes tira."""
    nx, ny, nz = u.shape
    R = np.zeros((nx, ny, nz, 4), np.float32)
    for i in nb.prange(1, nx - 1):
        for j in range(1, ny - 1):
            for k in range(1, nz - 1):
                a = w[i, j + 1, k] - w[i, j - 1, k] - v[i, j, k + 1] + v[i, j, k - 1]
                b = u[i, j, k + 1] - u[i, j, k - 1] - w[i + 1, j, k] + w[i - 1, j, k]
                c = v[i + 1, j, k] - v[i - 1, j, k] - u[i, j + 1, k] + u[i, j - 1, k]
                R[i, j, k, 0], R[i, j, k, 1], R[i, j, k, 2], R[i, j, k, 3] = a, b, c, np.sqrt(a * a + b * b + c * c)
    for i in nb.prange(2, nx - 2):
        for j in range(2, ny - 2):
            for k in range(2, nz - 2):
                x, y, z = R[i + 1, j, k, 3] - R[i - 1, j, k, 3], R[i, j + 1, k, 3] - R[i, j - 1, k, 3], R[i, j, k + 1, 3] - R[i, j, k - 1, 3]
                g = e / (np.sqrt(x * x + y * y + z * z) + 1e-3)
                a, b, c = R[i, j, k, 0], R[i, j, k, 1], R[i, j, k, 2]
                u[i, j, k] += g * (y * c - z * b)
                v[i, j, k] += g * (z * a - x * c)
                w[i, j, k] += g * (x * b - y * a)


def settle(V, push, L):
    """Tira do vento o que amontoaria ar: o que entra em cada célula sai dela, menos onde há golfada."""
    d = sum(np.roll(x, -1, i) - x for i, x in enumerate(V)) - push * AIR
    p = irfftn(rfftn(d - d.mean(), workers=2) * L, s=d.shape, workers=2).astype(np.float32)
    for i, x in enumerate(V):
        x -= p - np.roll(p, 1, i)


def grow(k):
    """
    Cúmulo de verdade: golfadas de ar quente nascem junto à beirada de um embrião e a empurram para fora, num fluido
    sem atrito. As bolotas, as dobras e os farrapos são o que esse vento faz.
    """
    v, r = TOWERS[k], np.random.default_rng(TOWERS[k]['seed'])
    dim = [next_fast_len(int(n)) for n in np.ceil((TO - FROM) / AIR)]
    S = [[*l[:3], l[3] - 1.5] for l in v['lobes']]
    for t in v['tubes']:
        for a, b in zip(np.array(t, float), np.array(t[1:], float)):
            n = int(np.ceil(np.linalg.norm(b[:3] - a[:3]) / 2.2))
            for i in range(n):
                c = a + (b - a) * (i + r.random()) / n
                R = c[3] * r.uniform(0.6, 0.9)
                S.append([*(c[:3] + unit(r.normal(size=3)) * (c[3] - R) * r.uniform(0.6, 1.1)), max(0.8, R - 1.5)])
    d = np.empty(dim, np.float32)
    free, core = start(d, np.array(S, float), np.array(v['win'], float), v['top'], v['sill'], v['seed'] * 100)
    open_ = np.clip(0.5 + free / AIR, 0, 1).astype(np.float32)
    full = np.clip(0.5 - core / (2 * AIR), 0, 1).astype(np.float32) * open_
    c = np.clip(0.5 - d / (2 * AIR), 0, 1).astype(np.float32) * open_
    heat = c * 0.3
    x, y, z = [o.reshape(np.roll([-1, 1, 1], i)) for i, o in enumerate(FROM[q] + np.arange(dim[q]) * AIR for q in range(3))]
    # O miolo e o pé ficam no lugar; perto do limite da frente o ar segura as bolotas.
    hold = np.exp(-DT * (1.5 * np.clip(-d - 0.5, 0, 1) + 3 * np.clip(-13 - y, 0, 1) + 4 * smooth(5.0, 8.0, z))).astype(np.float32)
    out = np.array(v['reach'], float).T
    over = np.maximum(np.maximum(-x - np.interp(y, out[0], out[1]), x - np.interp(y, out[0], out[2])), y - out[0, -1] + 3)
    dry = np.exp(-DT * 8 * np.clip((over - 0.5) / 2.5, 0, 1)).astype(np.float32)
    near = np.array([[front(a, b) for b in y.ravel()] for a in x.ravel()])
    V = [gaussian_filter(r.normal(size=dim).astype(np.float32), 1.6 / AIR, mode='wrap') for _ in range(3)]
    V = [x * (0.6 / x.std()) for x in V]
    w = [2 - 2 * np.cos(2 * np.pi * q) for q in (fftfreq(dim[0]), fftfreq(dim[1]), rfftfreq(dim[2]))]
    L = w[0][:, None, None] + w[1][None, :, None] + w[2][None, None, :]
    L[0, 0, 0] = np.inf
    L = (-1 / L).astype(np.float32)
    live = np.zeros((0, 6))
    for s in range(STEPS):
        t, born = s / STEPS, []
        # As bolotas postas à mão crescem devagar, do meio para fora.
        for l in v['lobes']:
            if t < 0.5 and r.random() < 2 / STEPS:
                born.append([*(np.array(l[:3]) + r.normal(size=3) * 0.2 * l[3] - [0, 0.5, 0.3 * l[3]]), l[3] * 0.95, 2.4, 1.0])
        inside = np.pad(c > 0.5, 1)
        edge = np.argwhere(inside[1:-1, 1:-1, 1:-1] & ~np.logical_and.reduce([np.roll(inside, q, i)[1:-1, 1:-1, 1:-1] for i in range(3) for q in (1, -1)]))
        edge = edge[(edge[:, 2] * AIR + FROM[2] > -3) & (edge[:, 1] * AIR + FROM[1] > -13.5)]
        for size, many, a, b in PUFFS:
            e = edge[r.integers(len(edge), size=r.poisson(many / ((b - a) * STEPS)) if a <= t < b else 0)]
            g = np.stack([c[tuple((e - o).T)] - c[tuple(np.minimum(e + o, np.array(dim) - 1).T)] for o in np.eye(3, dtype=int)], 1)
            P = e * AIR + FROM - unit(g) * size * 0.45
            ok = (free[tuple(e.T)] > size * 0.5) & (P[:, 2] + size * 0.75 < near[e[:, 0], e[:, 1]]) & (over[e[:, 0], e[:, 1], 0] < -0.4 * size)
            n = len(P)
            born += list(np.c_[P, size * r.uniform(0.8, 1.25, n), 3.07 * r.uniform(0.5, 1.5, n), np.full(n, 0.4)][ok])
        live = np.vstack([live, np.reshape(born, (-1, 6))])
        push = np.zeros(dim, np.float32)
        blow(push, c, heat, live)
        i = tuple(np.clip(np.round((live[:, :3] - FROM) / AIR).astype(int), 0, np.array(dim) - 1).T)
        live[:, :3] += np.stack([x[i] for x in V], 1) * DT
        live[:, 5] -= DT
        live = live[live[:, 5] > 0]
        V[1] += DT * 1.6 * heat * c
        swirl(*V, 0.35 * AIR * 0.8)
        for x in V:
            x *= hold
        settle(V, push, L)
        c, heat, *V = [advect(x, V) for x in (c, heat, *V)]
        c = np.maximum(np.clip((c - 0.5) * 1.04 + 0.5, 0, 1) * dry * open_, full)
        heat *= np.exp(-DT / 2.5)
        if s % 14 == 13:
            log('cresce', k, s + 1, 'de', STEPS, round(float(c.sum() * AIR**3)), 'm3')
    return dict(c=(c * 255).astype(np.uint8))


# ---------------------------------------------------------------- forma


@pjit
def distances(c, turns):
    """Troca a quantidade de nuvem pela distância até a beirada, em células."""
    nx, ny, nz = c.shape
    f = np.empty((nx, ny, nz), np.float32)
    for i in nb.prange(nx):
        for j in range(ny):
            for k in range(nz):
                f[i, j, k] = (127.5 - c[i, j, k]) / 127.5
    sign = f / np.sqrt(f * f + 0.25)
    for _ in range(turns):
        g = f.copy()
        for i in nb.prange(1, nx - 1):
            for j in range(1, ny - 1):
                for k in range(1, nz - 1):
                    d = g[i, j, k]
                    s = 1.0 if sign[i, j, k] > 0 else -1.0
                    a = max(max(s * (d - g[i - 1, j, k]), -s * (g[i + 1, j, k] - d)), 0.0)
                    b = max(max(s * (d - g[i, j - 1, k]), -s * (g[i, j + 1, k] - d)), 0.0)
                    e = max(max(s * (d - g[i, j, k - 1]), -s * (g[i, j, k + 1] - d)), 0.0)
                    f[i, j, k] = d - 0.45 * sign[i, j, k] * (np.sqrt(a * a + b * b + e * e) - 1)
    return f


@pjit
def refine(g, f):
    """Passa a distância da grade do vento para a fina, sem as quinas da interpolação reta."""
    nx, ny, nz = f.shape
    for i in nb.prange(nx):
        for j in range(ny):
            for m in range(nz):
                X, Y, Z = (LO[0] + i * CELL - FROM[0]) / AIR, (LO[1] + j * CELL - FROM[1]) / AIR, (LO[2] + m * CELL - FROM[2]) / AIR
                a, b, c = int(X + 0.5), int(Y + 0.5), int(Z + 0.5)
                u, v, w = X - a, Y - b, Z - c
                s = 0.0
                for di in range(-1, 2):
                    p = 0.75 - u * u if di == 0 else 0.5 * (0.5 + di * u) ** 2
                    for dj in range(-1, 2):
                        q = p * (0.75 - v * v if dj == 0 else 0.5 * (0.5 + dj * v) ** 2)
                        for dk in range(-1, 2):
                            s += q * (0.75 - w * w if dk == 0 else 0.5 * (0.5 + dk * w) ** 2) * g[a + di, b + dj, c + dk]
                f[i, j, m] = s * AIR


@pjit
def union(f, S, k, reach):
    """Junta bolas ao campo de distância."""
    nx, ny, nz = f.shape
    for i in nb.prange(nx):
        x = LO[0] + i * CELL
        for s in range(len(S)):
            cx, cy, cz, r = S[s]
            R = r + reach
            dx = x - cx
            if abs(dx) >= R:
                continue
            ry = np.sqrt(R * R - dx * dx)
            for j in range(max(0, int(np.ceil((cy - ry - LO[1]) / CELL))), min(ny - 1, int(np.floor((cy + ry - LO[1]) / CELL))) + 1):
                a = dx * dx + (LO[1] + j * CELL - cy) ** 2
                if a >= R * R:
                    continue
                rz = np.sqrt(R * R - a)
                for m in range(max(0, int(np.ceil((cz - rz - LO[2]) / CELL))), min(nz - 1, int(np.floor((cz + rz - LO[2]) / CELL))) + 1):
                    f[i, j, m] = smin(f[i, j, m], np.sqrt(a + (LO[2] + m * CELL - cz) ** 2) - r, k * r)


@pjit
def warp(f, seed, amp, lam, win):
    """Torce o campo, para nenhuma bolota sair redonda de compasso. Perto da beirada do vão, não mexe."""
    nx, ny, nz = f.shape
    out = np.empty_like(f)
    for i in nb.prange(nx):
        x = LO[0] + i * CELL
        for j in range(ny):
            y = LO[1] + j * CELL
            a = amp / CELL * ramp(0.1, 1.8, max(window(x, y, win), abs(x) - 3.0))
            for m in range(nz):
                d = f[i, j, m]
                out[i, j, m] = d
                if abs(d) > 1.0 or a == 0:
                    continue
                X, Y, Z = x / lam, y / lam, (LO[2] + m * CELL) / lam
                u = i + a * (noise(X, Y, Z, seed) + 0.5 * noise(2.1 * X, 2.1 * Y, 2.1 * Z, seed + 3))
                v = j + a * (noise(X, Y, Z, seed + 1) + 0.5 * noise(2.1 * X, 2.1 * Y, 2.1 * Z, seed + 4))
                w = m + a * (noise(X, Y, Z, seed + 2) + 0.5 * noise(2.1 * X, 2.1 * Y, 2.1 * Z, seed + 5))
                out[i, j, m] = tri(f, u, v, w)
    return out


@jit
def curly(x, y, z, seed):
    """Quanto a miudeza se levanta ali: muito onde a nuvem é crespa, quase nada onde é lisa."""
    return 0.25 + 0.75 * crisp(x, y, z, seed)


@jit
def floret(x, y, z, seed, lam):
    """Miudeza de couve-flor de um tamanho só, em metros para fora da superfície."""
    x, y, z = x / lam, y / lam, z / lam
    a, b = noise(x / 1.4, y / 1.4, z / 1.4, seed + 70), noise(x / 1.4, y / 1.4, z / 1.4, seed + 71)
    return 0.35 * lam * (bump(x + 0.35 * a, y + 0.35 * b, z, seed + int(lam * 100)) - 0.45)


@pjit
def finish(f, seed):
    """Última miudeza, e a beirada do vão no lugar em que a nave bate."""
    nx, ny, nz = f.shape
    for i in nb.prange(nx):
        x = LO[0] + i * CELL
        k = 2.5 * ramp(2.7, 4.5, abs(x))
        for j in range(ny):
            y = LO[1] + j * CELL
            s = np.sign(y)
            # Onde a garganta é mais estreita muda de um lado para o outro.
            mid = 0.7 * noise(x / 1.6, s * 0.7, 0.5, seed + 92)
            for m in range(nz):
                z = LO[2] + m * CELL
                if abs(f[i, j, m]) < 0.5:
                    f[i, j, m] -= curly(x, y, z, seed) * (floret(x, y, z, seed, 0.34) + floret(x, y, z, seed, 0.19))
                if abs(x) < 4.5 and abs(y) < 5:
                    # Bolotas compridas na espessura da parede, para o recorte continuar à vista de qualquer distância.
                    a = 0.14 * (1 - bump(x / 0.8, s * 7.3, z / 2.5, seed + 90)) + 0.05 * (1 - bump(x / 0.3, s * 7.3, z / 0.6, seed + 91))
                    lip = 2.56 + a + 0.3 * ((z - mid) / 1.4) ** 2
                    f[i, j, m] = max(min(f[i, j, m], max(lip - abs(y), abs(z) - 1.3) + k), lip - 0.02 - abs(y) - k)


@jit
def throw(P, rs, chance, gap, size, seed):
    """Atira bolas nos pontos, das maiores para as menores, sem uma cobrir a outra. Devolve ponto e raio."""
    np.random.seed(seed)
    lo = np.array([P[:, c].min() for c in range(3)]) - 0.01
    dim = [int((P[:, c].max() - lo[c]) / size) + 2 for c in range(3)]
    head, after = np.full((dim[0], dim[1], dim[2]), -1, np.int32), np.full(len(P), -1, np.int32)
    at, radius, n = np.empty(len(P), np.int64), np.empty(len(P)), 0
    for p in range(len(rs)):
        for a in range(len(P)):
            r = rs[p] * (0.8 + 0.45 * np.random.random())
            x, y, z = P[a]
            ci, cj, ck = int((x - lo[0]) / size), int((y - lo[1]) / size), int((z - lo[2]) / size)
            free = np.random.random() < chance[p]
            for i in range(max(0, ci - 1), min(dim[0], ci + 2)):
                for j in range(max(0, cj - 1), min(dim[1], cj + 2)):
                    for k in range(max(0, ck - 1), min(dim[2], ck + 2)):
                        q = head[i, j, k] if free else -1
                        while q >= 0:
                            o = P[at[q]]
                            if (o[0] - x) ** 2 + (o[1] - y) ** 2 + (o[2] - z) ** 2 < (gap * (radius[q] + r)) ** 2:
                                free = False
                                break
                            q = after[q]
            if free:
                at[n], radius[n], after[n] = a, r, head[ci, cj, ck]
                head[ci, cj, ck] = n
                n += 1
    return at[:n], radius[:n]


def surface(f, step):
    """Pontos da superfície e para onde ela olha."""
    g = f[::step, ::step, ::step]
    p = marching_cubes(g, 0)[0]
    a = np.round(p).astype(int)
    n = np.stack([g[tuple(np.minimum(a + e, np.array(g.shape) - 1).T)] - g[tuple(np.maximum(a - e, 0).T)] for e in np.eye(3, dtype=int)], 1)
    return p * CELL * step + LO, unit(n)


def shape(k):
    """Campo de distância da torre: negativo dentro da nuvem. Guardado em passos de 5 mm."""
    v, r = TOWERS[k], np.random.default_rng(TOWERS[k]['seed'])
    seed, win = v['seed'] * 100, np.array(v['win'], float)
    f = np.empty(np.ceil((HI - LO) / CELL / COARSE).astype(int) * COARSE, np.float32)
    refine(distances(cached(f'vento-{k}', lambda: grow(k))['c'], 14), f)
    # Bolotas de 20 a 90 cm, miúdas demais para a grade do vento, onde a nuvem é crespa.
    P, N = surface(f, 2)
    pick = r.permutation(len(P))
    pick = pick[(N[pick, 2] > -0.6) & (r.random(len(P)) < 1.3 * crisps(P[pick], seed) - 0.15)]
    P, N = P[pick], N[pick]
    rs = np.array([0.46, 0.33, 0.24, 0.17])
    at, R = throw(P, rs, np.array([0.3, 0.5, 0.75, 0.85]), 0.6, 3 * rs[0], v['seed'])
    P, N = P[at], N[at]
    sink = r.uniform(0.42, 0.78, len(R)) - 0.12 * np.clip(N[:, 1], 0, 1) + 0.15 * np.clip(-N[:, 1], 0, 1)
    # Perto do vão, a bolota só sai até a beirada.
    room = windows(P, win) - 0.03
    sink = np.where(room < 1.5, np.maximum(sink, 1 - np.maximum(room, 0) / R), sink)
    union(f, np.c_[P - N * (R * sink)[:, None], R], 0.16, 0.4)
    f = warp(f, seed + 20, 0.16, 0.7, win)
    finish(f, seed)
    log('torre', k, len(R), 'bolotas')
    return dict(f=np.clip(f * 200, -127, 127).astype(np.int8))


# ---------------------------------------------------------------- luz dentro do volume

# Espessura da beirada da nuvem e quantos desvios a luz sofre por metro: no contorno das bolotas, que é nítido, e no
# miolo, ralo o bastante para a luz atravessar o que é fino.
EDGE, HARD, SOFT = 0.10, 14.0, 3.0
SUNS = np.array(SUNS)


@nb.njit(inline='always')
def dense(d):
    """Densidade, de 0 a 1, pela distância guardada no campo."""
    return min(1.0, max(0.0, 0.5 - d * (0.005 / EDGE)))


@pjit
def coarse(f, n):
    """Médias da densidade em células maiores."""
    out = np.empty((f.shape[0] // n, f.shape[1] // n, f.shape[2] // n), np.float32)
    for i in nb.prange(out.shape[0]):
        for j in range(out.shape[1]):
            for k in range(out.shape[2]):
                a = 0.0
                for x in range(n):
                    for y in range(n):
                        for z in range(n):
                            a += dense(f[i * n + x, j * n + y, k * n + z])
                out[i, j, k] = a / n**3
    return out


@pjit
def shine(f, sun, h, sigma, fine):
    """Quanto do sol chega a cada célula sem desviar: uma fatia depois da outra, a partir do lado dele."""
    nx, ny, nz = f.shape
    T = np.empty((nx, ny, nz), np.uint8)
    now, last = np.empty((ny, nz), np.float32), np.ones((ny, nz), np.float32)
    step = h / abs(sun[0])
    dj, dk = sun[1] * step / h, sun[2] * step / h
    for c in range(nx):
        i = c if sun[0] < 0 else nx - 1 - c
        for j in nb.prange(ny):
            j0 = int(np.floor(j + dj))
            v = j + dj - j0
            for k in range(nz):
                k0 = int(np.floor(k + dk))
                w = k + dk - k0
                a = b = 1.0
                if 0 <= j0 < ny:
                    a = (last[j0, k0] if k0 < nz else 1.0) * (1 - w) + (last[j0, k0 + 1] if k0 + 1 < nz else 1.0) * w
                if j0 + 1 < ny:
                    b = (last[j0 + 1, k0] if k0 < nz else 1.0) * (1 - w) + (last[j0 + 1, k0 + 1] if k0 + 1 < nz else 1.0) * w
                d = dense(f[i, j, k]) if fine else f[i, j, k] / 255.0
                now[j, k] = (a * (1 - v) + b * v) * np.exp(-sigma * step * d)
                T[i, j, k] = int(now[j, k] * 255 + 0.5)
        last[:] = now
    return T


@nb.njit(inline='always')
def rnd(s):
    s ^= s << np.uint64(13)
    s ^= s >> np.uint64(7)
    s ^= s << np.uint64(17)
    return s, (s >> np.uint64(11)) * 1.1102230246251565e-16


@pjit
def scatter(rho, gap, Ta, Tb, sigma, keep, sea, pts, n):
    """Luz que chega a cada ponto depois de andar por dentro da nuvem: sol, sol da torre espelhada e céu."""
    nx, ny, nz = rho.shape
    out = np.zeros((len(pts), 3), np.float32)
    for q in nb.prange(len(pts)):
        s = np.uint64(q * 7919 + 12345) * np.uint64(0x9E3779B97F4A7C15) | np.uint64(1)
        A = B = C = 0.0
        for a in range(n):
            s, u = rnd(s)
            s, v = rnd(s)
            s, w = rnd(s)
            x, y, z = pts[q, 0] + u - 0.5, pts[q, 1] + v - 0.5, pts[q, 2] + w - 0.5
            for o in range(400):
                s, u = rnd(s)
                s, v = rnd(s)
                if o == 0:
                    u, v = (a % 4 + u) / 4, (a // 4 % 4 + v) / 4
                dy = 1 - 2 * u
                c = np.sqrt(max(0.0, 1 - dy * dy))
                dx, dz = c * np.cos(2 * np.pi * v), c * np.sin(2 * np.pi * v)
                out_ = False
                while True:
                    if not (0 <= x < nx - 1 and 0 <= y < ny - 1 and 0 <= z < nz - 1):
                        out_ = True
                        break
                    d = gap[int(x + 0.5), int(y + 0.5), int(z + 0.5)] - 1.0
                    if d > 1.0:
                        x, y, z = x + dx * d, y + dy * d, z + dz * d
                        continue
                    s, u = rnd(s)
                    t = -np.log(1 - u) / sigma
                    x, y, z = x + dx * t, y + dy * t, z + dz * t
                    if not (0 <= x < nx - 1 and 0 <= y < ny - 1 and 0 <= z < nz - 1):
                        out_ = True
                        break
                    s, u = rnd(s)
                    if u < rho[int(x + 0.5), int(y + 0.5), int(z + 0.5)]:
                        break
                if out_:
                    # Céu mais claro perto do horizonte; embaixo, o mar de nuvens ensolarado.
                    C += sea if dy < 0 else 1.0 - 0.45 * dy
                    break
                # O pouco que a nuvem absorve encerra o caminho em vez de pesar nele: nada de pontos acesos.
                s, u = rnd(s)
                if u > keep:
                    break
                i, j, k = int(x + 0.5), int(y + 0.5), int(z + 0.5)
                A += Ta[i, j, k]
                B += Tb[i, j, k]
        out[q] = np.array([A / (255 * 4 * np.pi * n), B / (255 * 4 * np.pi * n), C / n])
    return out


def light(k):
    f = cached(f'forma-{k}', lambda: shape(k))['f']
    rho = coarse(f, COARSE)
    gap = distance_transform_edt(rho < 0.002).astype(np.float32)
    deep = distance_transform_edt(rho > 0.998) * CELL * COARSE
    H = CELL * COARSE
    T = [shine((rho * 255).astype(np.uint8), s, H, SOFT, False) for s in SUNS]
    # Só conta onde a vista alcança: perto da beirada, e não nas costas da torre.
    at = np.argwhere((rho > 0.01) & (deep < 0.5))
    at = at[at[:, 2] * H + LO[2] > -2.6]
    log('luz', k, len(at), 'pontos')
    J, M = np.zeros((*rho.shape, 3), np.float32), np.zeros(rho.shape, np.float32)
    i = tuple(at.T)
    J[i] = np.concatenate([scatter(rho, gap, *T, SOFT * H, 0.995, 1.3, p.astype(float), 12) for p in np.array_split(at, 6)])
    M[i] = 1
    g = np.maximum(gaussian_filter(M, 0.8), 1e-3)
    for c in range(3):
        J[..., c] = gaussian_filter(J[..., c], 0.8) / g
    # Quanto de nuvem há em volta de cada ponto, do palmo ao lobo inteiro: acima de zero é fresta, abaixo é cocuruto.
    around = sum(w * (gaussian_filter(rho, s) - m) for w, s, m in ((1.5, 0.7, 0.5), (2.0, 3.1, 0.5), (2.0, 7.0, 0.45)))
    return dict(J=J, around=around.astype(np.float32), gap=gap, Ta=shine(f, SUNS[0], CELL, HARD, True), Tb=shine(f, SUNS[1], CELL, HARD, True))


# ---------------------------------------------------------------- o que vai para o jogo

# A caixa do volume, o lado de um ponto dele por nível de qualidade e a perda da folha; fatias por linha. Como a distância é
# guardada: o valor na superfície e em quantos metros ela se aproxima do branco. E a claridade: o máximo e a curva. São os
# mesmos números de src/worlds/jupiter/volume.ts.
START, END = np.array([-18, -12.96, -3]), np.array([18, 14.4, 7.08])
GRAIN, COLS = {2: (0.18, 86), 1: (0.24, 84), 0: (0.36, 82)}, 7
ZERO, SPAN, BRIGHT, CURVE = 0.25, 1.6, 3.4, 2.4
# Metros do miolo para dentro da nuvem, mais do que o jogo cava nela: na borda do vão, no resto do caminho da nave e dos
# lados. E os triângulos dele, de perto e de longe.
CORE, TRIS = (0.2, 0.5, 0.95), {2: (1500, 500), 1: (1000, 400), 0: (600, 300)}


def metres(k):
    """Distância até a nuvem em metros, também longe dela, onde o campo guardado já não conta."""
    f = cached(f'forma-{k}', lambda: shape(k))['f'] * np.float32(0.005)
    out, deep = [distance_transform_edt(side).astype(np.float32) * CELL - CELL / 2 for side in (f > 0, f <= 0)]
    return np.where(np.abs(f) < 0.6, f, np.where(f > 0, np.maximum(out, 0.6), -np.maximum(deep, 0.6)))


def grade(x):
    """Junta as luzes numa claridade só, mais funda nas frestas; a cor sai dela, no jogo."""
    L = (9.0 * x[..., :2] + 1.8 * x[..., 3:5] + 0.08 * x[..., 2:3]) * np.exp(-x[..., 5:6])
    L = 0.65 * L**1.5
    # A nuvem nunca fica preta, e o branco chega devagar.
    L += 0.11 * np.exp(-L / 0.11)
    L /= np.sqrt(1 + (L / 4) ** 2)
    return np.clip(L / BRIGHT, 0, 1) ** (1 / CURVE)


def spread(x, ok, s):
    """Média em volta de cada ponto, só do que vale."""
    return gaussian_filter(np.where(ok, x, 0), s) / np.maximum(gaussian_filter(np.asarray(ok, np.float32), s), 1e-3)


def glow(k, d):
    """Claridade da torre e da espelhada em células grandes: a da beirada da nuvem, que se estende para fora e para dentro dela."""
    D = cached(f'luz-{k}', lambda: light(k))
    J, n = D['J'], COARSE
    # As células miúdas de cada uma das grandes.
    parts = lambda x: x.reshape(J.shape[0], n, J.shape[1], n, J.shape[2], n)
    c = parts(d).mean((1, 3, 5))
    face = np.stack(np.gradient(gaussian_filter(c, 0.8)), -1)
    face /= np.linalg.norm(face, axis=-1, keepdims=True) + 1e-4
    direct = []
    for sun, T in zip(SUNS, (D['Ta'], D['Tb'])):
        # O sol que bate de frente, lido um palmo fora da nuvem.
        w = np.exp(-(((d - 0.07) / 0.07) ** 2))
        lit = gaussian_filter(parts(T * w).sum((1, 3, 5)), 0.7) / np.maximum(gaussian_filter(parts(w).sum((1, 3, 5)), 0.7), 1e-3) / 255
        direct.append(np.clip((face @ sun + 0.35) / 1.35, 0, 1) / np.pi * lit)
    L = grade(np.stack([*np.moveaxis(J, -1, 0), *direct, D['around']], -1))
    ok = (J[..., 2] > 0) & (np.abs(c) < 0.3)
    far, at = distance_transform_edt(~ok, return_indices=True)
    out = []
    for a in np.moveaxis(L, -1, 0):
        a = spread(a, ok, 0.6)[tuple(at)]
        out.append(a + (gaussian_filter(a, 1.5) - a) * smooth(0, 3, far))
    return np.stack(out, -1).astype(np.float32)


def whole(k):
    d = metres(k)
    L = glow(k, d)
    # No caminho da nave nada passa de 4,9 m à frente do meio do vão: ali ficam os colecionáveis. O corte vem depois da luz:
    # o que ele põe à mostra é o fundo da nuvem, que é escuro, e fica com a luz da superfície que havia ali perto.
    x, z = [LO[a] + np.arange(d.shape[a]) * CELL for a in (0, 2)]
    d = np.maximum(d, (z - 4.9 - 6 * smooth(3, 5.5, np.abs(x))[:, None])[:, None].astype(np.float32))
    return dict(d=d.astype(np.float16), L=L)


def mosaic(slices, cols):
    """Fatias lado a lado numa imagem, com o alto da torre em cima."""
    slices = [(np.clip(a[:, ::-1].T, 0, 1) * 255 + 0.5).astype(np.uint8) for a in slices]
    return Image.fromarray(np.vstack([np.hstack(slices[i : i + cols]) for i in range(0, len(slices), cols)]))


def volume(D, h):
    """A folha de uma torre: fatias de trás para a frente, primeiro as da distância, depois as da claridade e as da espelhada."""
    # A folga no fim: pontos ralos arredondam a borda do vão para dentro dele.
    at = np.stack(np.meshgrid(*[np.arange(a + h / 2, b, h) for a, b in zip(START - LO, END - LO)], indexing='ij'))
    d = map_coordinates(gaussian_filter(D['d'].astype(np.float32), 0.42 * h / CELL), at / CELL, order=1, mode='nearest') + 0.05 * h
    light = [map_coordinates(D['L'][..., c], at / (CELL * COARSE) - 1 / 3, order=1, mode='nearest') for c in (0, 1)]
    return mosaic([v[..., z] for v in (1 - (1 - ZERO) * np.exp(-d / SPAN), *light) for z in range(d.shape[2])], COLS)


def core(d):
    """O miolo: superfície fechada dentro da nuvem, com o pé comprido para alcançar o mar onde ele afunda."""
    n, (edge, lane, side) = 2, CORE
    x, y = np.ogrid[: len(d[::n]), : len(d[0, ::n])]
    x, y = np.abs(LO[0] + x * n * CELL), np.abs(LO[1] + y * n * CELL)
    deep = lane + (edge - lane) * (1 - smooth(2.6, 3.8, x)) * (1 - smooth(0.4, 1.2, np.abs(y - 2.66))) + (side - lane) * smooth(2.5, 5, x)
    f = gaussian_filter(d[::n, ::n, ::n].astype(np.float32), 1) + deep[..., None].astype(np.float32)
    p, q, _, _ = marching_cubes(np.pad(f, 1, constant_values=1), 0)
    p = (p - 1) * n * CELL + LO
    l = connected_components(links(len(p), q), directed=False)[1]
    # Onde a torre é fina o miolo se parte: ficam todos os pedaços, menos as migalhas.
    p, q = compact(p, q[np.bincount(l)[l[q[:, 0]]] > 200])
    return p - [0, 1, 0] * (2.5 * smooth(11.5, 12.9, -p[:, 1:2])), q[:, ::-1]


@pjit
def billow(size, cells, seed):
    """Ladrilho de bolotas que se repete sem emenda: 1 no meio de cada uma, 0 no fundo das frestas."""
    np.random.seed(seed)
    spots, out = np.random.random((cells, cells, cells, 4)), np.empty((size, size, size), np.float32)
    for i in nb.prange(size):
        for j in range(size):
            for k in range(size):
                x, y, z, best = i / size * cells, j / size * cells, k / size * cells, 9.0
                for a in range(int(x) - 1, int(x) + 2):
                    for b in range(int(y) - 1, int(y) + 2):
                        for c in range(int(z) - 1, int(z) + 2):
                            s = spots[a % cells, b % cells, c % cells]
                            best = min(best, ((a + s[0] - x) ** 2 + (b + s[1] - y) ** 2 + (c + s[2] - z) ** 2) * (0.7 + 0.7 * s[3]))
                out[i, j, k] = max(0.0, 1 - best)
    return out


def bumps(size=64):
    """A miudeza que o volume não alcança: bolotas de três tamanhos."""
    h = gaussian_filter(sum(w * billow(size, n, s) for w, n, s in ((0.52, 4, 1), (0.3, 8, 2), (0.18, 15, 3))), 0.6, mode='wrap')
    lo, hi = np.percentile(h, [0.5, 99.5])
    return mosaic([(h[:, ::-1, z] - lo) / (hi - lo) for z in range(size)], 8)


def export():
    OUT.mkdir(parents=True, exist_ok=True)
    bumps().save(OUT / 'torre-miudo.webp', quality=90, method=6)
    cores = []
    for k in range(len(TOWERS)):
        D = cached(f'volume-{k}', lambda: whole(k))
        for tier, (h, quality) in GRAIN.items():
            volume(D, h).save(OUT / f'torre-{k}-{tier}.webp', quality=quality, method=6)
        cores.append(core(D['d']))
        log('torre', k)
    for tier, sizes in TRIS.items():
        meshes = []
        for k, far in np.ndindex(len(cores), 2):
            p, q = thin(*cores[k], sizes[far])
            meshes.append((f'portal{k}' + '-longe' * far, p, normals(p, q), np.zeros((len(p), 2)), np.zeros((len(p), 4), np.uint8), q))
        raw = WORK / f'portais-{tier}.glb'
        glb(raw, meshes)
        subprocess.run(['npx', '--yes', '@gltf-transform/cli@4.5.1', 'meshopt', str(raw), str(OUT / raw.name), '--level', 'high'], check=True, stdout=subprocess.DEVNULL)
    for f in sorted([*OUT.glob('port*'), *OUT.glob('torre-*')]):
        log(f.name, f.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    export()
