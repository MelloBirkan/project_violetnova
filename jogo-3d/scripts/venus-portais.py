"""Esculpe os portais de basalto de Vênus e assa neles a luz e o calor da lava, em public/mundos/venus.

    python scripts/venus-portais.py <pasta de trabalho>

Leva uns 20 minutos. As ferramentas, e o que é preciso instalar, estão em formacoes.py.
"""
from formacoes import *

# Claridade do chão em volta, do pó ocre pousado e do basalto.
GROUND, DUST, ROCK = 0.12, 0.15, 0.046
# A luz do céu de nuvens, em relação ao sol.
SKY = 0.15
# Na folha, a claridade vai até COOL; de HOT em diante o que está guardado é o calor: até a metade, o clarão que a lava
# joga na pedra; dali para cima, a própria lava. Os mesmos números de src/worlds/venus/rock.ts.
COOL, HOT = 0.58, 0.62

ROCKS = ['boulder_01', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_02', 'rock_07', 'rock_09']
# As lascas de que os blocos são feitos, e as lascas delas: metros de lado e começo do sorteio.
LARGE, SMALL = (2.5, 70), (0.8, 90)
MAPS = {'dark_rock': ('disp', 'diff'), 'dry_riverbed_rock': ('disp', 'diff'), 'rock_face_03': ('disp', 'diff', 'nor'), 'seaside_rock': ('disp', 'diff', 'nor')}

# tubes: espinha do maciço, em pontos (x, y, z, raio, achatamento em z).
# win: metade da largura à esquerda e à direita, metade da altura e quanto o vão é quadrado.
# sill: metade da largura do alto da soleira e quanto ela abre para baixo.
# size: lado dos blocos. lean: como a malha de fraturas está tombada, em graus (em volta de z, x e y).
# fall: por onde a lava escorre, de cima para baixo: x, y e metade da largura.
ARCHES = [
    # Maciço largo, de coroa chata: o do alvo. Serve em qualquer altura.
    dict(seed=4, top=12.0, win=(6.1, 5.8, 2.66, 2.5), sill=(8.5, 0), size=4.3, lean=(33, 12, 18),
         tubes=[[(-15, -14, 0.8, 6.4, 1.2), (-11.6, -5, 0.4, 4.7, 1.2), (-9.0, 2, 0.2, 4.0, 1.25), (-4.4, 7.6, 0, 4.3, 1.5), (3.0, 8.0, 0, 4.4, 1.5), (8.0, 3.4, 0.1, 4.1, 1.25), (10.6, -3.5, 0.3, 4.3, 1.15), (14.2, -14, 0.8, 6.2, 1.2)]],
         fall=[(7.6, 6.2, 0.16), (8.2, 4.6, 0.34), (8.5, 2.0, 0.36), (9.1, -1.5, 0.42), (9.3, -5.0, 0.46), (9.9, -9.0, 0.6), (10.3, -15, 0.8)]),
    # Penhasco de um lado, arco do outro.
    dict(seed=12, top=12.5, win=(5.7, 6.6, 2.63, 2.4), sill=(8.5, 0), size=4.7, lean=(-28, -10, 25),
         tubes=[[(-14.6, -14, 1.3, 6.7, 1.1), (-13, 0, 0.8, 6.0, 1.1), (-11.5, 8.5, 0.3, 4.9, 1.15), (-9.8, 13.2, 0.1, 2.9, 1.2)], [(-10, 6, 0.2, 5, 1.3), (-3, 8.5, 0, 4.4, 1.5), (3.2, 8.2, 0, 4.4, 1.5), (8.6, 3.5, 0.1, 3.5, 1.2), (10.6, -4, 0.4, 3.6, 1.1), (13.4, -14, 0.9, 5.4, 1.1)]],
         fall=[]),
    # Tombado: laje pesada no alto e pé largo, com a lava do lado estreito.
    dict(seed=27, top=12.1, win=(6.6, 5.7, 2.66, 2.4), sill=(8.5, 0), size=4.6, lean=(-38, 8, -14),
         tubes=[[(-13, -14, 0.7, 5.6, 1.15), (-10.6, -4, 0.2, 3.7, 1.1), (-9.4, 2.6, 0.1, 3.6, 1.25), (-5.5, 7.0, 0, 4.1, 1.5), (1, 8.6, 0, 4.5, 1.5), (7.5, 8.2, 0.1, 4.3, 1.35), (11, 2.5, 0.4, 4.7, 1.15), (13.4, -5, 0.8, 5.7, 1.1), (15.4, -14, 1.2, 7.0, 1.1)]],
         fall=[(-8.3, 7.0, 0.2), (-9.0, 4.8, 0.4), (-9.6, 1.5, 0.34), (-9.8, -2.5, 0.38), (-10.6, -7.0, 0.5), (-11.4, -15, 0.7)]),
    # Arco mais leve, para vãos do meio para cima.
    dict(seed=35, top=7.6, win=(6.8, 6.6, 2.66, 2.35), sill=(5.4, 0.45), size=3.3, lean=(26, -14, 30),
         tubes=[[(-15.5, -14, 0.8, 5.4, 1.15), (-12.4, -5, 0.3, 3.8, 1.1), (-10.0, 1.2, 0.1, 3.0, 1.15), (-5.2, 5.0, 0, 2.7, 1.2), (0.5, 5.7, 0, 2.7, 1.2), (5.8, 4.7, 0, 2.8, 1.2), (10.0, 0.6, 0.1, 3.2, 1.1), (12.4, -6, 0.4, 4.2, 1.1), (14.8, -14, 0.9, 5.8, 1.1)]],
         fall=[(9.0, 3.1, 0.14), (9.9, 1.0, 0.3), (10.6, -2.5, 0.3), (11.5, -6.5, 0.4), (12.4, -15, 0.6)]),
]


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


@jit
def body(x0, y0, z0, cones, sill, top, seed):
    """Distância até o maciço ainda liso: a espinha e, no caminho da nave, a profundidade que bate."""
    side = ramp(2.4, 5.5, abs(x0))
    far = max(side, ramp(5.5, 9, abs(y0)) * 0.6)
    x = x0 + far * 0.9 * noise(x0 / 6.5, y0 / 6.5, z0 / 6.5, seed)
    y = y0 + far * 0.8 * noise(x0 / 6.5, y0 / 6.5, z0 / 6.5, seed + 2)
    z = z0 + (0.2 + far) * 0.7 * noise(x0 / 5, y0 / 5, z0 / 5, seed + 4)
    f = outline = 1e3
    for q in range(len(cones)):
        f = smin(f, cone(x, y, z, cones[q]), 1.0)
        outline = min(outline, cone(x, y, cones[q][2], cones[q]))
    # Uma reentrância funda para numa parede, em vez de virar buraco.
    f = min(f, max(outline + 1.1, z0 - 0.2))
    f = smin(f, box(x0, y0 - (2.7 + top) / 2, z, min(3.6, 1.5 + top * 0.5), (top - 2.7) / 2, 2.0, 0.6), 0.8)
    f = smin(f, box(x0, y0 + 8.7, z - 0.22 * max(0.0, -4.5 - y0), sill[0] + sill[1] * max(0.0, -2.8 - y0), 5.9, 2.0, 0.6), 0.8)
    return smax(f, z - (2.25 + 4 * side + 0.35 * max(0.0, abs(y0) - 4.5)), 0.5)


@pjit
def smooth_field(xs, ys, zs, cones, sill, top, seed):
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        for j in range(len(ys)):
            for k in range(len(zs)):
                o[i, j, k] = body(xs[i], ys[j], zs[k], cones, sill, top, seed)
    return o


def front(f, xs, ys, zs):
    """Até onde a frente do maciço chega em cada ponto, e quanto ela sobe para os lados e para cima."""
    inside = f < 0
    solid = inside.any(2)
    z = zs[len(zs) - 1 - inside[:, :, ::-1].argmax(2)]
    near = distance_transform_edt(~solid, return_distances=False, return_indices=True)
    z = gaussian_filter(z[tuple(near)], 1.0 / (xs[1] - xs[0]))
    gx, gy = np.gradient(z, xs[1] - xs[0])
    return np.stack([z, np.clip(gx, -0.9, 0.9), np.clip(gy, -0.9, 0.9)], -1)


@jit
def look(face, step, x, y):
    """Um ponto do mapa de `front`, sem interpolar: cada bloco lê só o seu centro."""
    i = min(max(int((x + 20) / step), 0), face.shape[0] - 1)
    j = min(max(int((y + 13) / step), 0), face.shape[1] - 1)
    return face[i, j]


@pjit
def field(xs, ys, zs, cones, sill, top, seed, win, size, R, B, river, face, step):
    """O maciço partido em blocos de faces planas, com fendas entre eles, e o vão."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        x0 = xs[i]
        side = ramp(2.4, 5.5, abs(x0))
        for j in range(len(ys)):
            y0 = ys[j]
            # Debaixo da lava a frente é contínua: ela escorreu ali e colou os blocos.
            near = np.exp(-((x0 - river[j]) / 1.5) ** 2)
            loose = side * (1 - near)
            bed = look(face, step, x0, y0)[0]
            # No caminho da nave os blocos mexem pouco: a frente e a beirada do vão são as que batem.
            away = (0.3 + 0.7 * max(side, ramp(5.0, 8, abs(y0)) * 0.7)) * (1 - near)
            for k in range(len(zs)):
                z0 = zs[k]
                f = body(x0, y0, z0, cones, sill, top, seed)
                if f > 1.7 or f < -2.6:
                    o[i, j, k] = f
                    continue
                a, b, c = crooked(x0, y0, z0, seed + 10)
                edge, u, v, w, cx, cy, cz = blocks(R[0, 0] * a + R[0, 1] * b + R[0, 2] * c, R[1, 0] * a + R[1, 1] * b + R[1, 2] * c, R[2, 0] * a + R[2, 1] * b + R[2, 2] * c, size, seed + 30)
                luck = [cell(u, v, w, seed + 40 + n) - 0.5 for n in range(6)]
                mx, my = B[0, 0] * cx + B[0, 1] * cy + B[0, 2] * cz, B[1, 0] * cx + B[1, 1] * cy + B[1, 2] * cz
                mz, gx, gy = look(face, step, mx, my)
                # Um bloco em cada seis caiu e deixou um nicho; os outros saltam ou recuam um pouco.
                push = away * (-0.95 if luck[5] > 0.34 and side > 0.6 else 1.25 * luck[0] + 0.1)
                out = near * bed + (1 - near) * (mz + push + (gx + away * 0.85 * luck[1]) * (x0 - mx) + (gy + away * 0.85 * luck[2]) * (y0 - my))
                out = max(out, bed - 0.3 - 6 * side)
                tilt = np.sqrt(1 + gx * gx + gy * gy)
                # Uma segunda face corta um canto de cada bloco.
                chip = mz + push + 0.42 * size * 0.5 + away * 2.6 * (luck[3] * (x0 - mx) + luck[4] * (y0 - my))
                f = max(f - loose * (0.5 + 1.2 * luck[0]), max((z0 - out) / tilt, away * (z0 - chip) * 0.6 + (1 - away) * f))
                wide = 0.05 + 0.15 * noise(x0 / 2.8, y0 / 2.8, z0 / 2.8, seed + 60) + 0.06 * side - 0.3 * near
                # Fenda mais fina que a grade viraria um zíper: ou abre, ou fecha.
                wide = wide if wide > 0.07 else -1.0
                f = smax(f, -max(edge - wide, -(f + 0.3 + 0.8 * side), -0.6 - z0), 0.05)
                # Nos lados a beirada do vão é feita de quinas de bloco; no caminho da nave é a que bate.
                wx = x0 + side * 0.7 * noise(x0 / 3.5, y0 / 3.5, z0 / 3.5, seed + 7)
                wy = y0 + side * 0.5 * noise(x0 / 3.5, y0 / 3.5, z0 / 3.5, seed + 9)
                o[i, j, k] = smax(f, -(window(wx, wy - 0.06, win) + side * 0.8 * luck[0]), 0.3)
    return o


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


@pjit
def cracks(P, size, seed, R):
    """Metros até a fenda entre os blocos grandes: a mesma conta de `field`. Fenda que lá se fechou aqui não conta."""
    o = np.empty(len(P), np.float32)
    for i in nb.prange(len(P)):
        x, y, z = P[i]
        a, b, c = crooked(x, y, z, seed + 10)
        wide = 0.05 + 0.15 * noise(x / 2.8, y / 2.8, z / 2.8, seed + 60) + 0.06 * ramp(2.4, 5.5, abs(x))
        o[i] = blocks(R[0, 0] * a + R[0, 1] * b + R[0, 2] * c, R[1, 0] * a + R[1, 1] * b + R[1, 2] * c, R[2, 0] * a + R[2, 1] * b + R[2, 2] * c, size, seed + 30)[0] + 2 - 2 * ramp(0.07, 0.1, wide)
    return o


def lattice(v):
    """A malha de fraturas, e o caminho de volta dela: tombada e esticada, para as fendas correrem em diagonal."""
    a, b, c = np.radians(v['lean'])
    z, x, y = [np.array(m) for m in ([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]], [[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]], [[np.cos(c), 0, np.sin(c)], [0, 1, 0], [-np.sin(c), 0, np.cos(c)]])]
    R = np.diag([0.72, 1.3, 1]) @ z @ x @ y
    return R, np.linalg.inv(R)


def flow(P, k):
    """A queda de lava: metros até o meio do fio, para o lado, e metade da largura dele ali. Longe dela, infinito."""
    fall = ARCHES[k]['fall'] if k < len(ARCHES) else []
    if not fall:
        return np.full(len(P), 99, np.float32), np.ones(len(P), np.float32)
    x, y, w = np.array(fall, float)[::-1].T
    Y = P[:, 1].astype(float)
    bend = 0.38 * fbm(np.c_[Y * 0, Y, Y * 0], 2.4, k * 100 + 15, 4)
    dx = P[:, 0] - np.interp(Y, y, x) - bend
    half = np.interp(Y, y, w) * (1 + 0.55 * fbm(np.c_[Y * 0 + 9, Y, Y * 0], 1.1, k * 100 + 17, 3))
    return np.where(Y > y[-1], 99, dx).astype(np.float32), half.astype(np.float32)


def heat(P, M, N, k):
    """Calor em cada ponto: de 0 a 0,5 é o clarão que bate na pedra, de 0,5 a 1 é a lava."""
    s, v = k * 100, ARCHES[k]
    P = P.astype(np.float32)
    dx, half = flow(P, k)
    ahead = smooth(0.0, 0.35, M[:, 2])
    # A beirada do fio é rasgada, e ilhas de crosta boiam nele.
    ragged = 0.35 * fbm(P * [1, 0.45, 1], 0.5, s + 21, 3)
    core = (1 - smooth(0.55, 1.05, np.abs(dx) / half + ragged)) * ahead * (1 - 0.35 * smooth(0.25, 0.7, fbm(P * [1.6, 0.35, 1], 0.55, s + 23, 3)))
    # O clarão cai com a distância, e pega mais quem olha para o fio.
    side = -np.sign(dx)
    faces = np.clip(0.35 + 0.65 * (N[:, 0] * side * 0.8 + N[:, 2] * 0.6), 0.1, 1)
    glow = 0.85 * faces / (1 + (np.maximum(np.abs(dx) - half, 0) / 0.55) ** 2) * (np.abs(dx) < 50)
    # Veias: só algumas fendas estão acesas, em trechos, e mais perto da queda e do pé.
    R = lattice(v)[0]
    e, out, deep = [cracks(P + M * t, v['size'], v['seed'], R) for t in (0, 0.3, -0.3)]
    # Fenda quase paralela à face não vira uma poça de fogo: conta a distância andada na face.
    across = np.sqrt(np.maximum(1 - np.minimum(np.maximum(out - e, deep - e) / 0.3, 1) ** 2, 0.05))
    e = e / across
    lit = fbm(P, 3.4, s + 25, 2) + 0.16 * smooth(-2, -9, P[:, 1]) + 0.35 * np.exp(-np.abs(dx) / 2.5) * (np.abs(dx) < 50) - 0.10
    lit = smooth(0.28, 0.5, lit) * smooth(0.5, 0.85, across)
    vein = lit * (1 - smooth(0.05, 0.13, e + 0.05 * fbm(P, 0.3, s + 27, 2)))
    glow = np.maximum(glow, 0.62 * lit / (1 + (np.maximum(e - 0.08, 0) / 0.16) ** 2))
    # Na linha da nave e na beirada do vão a pedra está fria: ali a borda tem de se ler como pedra.
    calm = smooth(0.25, 0.9, rim(P.astype(float), np.array(v['win'], float)))
    vein, glow = vein * calm, glow * (0.3 + 0.7 * calm)
    molten = np.maximum(core, 0.72 * vein)
    return np.where(molten > 0.12, 0.5 + 0.5 * molten, 0.5 * np.clip(glow, 0, 1)).astype(np.float32)


def arch(k):
    """Malha densa de um portal, com uns 7 cm entre vértices."""
    v, s = ARCHES[k], k * 100
    cones = np.array([[*a[:4], *b[:4], (a[4] + b[4]) / 2] for t in v['tubes'] for a, b in zip(t, t[1:])], float)
    rest = cones, np.array(v['sill'], float), float(v['top']), v['seed']
    axes = lambda side, h: (np.arange(-side, side, h), np.arange(-13, 20, h), np.arange(-3.6, 9.6, h))
    coarse, fine = axes(20, 0.3), axes(24, 0.16)
    face = front(smooth_field(*coarse, *rest), *coarse)
    river = -flow(np.c_[0 * fine[1], fine[1], 0 * fine[1]].astype(np.float32), k)[0].astype(float)
    p, q = skin(field(*fine, *rest, np.array(v['win'], float), v['size'], *lattice(v), river, face, 0.3), fine, (0.3, 0.2))
    a = links(len(p), q)
    # Na beirada do vão, no caminho da nave, a pedra mexe pouco: ali ela é a que bate.
    away = np.maximum(smooth(2.4, 5, np.abs(p[:, 0])), smooth(0.5, 2.0, rim(p.astype(float), np.array(v['win'], float))))
    rough = 0.45 + 0.75 * smooth(-0.35, 0.45, fbm(p, 4.5, s + 1, 3))
    M = mass(normals(p, q), a, 8)
    # Cada bloco é feito de lascas, e cada lasca de outras menores, todas com a sua face: é a inclinação delas que o sol desenha.
    (edge, luck, ramp_), (_, luck2, ramp2) = [shards(p.astype(float), size, s + n).T for size, n in (LARGE, SMALL)]
    groove = 1 - smooth(0.0, 0.10, edge + 0.03 * fbm(p, 0.35, s + 2, 2))
    d = (0.12 + 0.88 * away) * rough * (0.14 * luck + 1.25 * ramp_ + 0.05 * luck2 + 0.17 * ramp2) - 0.04 * groove * rough * (0.35 + 0.65 * away)
    d += (0.014 + 0.012 * away) * rough * wrap(p, M, height('dark_rock'), 9, 0.4, 0.13) + 0.010 * rough * wrap(p, M, height('dry_riverbed_rock', 0.2), 6.3, 1.1, 0.57)
    p = (p + M * d[:, None]).astype(np.float32)
    M = mass(normals(p, q), a, 3)
    rough = 0.4 + 0.8 * smooth(-0.3, 0.4, fbm(p, 1.7, s + 5, 3))
    d = 0.012 * rough * wrap(p, M, height('dark_rock', 0.2), 3.1, 2.3, 0.31) + 0.007 * wrap(p, M, height('rock_face_03', 0.1), 2.4, -0.7, 0.77)
    p = (p + M * d[:, None]).astype(np.float32)
    # A lava alisa o que cobre e corre numa calha de beiradas altas.
    dx, half = flow(p, k)
    bed = (1 - smooth(0.9, 1.6, np.abs(dx) / half)) * smooth(0, 0.35, M[:, 2])
    p += ((blur(a, p, 14) - p) * bed[:, None]).astype(np.float32)
    bank = np.exp(-((np.abs(dx) / half - 1.35) / 0.3) ** 2) * smooth(0, 0.35, M[:, 2])
    return settle((p + M * (0.10 * bank - 0.10 * bed)[:, None]).astype(np.float32)), q


def settle(p):
    """No caminho da nave, leva a beirada de cima e a de baixo para onde a nave bate: a 2,65 m do meio, com até 7 cm de sobra."""
    x = np.arange(-4.5, 4.51, 0.1)
    for up in (1, -1):
        y = p[:, 1] * up
        lip = (y > 1.5) & (y < 4) & (np.abs(p[:, 2]) < 1.7)
        edge = np.array([y[lip & (np.abs(p[:, 0] - c) < 0.1)].min(initial=4) for c in x])
        want = 2.65 + np.clip(edge - gaussian_filter(edge, 8, mode='nearest'), -0.07, 0.07)
        near = (1 - smooth(0.3, 1.6, y - 2.65)) * (1 - smooth(2.6, 4.4, np.abs(p[:, 0]))) * (y > 1.5)
        p[:, 1] += (up * near * np.interp(p[:, 0], x, want - edge)).astype(np.float32)
    return p


def stones(k):
    """Blocos caídos ao pé."""
    p, q = heap(700 + k, ROCKS, [0.24, 0.2, 0.2, 0.16, 0.1, 0.1])
    a = links(len(p), q)
    # Pedra que acabou de cair não é seixo: uns cortes planos devolvem a ela as faces e as quinas.
    r, which = np.random.default_rng(900 + k), connected_components(a, directed=False)[1]
    for i in range(which.max() + 1):
        mine = np.flatnonzero(which == i)
        v = p[mine] - p[mine].mean(0)
        for n in unit(r.normal(size=(11, 3))):
            far = v @ n
            v -= (np.maximum(far - r.uniform(0.5, 0.8) * far.max(), 0)[:, None] * n).astype(np.float32)
        p[mine] = v + p[mine].mean(0)
    M = mass(normals(p, q), a, 4)
    d = 0.022 * wrap(p, M, height('dark_rock'), 2.2, 2.3, 0.31) + 0.03 * wrap(p, M, height('rock_face_03'), 5, 0.4, 0.13)
    return (p + M * d[:, None]).astype(np.float32), q


def rust(P, k):
    """Ferrugem, onde o ar quente e ácido atacou o ferro da lava: umas faces inteiras sim, outras nada. De 0 a 1."""
    return smooth(0.05, 0.5, 0.8 * fbm(P, 2.6, k * 100 + 80, 4) + 0.3 * fbm(P, 7, k * 100 + 70, 2) + 0.9 * shards(P.astype(float), LARGE[0], k * 100 + LARGE[1])[:, 1] - 0.06)


def albedo(P, M, N, hollow, k):
    """Claridade da rocha em cada ponto, ou o calor onde há lava, e quanto de pó está pousado ali."""
    s, mid = k * 100, fbm(P, 1.5, k * 100 + 40, 3)
    a = 0.20 * fbm(P, 7, s + 30, 3) + 0.14 * mid + 0.16 * wrap(P, M, tone('dark_rock'), 2.6, 2.3, 0.31) + 0.14 * wrap(P, M, tone('rock_face_03'), 12, 0.4, 0.13)
    a += 0.5 * shards(P.astype(float), SMALL[0], s + SMALL[1])[:, 1]
    # Fundo de fenda é escuro; quina recém-quebrada é clara.
    a = ROCK * np.exp(a) * (1 - 0.6 * smooth(0, 1, hollow)) * (1 + 0.8 * smooth(0.15, 0.9, -hollow))
    a *= 1 + 0.35 * rust(P, k)
    lip = 0
    if k < len(ARCHES):
        # A beirada do vão é escura e sem pó: do outro lado o ar é sempre claro.
        lip = 1 - smooth(0.1, 1.1, rim(P.astype(float), np.array(ARCHES[k]['win'], float)) + 0.5 * mid)
        a *= 1 - 0.3 * lip
    d = smooth(0.74, 1.0, 0.5 * N[:, 1] + 0.5 * M[:, 1] + 0.16 * fbm(P, 0.9, s + 60, 3) + 0.1 * smooth(0, 1, hollow) - 0.5 * lip)
    a = a * (1 - d) + DUST * (1 + 0.05 * mid) * d
    a = np.minimum(a, 0.2 * COOL**2)
    if k < len(ARCHES):
        t = heat(P, M, N, k)
        a = np.where(t > 0.02, 0.2 * (HOT + (1 - HOT) * t) ** 2, a)
        d = d * (1 - smooth(0.05, 0.3, t))
    return a, d


def tint(P, d, k):
    """Basalto cinza-pardo, com ferrugem em manchas; o pó é ocre."""
    w, r = fbm(P, 6, k * 100 + 70, 3)[:, None], rust(P, k)[:, None]
    c = np.array([1.02, 1, 0.98]) + w * [0.03, 0, -0.04]
    c = c * (1 - 0.9 * r) + c * [1.5, 0.94, 0.5] * 0.9 * r
    return c * (1 - d[:, None]) + np.array([1.38, 0.88, 0.32]) * d[:, None]


def grain(size):
    """Ladrilho de basalto escaneado para a câmera de perto: RG = inclinação, B = claridade."""
    # Já é mais miúdo do que a câmera chega a ver: o que sobra de memória fica para a folha.
    size = min(size, 768)
    # As faces e fraturas de uma parede, uma vez só, e por cima os furos de uma pedra miúda, duas vezes para cada lado.
    scans = ('rock_face_03', 1), ('seaside_rock', 2)
    fit = lambda a, times: np.tile(cv2.resize(a, (size // times,) * 2, interpolation=cv2.INTER_AREA), (times, times, 1)[: a.ndim])

    def slope(name, times):
        n = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'nor.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 * 2 - 1
        n = fit(n, times)
        s = -n[..., :2] / np.maximum(n[..., 2:], 0.2) * [1, -1]
        return s - gaussian_filter(s, (0.06 * size / times, 0.06 * size / times, 0), mode='wrap')

    s = sum(k * slope(*scan) for k, scan in zip((0.9, 0.5), scans))
    # Furo é escuro e quina é clara: a altura entra na claridade.
    t = sum(0.5 * fit(tone(name, 0.06), times) + 0.45 * fit(height(name, 0.03), times) for name, times in scans)
    return (np.clip(np.dstack([s * 0.5, t * 0.15]) + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


def rooted(data):
    """Estica até bem fundo a barra de baixo dos portais: em alguns, o que a câmera não vê foi cortado ainda acima do chão."""
    for i in range(len(ARCHES) * 2):
        p, q = data[f'{i}-p'], data[f'{i}-q']
        # Os recortes da folha repetem vértices: a barra é a beirada da malha já costurada.
        same = np.unique(p.round(3), axis=0, return_inverse=True)[1].ravel()
        e = np.sort(same[q][:, [[0, 1], [1, 2], [2, 0]]].reshape(-1, 2), 1)
        pairs, times = np.unique(e, axis=0, return_counts=True)
        # De perto, só o que já nasce enterrado: esticada à vista, a textura viraria risco.
        hem = np.isin(same, pairs[times == 1]) & (p[:, 1] < (-9.5 if i % 2 else -11.5))
        p[hem, 1] = np.minimum(p[hem, 1], -14.5)
    return data


if __name__ == '__main__':
    download(ROCKS, MAPS)
    world = World('venus', len(ARCHES), arch, 2, stones, albedo, tint, grain, ground=GROUND, rock=ROCK, sky=SKY, full=SKY, soft=12,
                  sheets={2: (3968, 6), 1: (2496, 8), 0: (1024, 6)}, far={2: (1300, 160), 1: (1100, 160), 0: (520, 64)})
    export(world, rooted(cached('assado', lambda: build(world))))
