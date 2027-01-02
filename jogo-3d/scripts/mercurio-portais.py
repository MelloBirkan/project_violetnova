"""Esculpe os portais de Mercúrio e assa a luz deles em public/mundos/mercurio: matacões grandes e gastos, presos uns nos
outros numa massa só. É a coluna de pedras encaixadas do jogo original virada geologia.

    python scripts/mercurio-portais.py <pasta de trabalho>

Leva uns 15 minutos. As ferramentas, e o que é preciso instalar, estão em formacoes.py.
"""
from formacoes import *

# Claridade do chão e da rocha. O chão é o mais claro dos dois: o portal se recorta contra ele.
DUST, ROCK = 0.085, 0.042

ROCKS = ['boulder_01', 'namaqualand_boulder_03', 'namaqualand_boulder_04']
MAPS = {'rock_face_03': ('disp', 'diff', 'nor'), 'rock_boulder_dry': ('disp', 'diff', 'nor'), 'rock_boulder_cracked': ('disp', 'diff', 'nor')}
ODDS = [0.4, 0.3, 0.3]
# Tanta pedra pesa mais no JPEG do que as paredes da Lua: a folha do aparelho fraco perde um pouco mais.
SHEETS[0] = (1536, 9.5)
# Matacão redondo aguenta menos triângulos do que parede escarpada: o que sobra paga os portais a cada 36 m.
NEAR.update({2: (11500, 1300), 1: (6000, 650), 0: (2900, 300)})
FAR.update({2: (900, 110), 1: (720, 80), 0: (400, 60)})

