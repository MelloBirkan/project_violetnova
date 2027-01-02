"""Faz as torres de nuvem de Júpiter e assa a luz delas em public/mundos/jupiter.

    python scripts/jupiter-portal.py <pasta de trabalho>

Leva uma hora. As ferramentas, e o que é preciso instalar, estão em formacoes.py. Não usa nenhum arquivo de fora:
a forma e a luz são calculadas aqui.

Cada torre nasce como um volume de gotinhas: golfadas de ar quente o incham, como numa nuvem de verdade, e dão bolotas
de 3 a 5 m feitas de bolotas de 1 m, feitas de outras de 20 cm. A luz do sol e a do céu andam por dentro dele em milhões
de caminhos, com dezenas de desvios cada um. O jogo recebe só a casca, com essa luz pintada do jeito que a câmera, que
vem sempre de frente, a veria.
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


@jit
def near(f, x, y, z, curl, seed):
    """Distância até a beirada, em passos de 5 mm, com a miudeza que a grade não alcança e só a folha mostra."""
    d = tri(f, (x - LO[0]) / CELL, (y - LO[1]) / CELL, (z - LO[2]) / CELL)
    return d - 200 * curl * floret(x, y, z, seed, 0.12) if abs(d) < 20 else d


@jit
def clear(f, x, y, z, sun, T, curl, seed):
    """Sol que chega a um ponto: passo a passo entre as bolotas miúdas, e pela conta da grade dali em diante."""
    tau = 0.0
    for s in range(7):
        t = 0.03 + 0.05 * s
        tau += dense(near(f, x + sun[0] * t, y + sun[1] * t, z + sun[2] * t, curl, seed))
    t = 0.38
    far = tri(T, (x + sun[0] * t - LO[0]) / CELL, (y + sun[1] * t - LO[1]) / CELL, (z + sun[2] * t - LO[2]) / CELL) / 255
    return np.exp(-HARD * 0.05 * tau) * far


@pjit
def look(P, N, down, reach, f, Ta, Tb, J, around, seed):
    """
    O que a câmera vê em cada ponto da casca, até `reach` metros atrás dele; com `down`, o que há logo embaixo. Luz que andou por dentro: do sol, do sol
    da torre espelhada e do céu. Luz que bate de frente: do sol e do sol da espelhada. Quanto de nuvem há em volta, e quanto havia ali para ver.
    """
    out = np.zeros((len(P), 7), np.float32)
    H = CELL * COARSE
    for q in nb.prange(len(P)):
        x, y, z = P[q]
        curl = curly(x, y, z, seed)
        # De frente ela vê de longe; os lados do vão, só de perto e de través.
        far = 9 + 14 * ramp(0.15, 0.7, N[q, 2])
        dx, dy, dz = x, y - 1.5, -far
        l = np.sqrt(dx * dx + dy * dy + dz * dz)
        dx, dy, dz = dx / l, dy / l, dz / l
        # Onde a casca ou o miolo passam por baixo da nuvem, sobe reto até sair dela: a cor é a do que há por cima.
        under = tri(f, (x - LO[0]) / CELL, (y - LO[1]) / CELL, (z - LO[2]) / CELL) < 0
        if under or down:
            dx, dy, dz = -N[q]
        back, step = (0.1, 0.1) if under else (0.45, -0.1)
        while 0.05 < back < 1.6 and tri(f, (x - dx * back - LO[0]) / CELL, (y - dy * back - LO[1]) / CELL, (z - dz * back - LO[2]) / CELL) < 0:
            back += step
        tr, t, hit = 1.0, -back, 1e9
        while t < reach and tr > 0.01:
            X, Y, Z = x + dx * t, y + dy * t, z + dz * t
            d = near(f, X, Y, Z, curl, seed)
            if d > 30:
                t += 0.005 * d * 0.7
                continue
            a = 1 - np.exp(-16.0 * 0.03 * dense(d))
            if a > 0.002:
                X, Y, Z = (X - LO[0]) / H - 1 / 3, (Y - LO[1]) / H - 1 / 3, (Z - LO[2]) / H - 1 / 3
                for c in range(3):
                    out[q, c] += tr * a * tri(J[:, :, :, c], X, Y, Z)
                if tr > 0.5 and tr * (1 - a) <= 0.5 or hit > 1e8:
                    hit = t
                tr *= 1 - a
            t += 0.03
        if tr > 0.97:
            continue
        for c in range(3):
            out[q, c] /= 1 - tr
        x, y, z, e = x + dx * hit, y + dy * hit, z + dz * hit, 0.045
        a = near(f, x + e, y, z, curl, seed) - near(f, x - e, y, z, curl, seed)
        b = near(f, x, y + e, z, curl, seed) - near(f, x, y - e, z, curl, seed)
        c = near(f, x, y, z + e, curl, seed) - near(f, x, y, z - e, curl, seed)
        l = np.sqrt(a * a + b * b + c * c) + 1e-3
        a, b, c = a / l, b / l, c / l
        for s in range(2):
            # A nuvem espalha: a luz ainda dobra um pouco a curva da bolota.
            face = (a * SUNS[s, 0] + b * SUNS[s, 1] + c * SUNS[s, 2] + 0.2) / 1.2
            if face > 0:
                out[q, 3 + s] = face / np.pi * clear(f, x + a * 0.05, y + b * 0.05, z + c * 0.05, SUNS[s], Tb if s else Ta, curl, seed)
        out[q, 5] = tri(around, (x - LO[0]) / H - 1 / 3, (y - LO[1]) / H - 1 / 3, (z - LO[2]) / H - 1 / 3)
        out[q, 6] = 1 - tr
    return out


@pjit
def relief(P, N, f, seed):
    """Metros da casca até a nuvem de verdade, furando reto."""
    out = np.empty(len(P), np.float32)
    for q in nb.prange(len(P)):
        x, y, z = P[q]
        curl, t = curly(x, y, z, seed), DEPTHS[0]
        while t < DEPTHS[1]:
            d = near(f, x - N[q, 0] * t, y - N[q, 1] * t, z - N[q, 2] * t, curl, seed)
            if d < 3:
                break
            t += max(0.008, 0.0035 * d)
        out[q] = t
    return out


# ---------------------------------------------------------------- casca e folha


def shown(p, q):
    """O que a câmera vê e mais uma volta de triângulos: a beirada se desfaz antes de mostrar onde a casca acaba."""
    v = np.zeros(len(p), bool)
    v[q[seen(p, q, NEAR_CAMS, 0, (), RIM)]] = True
    return v[q].any(1)


def bends(p, q, n):
    """Quanto a casca se curva na direção do olhar, em 1/m: com isso o jogo sabe a que distância da beirada está um ponto."""
    a = links(len(p), q).tocoo()
    d = p[a.col] - p[a.row]
    l = np.maximum((d * d).sum(1), 1e-4)
    w = (d * unit([0, 0, 1] - n * n[:, 2:])[a.row]).sum(1) ** 2 / l + 0.05
    k = np.bincount(a.row, w * ((n[a.col] - n[a.row]) * d).sum(1) / l, len(p)) / np.bincount(a.row, w, len(p))
    return np.maximum(blur(links(len(p), q), k, 3), 0)


def hull(f, out):
    """
    Superfície fechada a `out` metros da nuvem, sem as bolotas miúdas, sem os dedos finos e sem as frestas estreitas: numa
    malha leve eles viram retalhos. Continuam pintados nela.
    """
    h, slim, slit = 2 * CELL, 0.3, 0.25
    full = distance_transform_edt(f[::2, ::2, ::2] > -200 * slim) * h < slim + slit
    d = np.where(full, -distance_transform_edt(full), distance_transform_edt(~full)) * h + slit - out
    g = gaussian_filter(np.clip(0.5 - d / 0.3, 0, 1).astype(np.float32), 1.1)
    p, q, _, _ = marching_cubes(np.pad(g, 1), 0.36)
    p, q = (p - 1) * 2 * CELL + LO, q.astype(np.int64)
    # Farrapos soltos no ar não viram casca.
    l = connected_components(links(len(p), q), directed=False)[1]
    p, q = compact(p, q[l[q[:, 0]] == np.bincount(l).argmax()])
    return p, q[:, ::-1] if (normals(p, q)[:, 2] * (p[:, 2] > 3)).sum() < 0 else q


def crust(k, tris):
    """
    Casca leve um palmo acima das bolotas miúdas, sem o que ninguém vê, e por dentro dela um miolo liso: é ele que aparece
    onde a beirada de uma bolota se desfaz. A normal e a curva de cada vértice são as da nuvem inteira; no miolo, curva -1.
    """
    f = cached(f'forma-{k}', lambda: shape(k))['f']
    p, q = hull(f, 0.07)
    # No caminho da nave a casca fica rente ao que bate: a beirada do vão e, logo acima e abaixo dele, a frente da parede.
    x, y, z = np.abs(p).T
    lane = (x < 3.2) & (y < 2.9) & (z < 2.1)
    p[lane, 1] = np.sign(p[lane, 1]) * np.clip(y[lane] + 0.11, 2.56, 2.9)
    lane = (x < 2.6) & (y < 4)
    p[lane, 2] = np.minimum(p[lane, 2], 2.6)
    p, q = thin(p, q, int(tris * 1.35))
    p, q = thin(p, q, int(tris / shown(p, q).mean()))
    n = normals(p, q)
    # A beirada do vão, no caminho da nave, não se desfaz: é por ela que se mira.
    p, q = compact(np.c_[p, n, bends(p, q, n) * np.maximum(smooth(0.6, 1.6, windows(p, TOWERS[k]['win'])), smooth(3.2, 4.6, np.abs(p[:, 0])))], q[shown(p, q)])
    c, r = thin(*hull(f, -0.38), tris // 9)
    c, r = compact(np.c_[c, normals(c, r), np.full(len(c), -1)], r[seen(c, r, NEAR_CAMS, 0, ())])
    p, q = np.r_[p, c], np.r_[q, r + len(p)]
    return dict(p=p[:, :3], q=q, n=p[:, 3:])


# Triângulos de cada torre, por nível de qualidade: de perto e de longe. Lado da folha.
NEAR, FAR = {2: 21000, 1: 11000, 0: 2800}, {2: 1300, 1: 1000, 0: 750}
# Metros de beirada que o shader desfaz.
RIM = 0.5
# Fundura, em metros, do preto e do branco do relevo, e a maior curva que um vértice guarda: os mesmos números de gates.ts.
DEPTHS, BEND = (-0.05, 0.4), 3.3
SHEETS = {2: (4096, 82), 1: (3072, 70), 0: (1536, 72)}


def build():
    """Malhas com as coordenadas da folha, e a folha com o que `look` conta."""
    parts = []
    for k in range(len(TOWERS)):
        p, q, n = cached(f'casca-{k}', lambda: crust(k, NEAR[2])).values()
        v, t, uv, chart = unwrap(p, q, 3)
        # O que só se vê de través ganha menos texels.
        face = np.bincount(chart, n[v, 2]) / np.bincount(chart)
        size = np.where(n[v, 3] < 0, 0.2, (0.35 + 0.65 * smooth(-0.2, 0.7, face))[chart])
        parts.append((k, n, False, (p, v, t, uv * size[:, None], chart)))
        q = q[n[q[:, 0], 3] >= 0]
        pn, q = compact(np.c_[p, n], q[seen(p, q, FAR_CAMS, 0, (), RIM)])
        pn, q = compact(pn, reduce(pn[:, :3], q, FAR[2], True, hold=posts(pn, 1.3)))
        p, n = pn[:, :3], pn[:, 3:]
        # A de longe é um recorte só, visto de frente.
        parts.append((k, n, True, (p, np.arange(len(p)), q, p[:, :2] * 0.35, np.zeros(len(p), int))))
        log('malha', k, [len(x[3][2]) for x in parts[-2:]], 'recortes', chart.max() + 1)
    W, H = PAGE * PAGES, PAGE
    sheet, deep, done, out = np.zeros((H, W, 6), np.float32), np.full((H, W), -1, np.float32), np.zeros((H, W), bool), {}
    for i, ((k, n, far, (p, *_)), (v, q, uv, paint)) in enumerate(zip(parts, pack([x[3] for x in parts], 4))):
        D = cached(f'luz-{k}', lambda: light(k))
        # O campo anda em passos de 5 mm: sem amaciar, eles aparecem na pintura como curvas de nível.
        f = gaussian_filter(cached(f'forma-{k}', None)['f'].astype(np.float32), 0.7)
        seed, n = TOWERS[k]['seed'] * 100, n[v]
        t, b = raster(uv * [W, H], q, paint, W, H, 0.5, 0.5)
        at = np.flatnonzero(t >= 0)
        t, b = t.ravel()[at], b.reshape(-1, 2)[at]
        P, N = mixed(p[v], q, t, b).astype(float), unit(mixed(n[:, :3], q, t, b)).astype(float)

        def gaze(N, down, reach=1.2):
            return np.concatenate([look(a, c, down, reach, f, D['Ta'], D['Tb'], D['J'], D['around'], seed) for a, c in zip(np.array_split(P, 12), np.array_split(N, 12))])

        L, M = gaze(np.c_[N[:, :2], np.ones(len(N))], False, 7.0) if far else gaze(N, False), gaze(N, True)
        # Onde o olhar passa rente e não acha nuvem, a casca sobra: conta como o mais fundo. Na de longe o relevo só diz isso,
        # e é ele que recorta o contorno.
        miss = smooth(0.1, 0.6, 1 - L[:, 6])
        cut = DEPTHS[0] if far else relief(P, N, f, seed)
        deep.ravel()[at] = cut + (DEPTHS[1] - cut) * miss
        # Ali vale a cor da nuvem que há embaixo. E também onde o olhar esbarra antes numa bolota da frente: de outro lugar
        # ela não estaria no caminho, e a luz dela ficaria pintada na parede de trás como um retalho de papel.
        other = np.abs(tone(grade(L)) - tone(grade(M))).max(1)
        L += (M - L) * (np.maximum(miss, (not far) * smooth(0.07, 0.18, other)) * (M[:, 6] > 0.25))[:, None]
        sheet.reshape(-1, 6)[at] = L[:, :6]
        done.ravel()[at] = L[:, 6] > 0.25
        for name, x in dict(p=p[v], n=n, uv=uv, q=q).items():
            out[f'{i}-{name}'] = x
        log('assou', k, 'longe' if far else 'perto', len(at))
    return dict(out, sheet=sheet.astype(np.float16), deep=deep.astype(np.float16), done=done)


def posts(p, gap):
    """Vértices que nenhuma simplificação tira: a cada `gap` metros, o mais saliente da beirada do vão e da frente da parede, e a sola do pé."""
    x, y, z = np.abs(p[:, :3]).T
    hold = np.zeros(len(p), bool)
    for m, far, high in (((x < 3.3) & (np.abs(y - 2.75) < 0.25) & (z < 1.9), y, p[:, 2] / 1.2),
                         ((x < 2.6) & (np.abs(y - 3.7) < 0.5) & (p[:, 2] > 1), -p[:, 2], y),
                         (p[:, 1] < -12.4, p[:, 1], 0 * y)):
        i = np.flatnonzero(m)
        i = i[np.argsort(far[i], kind='stable')]
        hold[i[np.unique(np.c_[np.round(p[i, 0] / gap), np.sign(p[i, 1]), np.round(high[i])], axis=0, return_index=True)[1]]] = True
    return hold


def torn(p, q):
    """Vértices onde a casca acaba: ali ela se desfaz, em vez de mostrar um corte reto."""
    w = np.unique(p, axis=0, return_inverse=True)[1].ravel()
    e, n = np.unique(np.sort(w[np.r_[q[:, :2], q[:, 1:], q[:, ::2]]], 1), axis=0, return_counts=True)
    return np.isin(w, e[n == 1])


@nb.njit(cache=True)
def depth(p, q, whole, y, z, step, wide, tall):
    """
    O que vê uma câmera no meio do vão, `y` metros acima do centro e `z` antes dele: a distância até a nuvem em cada ponto da tela, infinita onde não
    há, e quanto ela cobre ali, de 0 a 1. Onde cobre pouco ela não conta.
    """
    out, cover = np.full((2 * tall, 2 * wide), np.inf, np.float32), np.zeros((2 * tall, 2 * wide), np.float32)
    for t in range(len(q)):
        d = z - p[q[t], 2]
        if d.min() < 0.3:
            continue
        a, b, c = p[q[t], 0] / d / step + wide, (y - p[q[t], 1]) / d / step + tall, whole[q[t]]
        # De costas ele não aparece.
        area = (a[1] - a[0]) * (b[2] - b[0]) - (a[2] - a[0]) * (b[1] - b[0])
        if area > -1e-9:
            continue
        for i in range(max(0, int(np.ceil(b.min()))), min(2 * tall - 1, int(b.max())) + 1):
            for j in range(max(0, int(np.ceil(a.min()))), min(2 * wide - 1, int(a.max())) + 1):
                v = ((j - a[0]) * (b[2] - b[0]) - (a[2] - a[0]) * (i - b[0])) / area
                w = ((a[1] - a[0]) * (i - b[0]) - (j - a[0]) * (b[1] - b[0])) / area
                if v >= 0 and w >= 0 and v + w <= 1:
                    k = c[0] + v * (c[1] - c[0]) + w * (c[2] - c[0])
                    l = d[0] + v * (d[1] - d[0]) + w * (d[2] - d[0])
                    if k > 0.43 and l < out[i, j]:
                        out[i, j], cover[i, j] = l, k
    return out, cover


def skyline(p, q):
    """Quanto cada vértice cobre, de 0 a 1, para a câmera que se aproxima e passa: no contorno contra o céu e o mar a nuvem se desfaz, sem aresta."""
    whole, v, step, wide, tall = np.ones(len(p)), np.unique(q), 0.004, 280, 170
    # A borda do vão no caminho da nave continua nítida. No alto, o que se desfaz descobre outro contorno atrás: na segunda e na terceira volta é a vez dele.
    for where, soft in (((np.abs(p[:, 0]) > 3.6) | (np.abs(p[:, 1]) > 5), 1.2), (p[:, 1] > 5, 0.8), (p[:, 1] > 5, 0.8)):
        edge = np.full(len(p), 9.0)
        for y in (0, 2.3, 4.6):
            for z in (5, 7, 9, 12, 16, 20):
                D, cover = depth(p, q, whole, float(y), float(z), step, wide, tall)
                # Um furo pequeno não faz contorno: desfeito, só ficaria maior.
                _, part, stats, _ = cv2.connectedComponentsWithStats(np.isinf(D).astype(np.uint8), connectivity=4)
                void = ((stats[part, cv2.CC_STAT_AREA] * (step * z) ** 2 > 3) & np.isinf(D)).astype(np.uint8)
                near = distance_transform_edt((cv2.dilate(void, np.ones((3, 3))) == void) | (cover < 0.8)) * step
                d = z - p[v, 2]
                front = d > 0.3
                i = np.full((2, len(v)), -1)
                i[:, front] = np.round([(y - p[v[front], 1]) / d[front] / step + tall, p[v[front], 0] / d[front] / step + wide])
                on = front & (i >= 0).all(0) & (i[0] < 2 * tall) & (i[1] < 2 * wide)
                # O que está pouco atrás conta junto: dele sai o pedaço de contorno que aparece por trás de outra bolota.
                on[on] = d[on] < cv2.erode(D, np.ones((5, 5)))[tuple(i[:, on])] + 2.5
                edge[v[on]] = np.minimum(edge[v[on]], near[tuple(i[:, on])] * d[on])
        whole = np.where(where, np.minimum(whole, smooth(0, soft, edge)), whole)
    return whole


def clipped(c, box):
    """A parte de um polígono que fica dentro de uma caixa."""
    for axis, (lo, hi) in enumerate(box):
        for s, edge in ((1, -lo), (-1, hi)):
            d = s * c[:, axis] + edge
            e, c2 = np.roll(d, -1), np.roll(c, -1, 0)
            cut = (d >= 0) != (e >= 0)
            t = np.where(cut, d / np.where(cut, d - e, 1), 0)[:, None]
            c = np.stack([c, c + (c2 - c) * t], 1)[np.stack([d >= 0, cut], 1)]
            if not len(c):
                return c
    return c


def press(p, q):
    """Numa malha leve o meio de um triângulo avança mais que a nuvem: aqui os que invadem o vão ou passam da frente da parede recuam."""
    w = np.unique(p, axis=0, return_inverse=True)[1].ravel()
    wide, lane, all = (-2.6, 2.6), (-2, 2), (-9, 9)
    for axis, side, limit, box in ((1, -1, -2.56, (wide, (1, 3), all)), (1, 1, -2.56, (wide, (-3, -1), all)),
                                   (2, 1, 2.7, (lane, (3.25, 3.8), all)), (2, 1, 2.7, (lane, (-3.8, -3.25), all))):
        for _ in range(20):
            c, push = p[q], np.zeros(w.max() + 1)
            for t in np.flatnonzero((c.min(1) < np.array(box)[:, 1]).all(1) & (c.max(1) > np.array(box)[:, 0]).all(1) & ((side * c[:, :, axis]).max(1) > limit)):
                inside = clipped(c[t], box)
                over = (side * inside[:, axis]).max() - limit if len(inside) else 0
                if over > 1e-4:
                    push[w[q[t]]] = np.maximum(push[w[q[t]]], over + 1e-3)
            if not push.any():
                break
            p = p - np.eye(3)[axis] * side * push[w][:, None]
    return p


def rein(p, far):
    """No caminho da nave a torre não passa de 5,4 m do meio, nem à frente nem atrás: ali ficam os colecionáveis. O que se debruça é espremido."""
    z = np.abs(p[:, 2])
    short = np.where(z > 4.3, 4.3 + np.tanh(z - 4.3), z)
    return np.c_[p[:, :2], np.sign(p[:, 2]) * (short + (z - short) * smooth(*((5, 10) if far else (3.2, 4.8)), np.abs(p[:, 0])))]


def swell(p, q, n):
    """A malha leve corta por dentro a curva das bolotas: cada vértice sai o que ela perde ali, e quem faz o contorno é o relevo."""
    # Nas costuras da folha o mesmo ponto é mais de um vértice: saem todos juntos.
    _, i, w = np.unique(p, axis=0, return_index=True, return_inverse=True)
    w = w.ravel()
    a = links(len(i), w[q]).tocoo()
    l = (np.bincount(a.row, ((p[i[a.col]] - p[i[a.row]]) ** 2).sum(1), len(i)) / np.maximum(np.bincount(a.row, minlength=len(i)), 1))[w]
    free = np.maximum(smooth(4, 6.5, np.abs(p[:, 0])), smooth(3.8, 5, np.abs(p[:, 1])))
    return p + n[:, :3] * (np.clip(n[:, 3], 0, BEND) * l / 8).clip(0, 0.25)[:, None] * free[:, None]


# Claridade máxima que a folha guarda e a curva com que ela é guardada: os mesmos números de src/worlds/jupiter/gates.ts.
BRIGHT, CURVE = 3.4, 2.4


def grade(x):
    """Junta as luzes numa claridade só, mais funda nas frestas; a cor sai dela, no jogo."""
    L = (9.0 * x[..., :2] + 1.8 * x[..., 3:5] + 0.08 * x[..., 2:3]) * np.exp(-x[..., 5:6])
    L = 0.65 * L**1.5
    # A nuvem nunca fica preta, e o branco chega devagar.
    L += 0.11 * np.exp(-L / 0.11)
    return L / np.sqrt(1 + (L / 4) ** 2)


def tone(L):
    """A claridade como a folha a guarda, de 0 a 1."""
    return np.clip(L / BRIGHT, 0, 1) ** (1 / CURVE)


def soften(T, ok):
    """Onde o olhar salta de uma bolota para outra, a pintura salta de claro a escuro de um texel para o seguinte. Na nuvem essa passagem é macia."""
    def blur(x, s):
        return gaussian_filter(np.where(ok, x, 0), s) / np.maximum(gaussian_filter(ok.astype(np.float32), s), 1e-3)

    for s in (4, 2.5):
        jump = np.abs(T - blur(T, 2))
        T = T + (blur(T, s) - T) * smooth(0.025, 0.07, blur(jump, 2))
    return np.where(ok, T, 0)


def glow(p, q, uv, E):
    """
    A luz da folha `E` borrada no espaço, e não na folha: lisa de uma bolota para a outra, sem os recortes em que ela vem.
    Devolve uma função que a lê em qualquer ponto.
    """
    r, h, c = np.random.default_rng(0), 0.2, p[q]
    t = np.repeat(np.arange(len(q)), np.ceil(np.linalg.norm(np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]), axis=1) * 60).astype(int))
    b = r.random((len(t), 2))
    b = np.where(b.sum(1, keepdims=True) > 1, 1 - b, b)
    (x, y), at = (mixed(uv, q, t, b) * E.shape[1::-1]).astype(int).T, np.round((mixed(p, q, t, b) - LO) / h).astype(int) + 5
    dim = np.ceil((HI - LO) / h).astype(int) + 11
    at = np.ravel_multi_index(at.T, dim)
    S = [gaussian_filter(np.bincount(at, w, dim.prod()).reshape(dim), 0.7 / h) for w in (np.ones(len(at)), *E[y, x].T)]
    return lambda p: np.stack([map_coordinates(s, ((p - LO) / h + 5).T, order=1) for s in S[1:]], 1) / np.maximum(map_coordinates(S[0], ((p - LO) / h + 5).T, order=1), 1e-6)[:, None]


# Lado, em metros, do ladrilho da miudeza: o inverso da escala em src/worlds/jupiter/gates.ts.
TILE = 2.2


@jit
def pile(size, mask):
    """Alturas de um ladrilho coberto de bolotas de 22 a 2 cm, cada uma nascida no dorso das que já estão lá."""
    np.random.seed(4)
    h, u = np.zeros((size, size)), TILE / size
    for o in range(11):
        r, g = 0.22 * 2.0 ** (-o / 3), h.copy()
        for _ in range(int(0.55 * 2.0 ** (-0.05 * o) * TILE**2 / (np.pi * r * r))):
            a, b = np.random.randint(0, size), np.random.randint(0, size)
            R, wide, turn = r * (0.85 + 0.3 * np.random.random()), 0.8 + 0.4 * np.random.random(), 3.14 * np.random.random()
            z = g[a, b] - R * (0.72 - 0.34 * np.random.random())
            if r < 0.12 and np.random.random() > mask[a, b]:
                continue
            k = int(R * 1.25 / u) + 1
            for i in range(-k, k + 1):
                for j in range(-k, k + 1):
                    x, y = (j * np.cos(turn) + i * np.sin(turn)) * u * wide, (i * np.cos(turn) - j * np.sin(turn)) * u / wide
                    d = R * R - x * x - y * y
                    if d > 0:
                        p, q = (a + i) % size, (b + j) % size
                        h[p, q] = max(h[p, q], z + np.sqrt(d))
    return h


@pjit
def through(h, sun):
    """Quanto do sol chega a cada ponto do ladrilho, atravessando o que está na frente."""
    size, top, out = len(h), h.max(), np.empty_like(h)
    for a in nb.prange(size):
        for b in range(size):
            x, y, z, tau, s = b + 8.0 * size, a + 8.0 * size, h[a, b] + 0.004, 0.0, 0.004
            while z < top:
                x, y, z, s = x + sun[0] * s * size / TILE, y - sun[1] * s * size / TILE, z + sun[2] * s, s * 1.06
                tau += s * min(1.0, max(0.0, h[int(y) % size, int(x) % size] - z) / 0.02)
            out[a, b] = np.exp(-7 * tau)
    return out


def flake(size):
    """A miudeza que a folha não alcança, num ladrilho que se repete sem emenda: desenho de perto e recorte da beirada. Média 0,5."""
    r, one = np.random.default_rng(4), size / TILE

    def soft(s):
        n = gaussian_filter(r.normal(size=(size, size)), s * one, mode='wrap')
        return n / n.std()

    # Ora crespa, ora esfumada.
    mask = np.clip(0.55 + 0.5 * soft(0.14), 0.05, 1)
    h, (y, x) = pile(size, mask), np.mgrid[:size, :size].astype(float)
    for s, amp in ((0.09, 0.011), (0.035, 0.0045), (0.014, 0.0015)):
        h = map_coordinates(h, [y + soft(s) * amp * one, x + soft(s) * amp * one], order=1, mode='grid-wrap')
    k = np.clip(0.9 - mask, 0, 1)
    h = gaussian_filter(h, 1, mode='wrap') * (1 - k) + gaussian_filter(h, 3, mode='wrap') * k
    dy, dx = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * one / 2, (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * one / 2
    face = np.maximum((SUN[2] - dx * SUN[0] - dy * SUN[1]) / np.sqrt(1 + dx**2 + dy**2) * 0.6 + 0.4, 0)
    crowd = sum(w * np.clip((h - gaussian_filter(h, s * one, mode='wrap')) / s, -1.6, 1.6) for w, s in ((0.2, 0.02), (0.3, 0.05), (0.3, 0.12), (0.22, 0.28)))
    L = (0.45 + 0.8 * through(h, SUN) * face) * np.exp(crowd)
    L = 0.6 * gaussian_filter(L, 0.8, mode='wrap') + 0.4 * gaussian_filter(L, 4, mode='wrap')
    # O claro-escuro largo é o da folha: daqui só vale o miúdo.
    L /= gaussian_filter(L, 0.3 * one, mode='wrap')
    return L / L.mean() / 2


@pjit
def tuft(n, seed):
    """Volume de um tufo: uma bola rala, comida por ruído em seis oitavas."""
    g = np.zeros((n, n, n), np.float32)
    for i in nb.prange(n):
        for j in range(n):
            for k in range(n):
                x, y, z = 2 * i / (n - 1) - 1, 2 * j / (n - 1) - 1, 2 * k / (n - 1) - 1
                r, e, q = np.sqrt(x * x + 1.7 * y * y + z * z), 0.0, 1.7
                for o in range(6):
                    # Cada oitava é girada e deslocada: sem isso a grade do ruído aparece.
                    x, y, z = 0.36 * x + 0.48 * y - 0.8 * z, 0.6 * y - 0.8 * x, 0.48 * x + 0.64 * y + 0.6 * z
                    e += 0.6**o * noise(x * q + 9.3, y * q + 7.1, z * q + 8.6, seed + o)
                    q *= 2.03
                g[i, j, k] = min(1.0, max(0.0, 1.5 - 2.1 * r + 1.6 * e)) * ramp(1.0, 0.75, r)
    return g


@pjit
def puff(g, size, sun):
    """Um tufo visto de frente: claridade e quanto cobre."""
    n = len(g)
    out = np.zeros((size, size, 2), np.float32)
    for a in nb.prange(size):
        for b in range(size):
            y, x = (1 - (a + 0.5) / size) * (n - 1), (b + 0.5) / size * (n - 1)
            t, l = 1.0, 0.0
            for c in range(n - 1, -1, -1):
                d = tri(g, x, y, float(c))
                if d < 0.004:
                    continue
                dark = 0.0
                for q in range(1, 9):
                    s = n / 24 * q
                    X, Y, Z = x + sun[0] * s, y + sun[1] * s, c + sun[2] * s
                    if 0 <= X < n - 1 and 0 <= Y < n - 1 and 0 <= Z < n - 1:
                        dark += tri(g, X, Y, Z) / 24
                k = 1 - np.exp(-d * 7.0 / n)
                # Metade da luz atravessa a névoa; a outra só chega onde o sol alcança.
                l += t * k * (0.4 * np.exp(-dark * 1.2) + 0.6 * np.exp(-dark * 6.0))
                t *= 1 - k
            out[a, b, 0], out[a, b, 1] = l / max(1 - t, 1e-4), 1 - t
    return out


def mist():
    """Quatro tufos de névoa num quadro, para o pé das torres e para quando uma delas se desmancha."""
    tiles = []
    for seed in (11, 51, 62, 117):
        o = puff(tuft(128, seed), 256, SUN)
        # A cor se estende além da beirada, para o mipmap não trazer preto.
        i = distance_transform_edt(o[..., 1] < 0.05, return_distances=False, return_indices=True)
        l = gaussian_filter(o[..., 0][i[0], i[1]], 1.5)
        tiles.append(np.dstack([l / l.max()] * 3 + [o[..., 1]]))
    return (np.vstack([np.hstack(tiles[:2]), np.hstack(tiles[2:])]) * 255 + 0.5).astype(np.uint8)


def export(data):
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(mist()).save(OUT / 'portal-nevoa.webp', quality=75, method=6)
    Image.fromarray((np.clip(flake(512), 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT / 'portal-floco.webp', quality=82, method=6)
    # A borda de cada recorte se estende pelo vazio em volta, senão o mipmap traz cor de fora; longe dela, cor lisa.
    T, done = tone(grade(data['sheet'].astype(np.float32))), data['done']
    T = np.dstack([soften(T[..., a], done) for a in (0, 1)])
    d, i = distance_transform_edt(~done, return_indices=True)
    fill = T[i[0], i[1]]
    T = fill + (gaussian_filter(fill, (12, 12, 0)) - fill) * smooth(5, 12, d)[..., None]
    smoothed = [glow(*[data[f'{2 * k}-{x}'] for x in ('p', 'q', 'uv')], T) for k in range(len(TOWERS))]
    deep = data['deep'].astype(np.float32)
    i = distance_transform_edt(deep < -0.5, return_distances=False, return_indices=True)
    deep = (deep[i[0], i[1]] - DEPTHS[0]) / (DEPTHS[1] - DEPTHS[0])
    for tier, (width, quality) in SHEETS.items():
        e = cv2.resize(T, (width, width // 2), interpolation=cv2.INTER_AREA)
        # Em cima, a torre como ela é; embaixo, a espelhada.
        gray = (np.vstack([e[..., 0], e[..., 1]]) * 255 + 0.5).astype(np.uint8)
        Image.fromarray(gray).save(OUT / f'portal-luz-{tier}.webp', quality=quality, method=6)
        e = np.clip(cv2.resize(deep, (width // 2, width // 4), interpolation=cv2.INTER_AREA), 0, 1)
        Image.fromarray((e * 255 + 0.5).astype(np.uint8)).save(OUT / f'portal-relevo-{tier}.webp', quality=62, method=6)
        meshes = []
        for i in range(len(TOWERS) * 2):
            k, far = divmod(i, 2)
            p, n, uv, q = [data[f'{i}-{x}'] for x in ('p', 'n', 'uv', 'q')]
            soft = smoothed[k](p)
            # O pé desce mais um pouco, para alcançar o mar também onde ele afunda.
            p = p - [0, 1, 0] * (2.5 * smooth(11.5, 12.9, -p[:, 1:2]))
            u, q = np.unique(reduce(p, q, (FAR if far else NEAR)[tier], far, far, posts(p, 1.3 if far else 0.65)), return_inverse=True)
            q = q.reshape(-1, 3)
            rest = far | ~torn(p[u], q)
            p = press(rein(swell(p[u], q, n[u]), far), q)
            c = np.zeros((len(u), 4), np.uint8)
            # A luz lisa, a da torre espelhada, a curva (1 na de longe, 0 no miolo), e zero onde a casca acaba, meio onde ela faz contorno de perto.
            c[:, :2] = soft[u] * 255
            c[:, 2] = 1 if far else np.where(n[u, 3] < 0, 0, np.clip(n[u, 3] / BEND * 255, 2, 255))
            core = n[u[q], 3].min(1) < 0
            c[:, 3] = (128 + 127 * (1 if far else np.minimum(skyline(p, q[core]), skyline(p, q[~core])))) * rest
            meshes.append((f'portal{k}' + '-longe' * far, p, n[u, :3], uv[u], c, q))
        raw = WORK / f'portais-{tier}.glb'
        glb(raw, meshes)
        subprocess.run(['npx', '--yes', '@gltf-transform/cli@4.5.1', 'meshopt', str(raw), str(OUT / raw.name), '--level', 'high'], check=True, stdout=subprocess.DEVNULL)
    for f in sorted(OUT.glob('port*')):
        log(f.name, f.stat().st_size // 1024, 'kB')


if __name__ == '__main__':
    export(cached('assado', build))