# tubes: espinha do maciço, em pontos (x, y, z, raio, achatamento em z).
# win: metade da largura à esquerda e à direita, metade da altura e quanto o vão é quadrado.
# sill: metade da largura do alto da soleira e quanto ela abre para baixo.
# kings: blocos grandes postos à mão, em (x, y, raio): são eles que dão a silhueta.
ARCHES = [
    # Ferradura larga com três matacões na crista. Serve em qualquer altura.
    dict(seed=5, top=11.5, win=(6.3, 6.0, 2.66, 2.6), sill=(8.5, 0.35), kings=[(3.4, 9.4, 4.2), (-4.6, 9.9, 2.9), (-0.6, 11.0, 2.2), (-3.0, 6.0, 3.2), (-8.9, 4.4, 3.2), (8.8, 3.2, 3.3), (-10.4, -2.0, 3.4), (10.6, -3.0, 3.6)],
         tubes=[[(-14.5, -14, 0.9, 5.0, 1.15), (-11.4, -5, 0.5, 4.0, 1.15), (-8.9, 2.2, 0.2, 3.3, 1.2), (-5.2, 6.8, 0, 3.7, 1.4), (1, 7.4, 0, 4.1, 1.5), (6.4, 5.8, 0, 3.6, 1.35), (9.6, 0.5, 0.2, 3.4, 1.15), (12, -6, 0.6, 4.2, 1.1), (15, -14, 1, 5.2, 1.1)]]),
    # Torre de pedras à esquerda, ombro baixo à direita.
    dict(seed=16, top=11.9, win=(5.8, 6.9, 2.64, 2.6), sill=(8.5, 0.3), kings=[(-9.4, 13.0, 2.8), (-10.6, 8.6, 3.7), (-4.8, 9.2, 3.3), (1.0, 9.8, 3.0), (5.9, 7.6, 3.2), (-10.6, 1.6, 3.6), (10.2, 1.3, 3.1), (11.6, -4.0, 3.4)],
         tubes=[[(-14, -14, 1.2, 6.0, 1.1), (-12.2, -2, 0.7, 5.0, 1.1), (-10.6, 6, 0.3, 4.4, 1.15), (-9.6, 12, 0.1, 2.4, 1.2)], [(-9, 6.4, 0.2, 4.2, 1.3), (-2, 7.4, 0, 4.0, 1.5), (4.4, 6.6, 0, 3.6, 1.4), (9.2, 1.6, 0.2, 3.0, 1.2), (11.4, -5, 0.5, 3.7, 1.1), (14, -14, 0.9, 5.0, 1.1)]]),
    # Dólmen: um matacão enorme deitado sobre dois montes.
    dict(seed=29, top=11.4, win=(6.7, 6.1, 2.66, 2.5), sill=(8.5, 0.3), kings=[(-1.6, 8.3, 5.0), (6.3, 7.6, 3.6), (-8.6, 5.4, 3.2), (9.8, 2.2, 3.3), (-10.4, 0.2, 3.1), (11.8, -3.6, 3.6)],
         tubes=[[(-13.6, -14, 0.8, 5.0, 1.15), (-11, -5, 0.4, 3.8, 1.1), (-9.4, 2, 0.1, 3.2, 1.2), (-5.6, 6.4, 0, 3.8, 1.5), (1, 7.6, 0, 4.2, 1.5), (7, 6.4, 0.1, 3.7, 1.35), (10.2, 0.6, 0.3, 3.7, 1.15), (12.6, -6, 0.7, 4.8, 1.1), (15, -14, 1.1, 6.0, 1.1)]]),
    # Arco mais leve, para vãos do meio para cima.
    dict(seed=41, top=7.5, win=(7.0, 6.6, 2.66, 2.5), sill=(7.2, 0.5), kings=[(2.8, 6.2, 3.0), (-3.6, 6.1, 2.6), (-9.5, 1.8, 2.7), (8.8, 2.0, 2.7), (11.0, -3.4, 3.2)],
         tubes=[[(-15, -14, 0.8, 4.8, 1.15), (-12.4, -5, 0.3, 3.6, 1.1), (-10, 1.0, 0.1, 2.7, 1.15), (-5.4, 4.8, 0, 2.5, 1.2), (0.4, 5.4, 0, 2.6, 1.2), (5.8, 4.4, 0, 2.6, 1.2), (9.8, 0.2, 0.1, 2.9, 1.1), (12.2, -6, 0.4, 3.9, 1.1), (14.6, -14, 0.9, 5.0, 1.1)]]),
    # Colar de pedras equilibradas, só para os vãos altos.
    dict(seed=53, top=6.1, win=(7.5, 7.3, 2.66, 2.35), sill=(6.2, 0.5), kings=[(-2.0, 5.3, 2.2), (2.3, 5.2, 2.0), (-9.7, 0.9, 2.4), (9.7, 0.8, 2.5), (-11.4, -4.6, 2.9)],
         tubes=[[(-14, -14, 0.6, 4.4, 1.1), (-12, -6, 0.2, 3.1, 1.05), (-10, -0.2, 0.1, 2.3, 1.1), (-6.2, 3.7, 0, 2.0, 1.15), (-0.5, 4.7, 0, 2.0, 1.15), (5.2, 4.0, 0, 2.1, 1.15), (9.6, 0.4, 0.1, 2.4, 1.1), (12, -5.5, 0.3, 3.3, 1.05), (14.4, -14, 0.7, 4.6, 1.1)]]),
]


@pjit
def core(xs, ys, zs, cones, sill, top, seed):
    """Distância até o maciço liso, a alma por trás dos blocos: a espinha e o miolo no caminho da nave."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        x0 = xs[i]
        side = ramp(2.4, 5.5, abs(x0))
        for j in range(len(ys)):
            y0 = ys[j]
            far = max(side, ramp(6.5, 10, abs(y0)) * 0.5)
            for k in range(len(zs)):
                z0 = zs[k]
                x = x0 + far * 1.3 * noise(x0 / 4.5, y0 / 4.5, z0 / 4.5, seed)
                y = y0 + far * 1.2 * noise(x0 / 4.5, y0 / 4.5, z0 / 4.5, seed + 1)
                z = z0 + far * 0.8 * noise(x0 / 4, y0 / 4, z0 / 4, seed + 2)
                f = 1e3
                for q in range(len(cones)):
                    f = smin(f, cone(x, y, z, cones[q]), 1.3)
                # No caminho da nave a rocha, já com as pedras, tem a profundidade que bate.
                f = smin(f, box(x0, y0 - (2.7 + top) / 2, z, min(3.6, 1.5 + top * 0.5), (top - 2.7) / 2, 1.62, 0.8), 1.0)
                o[i, j, k] = smin(f, box(x0, y0 + 8.7, z - 0.2 * max(0.0, -4.5 - y0), sill[0] + sill[1] * max(0.0, -2.8 - y0), 5.9, 1.62, 0.8), 1.0)
    return o


@jit
def vault(x, y, z, win, seed):
    """Metros até a beirada do vão: nos lados ela é irregular; no caminho da nave é a que bate."""
    side = ramp(2.5, 5.5, abs(x))
    a = x + side * (1.0 * noise(x / 3.2, y / 3.2, z / 3.2, seed + 7) + 0.3 * noise(x / 1.3, y / 1.3, z / 1.3, seed + 8))
    b = y + side * (0.7 * noise(x / 3.2, y / 3.2, z / 3.2, seed + 9) + 0.25 * noise(x / 1.3, y / 1.3, z / 1.3, seed + 10))
    return window(a, b - 0.03, win)


@pjit
def opened(xs, ys, zs, base, win, seed):
    o = np.empty_like(base)
    for i in nb.prange(len(xs)):
        for j in range(len(ys)):
            for k in range(len(zs)):
                o[i, j, k] = smax(base[i, j, k], -vault(xs[i], ys[j], zs[k], win, seed), 0.3)
    return o


def boulders(v, r, axes, solid, G):
    """
    Cobre o maciço com rochas escaneadas encostadas: primeiro os blocos grandes, depois pedras cada vez menores, só onde
    o maciço ainda aparece. Cada linha: rocha de G, centro, raio e o giro que leva o mundo às medidas dela.
    """
    h = axes[0][1] - axes[0][0]
    p, q = marching_cubes(solid, 0)[:2]
    p = p * h + [a[0] for a in axes]
    c, n, area = faces(p, q.astype(np.int32))
    keep = (n[:, 2] > -0.35) & (c.mean(1)[:, 1] > -13) & (c.mean(1)[:, 2] > -2.4)
    c, n, area = c[keep], n[keep], area[keep]
    clouds = [marching_cubes(g, 0, step_size=4)[0] / (GRID - 1) * 2 * LIMIT - LIMIT for g in G]
    out = np.zeros((0, 14))

    def put(p, n, R, proud):
        nonlocal out
        a, M = r.choice(len(ODDS), p=ODDS), turn(r) * r.uniform(1, 1.25, (3, 1))
        # Linhas de M: do mundo para a rocha. A nuvem volta pelo caminho inverso.
        P = clouds[a] @ np.linalg.inv(M).T * R
        # A rocha encosta a face de fora `proud` metros além do maciço.
        aim = P[np.linalg.norm(P - (P @ n)[:, None] * n, axis=1) < R * 0.45] @ n
        o = p + n * (proud - (aim.max() if len(aim) else (P @ n).max()))
        out = np.vstack([out, [a, *o, R, *M.ravel()]])

    for x, y, R in v['kings']:
        near = np.hypot(c.mean(1)[:, 0] - x, c.mean(1)[:, 1] - y) + 0.4 * np.abs(c.mean(1)[:, 2] - 1.6)
        t = near.argmin()
        # No caminho da nave nem eles passam muito da frente que bate.
        mid = abs(x) < 3.2 + 0.5 * R and abs(y) < 5.2 + R
        put(c[t].mean(0), unit(n[t] + [0, 0, 1.2]), R, 0.6 if mid else 0.5 * R)
    for R0, R1, tries, room in ((3.3, 4.8, 700, 0.3), (2.1, 3.3, 2500, 0.25), (1.3, 2.1, 4000, 0.26), (0.8, 1.3, 2000, 0.4)):
        t = r.choice(len(area), tries, p=area / area.sum())
        w = r.dirichlet((1, 1, 1), tries)
        for i, b in zip(t, w):
            x, R = b @ c[i], r.uniform(R0, R1)
            # No caminho da nave só pedra média: a beirada sai no lugar certo e se lê como uma linha, não como um monte de cascalho.
            mid = abs(x[0]) < 3.2 and abs(x[1]) < 5.2
            if mid and not 1.3 < R < 2.8 or closest(G, out, x + 0.1 * n[i]) < room * R:
                continue
            # A maior parte da pedra fica para fora: é ela que se vê, não o maciço.
            put(x, n[i], R, r.uniform(0.3, 0.5) if mid else R * r.uniform(0.16, 0.4))
    return out


@jit
def closest(G, inst, p):
    """Distância de um ponto até a pedra mais próxima; 9 longe de todas."""
    d = 9.0
    for q in range(len(inst)):
        d = min(d, stone(G, inst[q], p[0], p[1], p[2]))
    return d


@pjit
def nearest(xs, ys, zs, G, inst):
    """As duas pedras mais próximas de cada ponto da grade: a distância até cada uma e quem é a primeira."""
    shape = (len(xs), len(ys), len(zs))
    h = xs[1] - xs[0]
    a, b, who = np.full(shape, 9.0, np.float32), np.full(shape, 9.0, np.float32), np.full(shape, -1, np.int16)
    for i in nb.prange(len(xs)):
        for q in range(len(inst)):
            I = inst[q]
            R = I[4]
            reach = R * 1.15
            if abs(xs[i] - I[1]) > reach:
                continue
            for j in range(max(0, int((I[2] - reach - ys[0]) / h)), min(len(ys), int((I[2] + reach - ys[0]) / h) + 2)):
                for k in range(max(0, int((I[3] - reach - zs[0]) / h)), min(len(zs), int((I[3] + reach - zs[0]) / h) + 2)):
                    d = stone(G, I, xs[i], ys[j], zs[k])
                    if d < a[i, j, k]:
                        b[i, j, k], a[i, j, k], who[i, j, k] = a[i, j, k], d, q
                    elif d < b[i, j, k]:
                        b[i, j, k] = d
    return a, b, who


@jit
def stone(G, I, x, y, z):
    """Distância até uma pedra; 9 longe dela."""
    R = I[4]
    a, b, c = (x - I[1]) / R, (y - I[2]) / R, (z - I[3]) / R
    u, v, w = I[5] * a + I[6] * b + I[7] * c, I[8] * a + I[9] * b + I[10] * c, I[11] * a + I[12] * b + I[13] * c
    return sample(G[int(I[0])], u, v, w) * R * 0.9 if max(abs(u), max(abs(v), abs(w))) < 1.1 else 9.0


@pjit
def fitted(xs, ys, zs, base, a, b, win, seed):
    """Junta tudo: as pedras, o vinco onde duas se encostam, a massa que as prende e o vão."""
    o = np.empty_like(base)
    for i in nb.prange(len(xs)):
        x = xs[i]
        side = ramp(2.5, 5.5, abs(x))
        for j in range(len(ys)):
            y = ys[j]
            for k in range(len(zs)):
                z = zs[k]
                w = vault(x, y, z, win, seed)
                # Perto do encontro as duas recuam: um vinco fino e escuro, que a malha acompanha sem serrilhar.
                f = a[i, j, k] + 0.17 * (1 - ramp(0, 0.55, b[i, j, k] - a[i, j, k]))
                # A massa que prende os matacões vem logo atrás: entre eles nunca se vê um buraco.
                deep = base[i, j, k] + 0.02 + 0.16 * side * (1 + 0.8 * noise(x / 1.1, y / 1.1, z / 1.1, seed + 31))
                f = smin(f, max(deep, 0.2 + 0.3 * side - w), 0.3)
                o[i, j, k] = smax(f, -w, 0.22)
    return o


def layout(k):
    """As pedras do portal `k`, guardadas: a cor de cada uma também precisa delas."""
    v = ARCHES[k]

    def make():
        G, r = rounded(), np.random.default_rng(v['seed'])
        axes = [np.arange(a, b, 0.25) for a, b in ((-22, 22), (-14, 19), (-3.6, 8))]
        base = core(*axes, *spine(v), v['top'], v['seed'])
        return dict(inst=boulders(v, r, axes, opened(*axes, base, np.array(v['win'], float), v['seed']), G))

    return cached(f'pedras-{k}', make)['inst']


def spine(v):
    return np.array([[*a[:3], a[3] * 0.88, *b[:3], b[3] * 0.88, (a[4] + b[4]) / 2] for t in v['tubes'] for a, b in zip(t, t[1:])], float), np.array(v['sill'], float)


_round = []


def rounded():
    """As rochas escaneadas com as quinas gastas: bilhões de anos de pancada miúda arredondam o matacão."""
    if not _round:
        t = np.linspace(-LIMIT, LIMIT, GRID)
        for g in grids(ROCKS):
            # Um pouco do ovo que cabe na rocha entra nela: sobram as faces largas, somem as quinas.
            half = [np.abs(t[(g < 0).any(tuple({0, 1, 2} - {k}))]).max() for k in range(3)]
            q = np.sqrt(sum((c / (0.93 * r)) ** 2 for c, r in zip(np.meshgrid(t, t, t, indexing='ij'), half)))
            _round.append((0.72 * gaussian_filter(g, 4) + 0.28 * (q - 1) * min(half)).astype(np.float32))
        _round[:] = [np.stack(_round)]
    return _round[0]


def shape(k, h=0.1):
    """Malha do portal antes do relevo fino."""
    v = ARCHES[k]
    axes = [np.arange(a, b, h) for a, b in ((-23, 23), (-13, 20), (-3.6, 9.2))]
    coarse = [np.arange(a, b + 0.3, 0.3) for a, b in ((-23, 23), (-13, 20), (-3.6, 9.2))]
    base = core(*coarse, *spine(v), v['top'], v['seed'])
    at = np.meshgrid(*[(a - c[0]) / 0.3 for a, c in zip(axes, coarse)], indexing='ij')
    base = map_coordinates(base, at, order=1, output=np.float32)
    a, b, _ = nearest(*axes, rounded(), layout(k))
    return skin(fitted(*axes, base, a, b, np.array(v['win'], float), v['seed']), axes)


def trim(p):
    """No caminho da nave a frente das pedras não passa da que bate, nem invade o lugar dos colecionáveis."""
    far = 2.5 + 2.6 * smooth(4, 6, np.abs(p[:, 1]))
    over = np.maximum(p[:, 2] - far, 0) * (1 - smooth(2.7, 3.7, np.abs(p[:, 0])))
    return np.c_[p[:, :2], p[:, 2] - 0.7 * over]


def arch(k):
    """Malha densa de um portal, com uns 6 cm entre vértices."""
    p, q = shape(k, 0.125)
    a, s = links(len(p), q), k * 100
    M = mass(normals(p, q), a, 6)
    away = np.maximum(smooth(2.6, 5, np.abs(p[:, 0])), smooth(4.2, 6, np.abs(p[:, 1])))
    dust = smooth(0.75, 0.93, M[:, 1])
    rough = 0.45 + 0.7 * smooth(-0.35, 0.45, fbm(p, 2.6, s + 1, 3))
    d = 0.11 * away * fbm(p, 1.3, s + 2, 3) + (0.05 + 0.05 * away) * rough * wrap(p, M, height('rock_boulder_dry'), 5.1, 1.1, 0.57) + 0.035 * rough * wrap(p, M, height('rock_boulder_cracked', 0.2), 3.7, 0.4, 0.13)
    p = (p + M * (d * (1 - 0.6 * dust))[:, None]).astype(np.float32)
    M = mass(normals(p, q), a, 3)
    d = 0.026 * rough * wrap(p, M, height('rock_boulder_dry'), 1.9, 2.3, 0.31) + 0.012 * wrap(p, M, height('rock_face_03', 0.1), 1.7, -0.7, 0.77)
    return trim(p + M * (d * (1 - 0.7 * dust))[:, None]).astype(np.float32), q


def lay(p, q):
    """Pedra caída descansa deitada: a que ficou em pé, mais alta que larga, abaixa."""
    a = links(len(p), q)
    n, of = connected_components(a, directed=False)
    out = p.copy()
    for i in range(n):
        m = of == i
        wide = np.ptp(p[m][:, [0, 2]], axis=0).min()
        out[m, 1] *= min(1, 0.45 * wide / max(p[m, 1].max(), 1e-3))
    return out, a


def stones(k):
    p, q = heap(1400 + k, [*ROCKS, 'moon_rock_06'], [0.4, 0.25, 0.25, 0.1])
    p, a = lay(p, q)
    p = blur(a, p, 3).astype(np.float32)
    M = mass(normals(p, q), a, 4)
    d = 0.022 * wrap(p, M, height('rock_boulder_dry'), 1.9, 2.3, 0.31) + 0.03 * wrap(p, M, height('rock_boulder_cracked'), 4, 0.4, 0.13)
    return (p + M * d[:, None]).astype(np.float32), q


@pjit
def owners(P, G, inst):
    """A pedra a que cada ponto pertence."""
    o = np.zeros(len(P), np.int32)
    for i in nb.prange(len(P)):
        best = 1e3
        for q in range(len(inst)):
            I = inst[q]
            if abs(P[i, 0] - I[1]) < I[4] * 1.2 and abs(P[i, 1] - I[2]) < I[4] * 1.2 and abs(P[i, 2] - I[3]) < I[4] * 1.2:
                d = stone(G, I, P[i, 0], P[i, 1], P[i, 2])
                if d < best:
                    best, o[i] = d, q + 1
    return o


def luck(P, k, seed):
    """Um número de cada pedra, de -1 a 1. As soltas do pé trocam de tom aos poucos."""
    if k >= len(ARCHES):
        return np.clip(1.6 * fbm(P, 1.3, k * 100 + seed, 1), -1, 1)
    inst = layout(k)
    return np.random.default_rng(seed + k).uniform(-1, 1, len(inst) + 1)[owners(P.astype(float), rounded(), inst)]


def albedo(P, M, N, hollow, k):
    """Claridade da rocha em cada ponto e quanto de pó está pousado ali."""
    s, mid = k * 100, fbm(P, 1.5, k * 100 + 40, 3)
    a = 0.15 * luck(P, k, 1) + 0.12 * fbm(P, 7, s + 30, 3) + 0.12 * mid
    a += 0.20 * wrap(P, M, tone('rock_boulder_dry'), 2.4, 2.3, 0.31) + 0.13 * wrap(P, M, tone('rock_boulder_cracked'), 3.7, 0.4, 0.13)
    # Manchas claras de pedra lascada há pouco.
    a += 0.5 * smooth(0.42, 0.62, fbm(P, 0.8, s + 50, 4)) * smooth(-0.1, 0.4, fbm(P, 3.1, s + 55, 2))
    a = ROCK * np.exp(a) * (1 - 0.55 * smooth(0, 1, hollow))
    if k < len(ARCHES):
        # A beirada do vão, mais batida, é um pouco mais clara.
        a *= 1 + 0.45 * (1 - smooth(0.1, 0.9, rim(P.astype(float), np.array(ARCHES[k]['win'], float)) + 0.4 * mid))
    d = smooth(0.56, 0.86, 0.5 * N[:, 1] + 0.5 * M[:, 1] + 0.18 * fbm(P, 0.9, s + 60, 3) + 0.08 * smooth(0, 1, hollow))
    return a * (1 - d) + DUST * (1 + 0.06 * mid) * d, d


def tint(P, d, k):
    """Pardo, cada pedra de um jeito: umas puxam para a ferrugem, outras para o cinza. O pó é o do chão."""
    w, mine = fbm(P, 3, k * 100 + 70, 3), luck(P, k, 2)
    warm = np.clip(0.55 + 0.3 * mine + 0.5 * w, 0, 1)[:, None]
    c = np.array([1.19, 1.0, 0.86]) * (1 - warm) + np.array([1.33, 0.98, 0.75]) * warm
    return c * (1 - d[:, None]) + np.array([1.2, 0.98, 0.85]) * d[:, None]


def grain(size):
    """
    Ladrilho de pedra para a câmera de perto: RG = inclinação, B = claridade. Brecha: cascalho colado pelo calor dos impactos,
    com furinhos de micrometeorito. O que se lê a 10 ou 20 m são os caroços, de um dedo a um palmo; mancha larga viraria pincelada.
    A 3 m, só caroço seria toalha felpuda: aí o que se lê são as placas e as trincas da pedra escaneada, lisas entre uma e outra.
    """
    n = 2048
    even = lambda a, s: a / np.sqrt(gaussian_filter(a * a, s * n, mode='wrap'))
    fine = lambda name, f: even(height(name, f), 0.08)
    h = 0.75 * fine('rock_08', 0.03) + 0.5 * fine('rock_boulder_dry', 0.02) + 0.22 * fine('rock_boulder_cracked', 0.02)
    h += 0.5 * np.tile(cv2.resize(fine('moon_macro_01', 0.03), (n // 2, n // 2), interpolation=cv2.INTER_AREA), (2, 2))
    r = np.random.default_rng(91)
    # Caroços presos na massa e furos, em metros por metro de ladrilho: raio, altura.
    for k, lump in enumerate(r.uniform(size=1500) < 0.62):
        R = n * 0.006 * (1 - r.uniform() * 0.97) ** -0.42
        x, y = r.uniform(0, n, 2)
        m = int(2 * R) + 2
        i, j = np.arange(int(y) - m, int(y) + m), np.arange(int(x) - m, int(x) + m)
        u, v, t = (j - x) / R, (i - y)[:, None] / R, r.uniform(0, 3.1)
        d = np.hypot(u * np.cos(t) + v * np.sin(t), (v * np.cos(t) - u * np.sin(t)) * r.uniform(1, 1.6))
        d *= 1 + 0.16 * np.sin(3 * np.arctan2(v, u) + t * 9) + 0.08 * np.sin(7 * np.arctan2(v, u) + t * 5)
        bump = np.sqrt(np.clip(1.15 - d * d, 0, 1)) - 0.5 * np.exp(-((d - 1.15) / 0.22) ** 2) if lump else 0.35 * np.exp(-((d - 1.1) / 0.3) ** 2) - np.clip(1 - d * d, 0, 1)
        h[np.ix_(i % n, j % n)] += bump * r.uniform(0.25, 0.8) * R / 12
    h = gaussian_filter(h, 0.7, mode='wrap')
    s = np.dstack([np.roll(h, -1, 1) - np.roll(h, 1, 1), np.roll(h, -1, 0) - np.roll(h, 1, 0)])
    # O cascalho aparece em manchas, e some no resto da pedra.
    bare = gaussian_filter(r.normal(size=(n, n)), 0.045 * n, mode='wrap')
    s *= (0.25 + 0.75 * smooth(-0.6, 0.9, bare / bare.std()))[..., None]
    fit = lambda a: cv2.resize(a.astype(np.float32), (size, size), interpolation=cv2.INTER_AREA)

    def slope(name):
        v = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'nor.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 * 2 - 1
        v = cv2.resize(v, (size // 2, size // 2), interpolation=cv2.INTER_AREA)
        v = -v[..., :2] / np.maximum(v[..., 2:], 0.2) * [1, -1]
        # As placas têm meio metro: repetem duas vezes no ladrilho.
        return np.tile(v - gaussian_filter(v, (0.06 * size / 2, 0.06 * size / 2, 0), mode='wrap'), (2, 2, 1))

    plates = 0.75 * slope('rock_boulder_dry') + 0.55 * slope('rock_boulder_cracked')
    s = fit(s)
    s = np.tanh((0.2 * s / s.std() + 0.24 * plates / plates.std()) / 0.9) * 0.9
    # Furo é escuro e quina é clara: a altura entra na claridade.
    t = fit(0.75 * even(h - gaussian_filter(h, 0.012 * n, mode='wrap'), 0.1) + 0.3 * even(tone('rock_08', 0.03), 0.1) + 0.3 * even(tone('rock_boulder_dry', 0.03), 0.1))
    half = lambda a: np.tile(cv2.resize(a, (size // 2, size // 2), interpolation=cv2.INTER_AREA), (2, 2))
    t = 0.8 * t + 0.4 * half(height('rock_boulder_cracked', 0.03)) + 0.3 * half(height('rock_boulder_dry', 0.03))
    return (np.clip(np.dstack([s * 0.5, t * 0.15]) + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


if __name__ == '__main__':
    download([*ROCKS, 'moon_rock_06'], MAPS)
    make(World('mercurio', len(ARCHES), arch, 3, stones, albedo, tint, grain, ground=DUST, rock=ROCK, rays=24, sealed=True))
