"""Esculpe os portais de rocha vulcânica de Saturno, crava neles os cristais de âmbar e assa a luz, em public/mundos/saturno.

    python scripts/saturno-portais.py <pasta de trabalho>

Leva uns 15 minutos. As ferramentas, e o que é preciso instalar, estão em formacoes.py.
"""
import formacoes
from formacoes import *

# Claridade do mar de nuvens em volta e da rocha.
GROUND, ROCK = 0.26, 0.048
# A luz do céu dourado, em relação ao sol.
SKY = 0.14

ROCKS = ['boulder_01', 'namaqualand_boulder_03', 'namaqualand_boulder_04', 'moon_rock_03', 'moon_rock_06']
# A sorte de cada uma delas aparecer na parede.
ODDS = [0.28, 0.24, 0.24, 0.12, 0.12]
MAPS = {'dark_rock': ('disp', 'diff'), 'rock_face_03': ('disp', 'diff', 'nor'), 'rock_pitted_mossy': ('disp', 'diff', 'nor')}
# As lascas de que a parede é feita, e as lascas delas: metros de lado e começo do sorteio.
LARGE, SMALL = (3.1, 70), (1.0, 90)

# tubes: espinha do maciço, em pontos (x, y, z, raio, achatamento em z). Ela se abre até o fundo: o pé é encosta, e não parede.
# win: metade da largura à esquerda e à direita, metade da altura e quanto o vão é quadrado.
# sill: metade da largura do alto da soleira e quanto ela abre para baixo.
# joints: planos de fratura (nx, ny, nz, distância, degrau entre os blocos, abertura).
# column: largura das colunas de basalto em que a rocha está partida; zero, rocha maciça.
# gems: os cristais que dão a cara da forma: x, y, raio, quanto sai da rocha em raios, giro em graus e fogo.
ARCHES = [
    # Monte de dois picos, o do alvo.
    dict(seed=4, top=11.7, win=(6.1, 5.7, 2.66, 2.45), sill=(8.5, 0.6), size=(2.0, 5.0), column=0,
         tubes=[[(-20.5, -14, 1.6, 6.0, 1.15), (-15.2, -7, 1.2, 5.4, 1.15), (-11.4, -0.5, 0.6, 5.0, 1.2), (-8.0, 5.4, 0.1, 4.4, 1.35), (-5.0, 10.0, 0, 3.4, 1.5), (-4.3, 13.0, 0, 1.9, 1.35)],
                [(-3.4, 8.4, 0, 4.2, 1.5), (2.4, 8.8, 0, 4.4, 1.5)],
                [(20.9, -14, 1.8, 5.8, 1.15), (15.8, -7.5, 1.7, 4.6, 1.1), (11.0, -1.2, 0.7, 4.9, 1.2), (8.2, 5.6, 0.1, 4.5, 1.35), (5.2, 11.4, 0, 3.8, 1.45), (4.5, 15.6, 0, 2.1, 1.3)]],
         joints=[(0.8, 0.45, 0.3, -3.6, 0.5, 0.06), (-0.5, 0.85, 0.1, 4.9, -0.45, 0.05), (0.95, -0.2, 0.2, 5.6, 0.45, 0.06), (0.3, 0.95, -0.1, -4.5, 0.5, 0.05)],
         gems=[(3.5, 9.7, 1.54, 0.75, 12, 1), (6.9, 5.2, 1.18, 0.7, 35, 1), (-6.5, 7.4, 0.96, 0.8, 50, 0.95), (-8.9, 1.9, 0.86, 1.0, 20, 0.9), (8.4, -5.0, 1.61, 0.7, 28, 1), (-9.2, -1.7, 1.14, 0.9, 5, 1),
               (-8.0, -7.4, 0.96, 0.8, 40, 0.9), (10.7, 2.3, 0.86, 1.25, 10, 0.8), (1.7, 3.72, 0.79, 0.45, 22, 1), (-1.3, 13.2, 0.6, 0.9, 0, 0.9), (2.4, -7.6, 0.66, 0.6, 15, 0.8), (-3.6, -5.2, 0.74, 0.6, 33, 0.6)]),
    # Agulha de um lado, arco baixo do outro.
    dict(seed=11, top=11.5, win=(5.7, 6.7, 2.63, 2.5), sill=(8.5, 0.6), size=(1.9, 5.0), column=0,
         tubes=[[(-20.0, -14, 2.0, 6.4, 1.1), (-14.6, -5, 1.4, 6.2, 1.1), (-11.4, 2.5, 0.7, 5.4, 1.15), (-9.0, 9.2, 0.2, 3.9, 1.2), (-7.6, 13.4, 0, 2.3, 1.2), (-6.7, 16.2, 0, 1.0, 1.15)],
                [(-9, 5, 0.2, 5, 1.3), (-3, 8.2, 0, 4.3, 1.5), (2.8, 7.8, 0, 4.2, 1.5), (7.6, 4.2, 0.1, 3.4, 1.25), (11.6, -3.6, 0.8, 3.9, 1.1), (20.2, -14, 1.5, 6.2, 1.1)]],
         joints=[(0.9, 0.1, 0.4, -7.2, 0.7, 0.07), (0.35, 0.9, 0.1, 3.2, -0.4, 0.05), (-0.6, 0.75, 0.2, 7.4, 0.5, 0.05), (0.85, -0.5, 0.1, 8.8, -0.5, 0.06), (0.1, 0.97, 0.2, -6.2, 0.5, 0.05)],
         gems=[(-9.7, 7.6, 1.63, 0.8, 8, 1), (-11.3, 4.4, 1.02, 1.2, 40, 0.95), (-7.3, 5.2, 0.94, 0.8, 25, 1), (-8.9, 12.6, 0.84, 1.1, 15, 0.9), (-12.4, -2.4, 1.26, 0.8, 30, 1), (-8.6, -6.3, 0.96, 0.9, 55, 0.85),
               (4.1, 8.3, 1.03, 0.75, 18, 1), (8.9, 3.0, 0.82, 1.0, 45, 0.9), (10.6, -4.8, 1.08, 0.8, 5, 1), (-1.9, 3.7, 0.74, 0.45, 38, 1), (1.2, -4.6, 0.72, 0.55, 12, 0.8), (1.6, 11.0, 0.6, 0.8, 50, 0.8)]),
    # Colunas de basalto de seis lados, como tubos de um órgão, e um teto pesado.
    dict(seed=27, top=11.8, win=(6.5, 6.0, 2.66, 2.7), sill=(8.5, 0.6), size=(2.4, 4.6), column=1.35,
         tubes=[[(-20.4, -14, 1.5, 6.0, 1.15), (-15.0, -6, 1.1, 5.2, 1.15), (-11.4, 1.5, 0.5, 4.6, 1.2), (-8.6, 7.6, 0.1, 4.2, 1.35), (-5.6, 12.2, 0, 2.8, 1.4)],
                [(-7.5, 7.6, 0, 4.0, 1.5), (0, 8.8, 0, 4.3, 1.5), (7.2, 6.2, 0, 4.2, 1.5)],
                [(20.6, -14, 1.5, 5.8, 1.15), (15.4, -7, 1.2, 4.6, 1.15), (11.6, 0, 0.5, 4.5, 1.2), (8.0, 5.8, 0.1, 4.1, 1.35)]],
         joints=[],
         gems=[(7.4, 6.1, 1.56, 0.75, 30, 1), (9.9, 4.2, 0.96, 1.1, 5, 0.9), (4.6, 5.0, 0.84, 0.7, 44, 1), (-9.0, 9.4, 1.14, 0.9, 16, 1), (-11.2, 1.0, 1.32, 0.85, 36, 1), (-8.4, -2.9, 0.9, 0.9, 10, 0.95),
               (-11.5, -7.5, 1.08, 0.8, 50, 0.9), (10.6, -3.4, 1.02, 1.0, 24, 1), (8.6, -7.2, 0.84, 0.8, 12, 0.85), (-1.6, 3.74, 0.79, 0.45, 8, 1), (-3.0, 10.4, 0.66, 0.7, 30, 0.8), (-2.2, -5.0, 0.72, 0.5, 20, 0.7)]),
    # Arco mais leve, para vãos do meio para cima, com um feixe de cristais na ombreira.
    dict(seed=35, top=7.3, win=(6.8, 6.5, 2.66, 2.4), sill=(8.2, 0.9), size=(1.8, 4.0), column=0,
         tubes=[[(-20.2, -14, 1.5, 6.0, 1.15), (-14.6, -5.5, 0.9, 4.5, 1.1), (-10.6, 1.2, 0.3, 3.4, 1.15), (-8.6, 5.8, 0, 2.5, 1.2), (-7.9, 9.4, 0, 1.1, 1.15)],
                [(-10, 1.6, 0.1, 3.0, 1.15), (-5.2, 5.0, 0, 2.7, 1.2), (0.5, 5.5, 0, 2.6, 1.2), (5.8, 4.5, 0, 2.8, 1.2), (10.2, 0.4, 0.2, 3.3, 1.1), (14.2, -6, 0.9, 4.5, 1.1), (20.2, -14, 1.5, 6.2, 1.1)]],
         joints=[(0.85, 0.4, 0.3, -5.2, 0.45, 0.06), (-0.6, 0.75, 0.1, 5.2, -0.45, 0.05), (0.9, -0.35, 0.2, 7.6, 0.45, 0.06), (0.2, 0.97, -0.1, -7.5, 0.5, 0.05)],
         gems=[(8.0, 3.2, 1.26, 0.85, 20, 1), (9.9, 1.5, 0.9, 1.2, 46, 0.95), (6.0, 5.6, 0.84, 1.1, 8, 0.9), (-7.6, 4.4, 1.02, 0.85, 33, 1), (-10.6, 0.4, 1.08, 0.9, 12, 1), (-12.1, -5.0, 1.38, 0.8, 26, 1),
               (11.3, -4.6, 1.14, 0.9, 50, 1), (-8.7, -8.4, 0.96, 0.8, 5, 0.85), (0.9, 3.66, 0.72, 0.45, 40, 1), (-2.2, 6.3, 0.6, 0.8, 18, 0.85), (1.2, -5.2, 0.74, 0.6, 30, 0.8), (-3.0, -9.0, 0.84, 0.6, 15, 0.7)]),
]
# Cristais pequenos que nascem em volta dos grandes, por portal.
SEEDS = 32


@jit
def column(x, z, size, seed):
    """Em que coluna o ponto está: metros até a fenda mais perto e o meio dela. A grade é de hexágonos, um pouco torta."""
    x, z = x / size, z / size
    j = int(np.floor(z / 0.8660254 + 0.5))
    i = int(np.floor(x - 0.5 * (j % 2) + 0.5))
    best, bi, bj, bx, bz = 1e9, 0, 0, 0.0, 0.0
    for b in range(j - 1, j + 2):
        for a in range(i - 2, i + 3):
            u, w = a + 0.5 * (b % 2) + 0.24 * (cell(a, b, 0, seed) - 0.5), b * 0.8660254 + 0.24 * (cell(a, b, 1, seed) - 0.5)
            d = (u - x) ** 2 + (w - z) ** 2
            if d < best:
                best, bi, bj, bx, bz = d, a, b, u, w
    edge = 1e9
    for b in range(bj - 1, bj + 2):
        for a in range(bi - 2, bi + 3):
            if a == bi and b == bj:
                continue
            u, w = a + 0.5 * (b % 2) + 0.24 * (cell(a, b, 0, seed) - 0.5), b * 0.8660254 + 0.24 * (cell(a, b, 1, seed) - 0.5)
            du, dw = u - bx, w - bz
            edge = min(edge, (((u + bx) / 2 - x) * du + ((w + bz) / 2 - z) * dw) / np.sqrt(du * du + dw * dw + 1e-9))
    return edge * size, bi, bj, bx * size, bz * size


@jit
def leaned(x, y, z, seed):
    """As colunas tombam um pouco e serpenteiam ao subir."""
    return x - 0.10 * y + 0.25 * noise(x / 7, y / 7, z / 7, seed), z + 0.05 * y + 0.2 * noise(x / 7, y / 7, z / 7, seed + 1)


@jit
def body(x0, y0, z0, cones, sill, top, seed):
    """Distância até o maciço ainda liso: a espinha, com bojos e reentrâncias, e no caminho da nave a profundidade que bate."""
    side = ramp(2.4, 5.5, abs(x0))
    far = max(side, ramp(5.5, 9, abs(y0)) * 0.6)
    x = x0 + far * (1.5 * noise(x0 / 6.5, y0 / 6.5, z0 / 6.5, seed) + 0.45 * noise(x0 / 2.6, y0 / 2.6, z0 / 2.6, seed + 1))
    y = y0 + far * (1.3 * noise(x0 / 6.5, y0 / 6.5, z0 / 6.5, seed + 2) + 0.45 * noise(x0 / 2.6, y0 / 2.6, z0 / 2.6, seed + 3))
    z = z0 + (0.16 + far) * (2.1 * noise(x0 / 5, y0 / 7, z0 / 5, seed + 4) + 0.4 * noise(x0 / 2.2, y0 / 2.2, z0 / 2.2, seed + 5))
    f = outline = 1e3
    for q in range(len(cones)):
        f = smin(f, cone(x, y, z, cones[q]), 1.2)
        outline = min(outline, cone(x, y, cones[q][2], cones[q]))
    # Uma reentrância funda para numa parede, em vez de virar buraco.
    f = min(f, max(outline + 1.1, z0 - 0.2))
    # No caminho da nave a rocha tem a profundidade que bate. Para cima ela se estreita e acaba torta: o topo não é o de uma caixa.
    wide = min(3.6, 1.5 + top * 0.5) - 0.9 * ramp(0.45 * top, top, y0)
    f = smin(f, box(x0 - 0.5 * noise(y0 / 3, 0.0, 0.0, seed + 6), y0 - (2.7 + top) / 2, z, wide, (top - 2.7) / 2, 2.0, 1.0), 1.6)
    return smin(f, box(x0, y0 + 8.7, z - 0.22 * max(0.0, -4.5 - y0), sill[0] + sill[1] * max(0.0, -2.8 - y0), 5.9, 2.0, 1.0), 1.0)


@pjit
def field(xs, ys, zs, cones, G, inst, win, joints, sill, top, size, seed):
    """O maciço com as rochas escaneadas encaixadas, as fraturas ou as colunas, e o vão."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        x0 = xs[i]
        side = ramp(2.4, 5.5, abs(x0))
        for j in range(len(ys)):
            y0 = ys[j]
            for k in range(len(zs)):
                z0 = zs[k]
                # Longe da espinha não há o que esculpir.
                f = 1e3
                for q in range(len(cones)):
                    f = min(f, cone(x0, y0, z0, cones[q]))
                if f > 6 and abs(x0) > 9.5:
                    o[i, j, k] = f - 4
                    continue
                # Cada bloco entre duas fraturas fica mais para dentro ou mais para fora.
                crack, z = 1e3, z0
                for q in range(len(joints)):
                    J = joints[q]
                    d = J[0] * x0 + J[1] * y0 + J[2] * z0 - J[3] + 0.5 * noise(x0 / 2.1, y0 / 2.1, z0 / 2.1, seed + 20 + q) + 0.12 * noise(x0 / 0.5, y0 / 0.5, z0 / 0.5, seed + 40 + q)
                    if d > 0:
                        z -= J[4] * (0.35 + 0.65 * side)
                    crack = min(crack, abs(d) - J[5] * (-0.8 + 2.8 * noise(x0 / 2.6, y0 / 2.6, z0 / 2.6, seed + 60 + q)))
                f = body(x0, y0, z, cones, sill, top, seed)
                if size and f < 2.5 and f > -3:
                    # Cada coluna está inteira onde o meio dela está dentro do maciço, e acaba mais cedo ou mais tarde que as vizinhas.
                    u, w = leaned(x0, y0, z0, seed + 70)
                    edge, a, b, cu, cw = column(u, w, size, seed + 80)
                    jump = (cell(a, b, 2, seed + 80) - 0.5) * 3.4 * side
                    mine = body(x0 + cu - u, y0 + jump, z0 + cw - w + 0.5 * (cell(a, b, 3, seed + 80) - 0.5), cones, sill, top, seed)
                    f += (mine - f) * side
                for q in range(len(inst) if -1.5 < f < 2.8 else 0):
                    I = inst[q]
                    R = I[4]
                    a, b, c = (x0 - I[1]) / R, (y0 - I[2]) / R, (z - I[3]) / R
                    if a * a + b * b + c * c > 3.7:
                        continue
                    u, v, w = I[5] * a + I[6] * b + I[7] * c, I[8] * a + I[9] * b + I[10] * c, I[11] * a + I[12] * b + I[13] * c
                    if max(abs(u), max(abs(v), abs(w))) < 1.1:
                        f = smin(f, smax(sample(G[int(I[0])], u, v, w) * R, f - (0.3 + 0.28 * side) * R, 1.0), 0.35)
                f = smax(f, max(z - min(8.4, 2.25 + 4 * side + 0.35 * max(0.0, abs(y0) - 4.5)), z0 - 8.9, y0 - 19, abs(x0) - 28), 0.5)
                if crack < 0.4:
                    f = smax(f, -max(crack, -(f + 0.9)), 0.08)
                # Nos lados a beirada do vão é irregular; no caminho da nave é a que bate.
                wx = x0 + side * (0.9 * noise(x0 / 3.5, y0 / 3.5, z0 / 3.5, seed + 7) + 0.3 * noise(x0 / 1.2, y0 / 1.2, z0 / 1.2, seed + 8))
                wy = y0 + side * (0.7 * noise(x0 / 3.5, y0 / 3.5, z0 / 3.5, seed + 9) + 0.3 * noise(x0 / 1.2, y0 / 1.2, z0 / 1.2, seed + 10))
                o[i, j, k] = smax(f, -window(wx, wy - 0.06, win), 0.6)
    return o


@pjit
def grooves(P, size, seed):
    """Nas colunas: metros até a fenda entre elas, até a junta que corta cada uma de través, e a sorte do tambor."""
    o = np.empty((len(P), 3), np.float32)
    for i in nb.prange(len(P)):
        x, y, z = P[i]
        u, w = leaned(x, y, z, seed + 70)
        edge, a, b, _, _ = column(u, w, size, seed + 80)
        t = y / (1.1 + 1.3 * cell(a, b, 4, seed + 80)) + 9 * cell(a, b, 5, seed + 80)
        o[i, 0], o[i, 1], o[i, 2] = edge, abs(t - np.floor(t) - 0.5) * 2, cell(a, b, int(np.floor(t)), seed + 90) - 0.5
    return o


def sculpt(k):
    """Malha densa de um portal, com uns 7 cm entre vértices."""
    v, s = ARCHES[k], k * 100
    r, G, win = np.random.default_rng(v['seed']), grids(ROCKS), np.array(v['win'], float)
    cones = np.array([[*a[:4], *b[:4], (a[4] + b[4]) / 2] for t in v['tubes'] for a, b in zip(t, t[1:])], float)
    rest = win, np.array(v['joints'], float).reshape(-1, 6), np.array(v['sill'], float), float(v['top']), float(v['column']), v['seed']
    axes = lambda side, h: (np.arange(-side, side, h), np.arange(-13, 20, h), np.arange(-3.6, 9.6, h))
    coarse, fine = axes(25, 0.3), axes(28.2, 0.15)
    inst = cover(v['size'], ODDS, r, field(*coarse, cones, G, np.zeros((0, 14)), *rest), *coarse, G)
    # Entre as colunas só cabe uma ou outra rocha solta.
    inst = inst[:: 6 if v['column'] else 1]
    p, q = skin(field(*fine, cones, G, inst, *rest), fine, (0.3, 0.2))
    a = links(len(p), q)
    M = mass(normals(p, q), a, 8)
    # Na beirada do vão, no caminho da nave, a pedra mexe pouco: ali ela é a que bate.
    away = np.maximum(smooth(2.6, 5, np.abs(p[:, 0])), smooth(0.6, 2.2, rim(p.astype(float), win)))
    rough = 0.35 + 0.8 * smooth(-0.35, 0.45, fbm(p, 4.5, s + 1, 3))
    # Pedra que se partiu em faces, cada uma virada para um lado: é a inclinação delas que o sol desenha. O miúdo só arranha.
    (edge, luck, slope), (_, luck2, slope2) = [shards(p.astype(float), size, s + n).T for size, n in (LARGE, SMALL)]
    # A fenda entre elas é fina, torta e some em muitos trechos: inteira em volta de cada face, pareceria couro.
    crack = (1 - smooth(0.0, 0.1, edge + 0.09 * fbm(p, 0.5, s + 2, 3))) * smooth(-0.1, 0.4, fbm(p, 2.4, s + 3, 2))
    d = (0.15 + 0.85 * away) * rough * (0.24 * luck + 1.5 * slope + 0.09 * luck2 + 0.34 * slope2 - 0.1 * crack)
    d += (0.02 + 0.06 * away) * rough * wrap(p, M, height('rock_face_03'), 12, 0.4, 0.13) + 0.02 * rough * wrap(p, M, height('dark_rock'), 6.3, 1.1, 0.57)
    if v['column']:
        edge, joint, luck = grooves(p.astype(float), v['column'], v['seed']).T
        # No meio a parede é chata, e fenda funda nela viraria casco de tartaruga: ali manda a pedra partida.
        side = smooth(2.4, 5.5, np.abs(p[:, 0]))
        d = (0.9 - 0.5 * side) * d + (0.2 + 0.8 * side) * (0.07 * luck - (0.16 * (1 - smooth(0.0, 0.17, edge)) + 0.05 * (1 - smooth(0.0, 0.07, joint))) * (0.4 + 0.6 * away))
    p = (p + M * d[:, None]).astype(np.float32)
    M = mass(normals(p, q), a, 3)
    rough = 0.3 + 0.8 * smooth(-0.3, 0.4, fbm(p, 1.7, s + 5, 3))
    d = 0.016 * rough * wrap(p, M, height('dark_rock', 0.2), 3.1, 2.3, 0.31) + 0.010 * rough * wrap(p, M, height('rock_pitted_mossy', 0.1), 2.1, -0.7, 0.77)
    return dict(p=(p + M * d[:, None]).astype(np.float32), q=q)


def arch(k):
    r = cached(f'rocha-{k}', lambda: sculpt(k))
    return r['p'], r['q']


# ---------------------------------------------------------------- cristais

# De onde a câmera vê os cristais quando o portal enche a tela: é dali que se olha para dentro deles.
EYE = np.array([0, 1.0, 21.0])


@jit
def inside(C, x, y, z):
    """Dentro do cristal `C`, perto da rocha: fogo do ponto e leite da pedra. x, y e z nas medidas dele, com a base em z = 0."""
    R = C[0]
    # Metros acima da rocha em que ele nasce, que não é paralela ao tampo.
    up = (C[1] * x + C[2] * y + C[3] * (z - C[4])) / R
    fire = 2.4 * np.exp(-1.9 * max(up, -0.3)) + 0.24
    for k in range(3):
        a, b, c = x - C[20 + 3 * k], y - C[21 + 3 * k], z - C[22 + 3 * k]
        fire += 4.6 * np.exp(-(a * a + b * b + c * c) / (0.34 * R) ** 2)
    milk = 0.55 + 1.1 * max(0.0, 0.45 + noise(x / (0.55 * R), y / (0.55 * R), z / (0.9 * R), 7 + int(C[5] * 1000)) + 0.5 * noise(x / (0.2 * R), y / (0.2 * R), z / (0.3 * R), 9 + int(C[5] * 1000)))
    return fire, milk, up


@pjit
def through(P, D, N, gem, C, basis):
    """Segue o olhar para dentro de cada cristal, com os reflexos nas faces de trás, e soma a luz que encontra."""
    out = np.empty(len(P), np.float32)
    for i in nb.prange(len(P)):
        c, B = C[gem[i]], basis[gem[i]]
        R, L = c[0], c[6]
        o, d, n = np.zeros(3), np.zeros(3), np.zeros(3)
        for m in range(3):
            for e in range(3):
                o[m] += B[m, e] * (P[i, e] - B[3, e])
                d[m] += B[m, e] * D[i, e]
                n[m] += B[m, e] * N[i, e]
        # Face que o olhar só pega de raspão, ou de costas: conta como se ele entrasse nela de leve.
        cos = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2])
        if cos < 0.12:
            d += n * (-(0.12 - cos))
            d /= np.sqrt((d * d).sum())
            cos = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2])
        eta = 1 / 1.54
        d = d * eta + n * (eta * cos - np.sqrt(max(0.0, 1 - eta * eta * (1 - cos * cos))))
        d /= np.sqrt((d * d).sum())
        o -= n * 1e-4 * R
        light, left = 0.0, 1.0
        for turn in range(5):
            # Por qual das oito faces ele sai: seis lados, a base e o tampo.
            far, hx, hy, hz = 1e9, 0.0, 0.0, 0.0
            for f in range(8):
                if f < 6:
                    fx, fy, fz, w = np.cos(c[7] + f * np.pi / 3), np.sin(c[7] + f * np.pi / 3), 0.0, c[8 + f]
                else:
                    fx, fy, fz, w = 0.0, 0.0, (-1.0 if f == 6 else 1.0), (0.0 if f == 6 else L)
                s = d[0] * fx + d[1] * fy + d[2] * fz
                if s > 1e-6:
                    t = (w - (o[0] * fx + o[1] * fy + o[2] * fz)) / s
                    if t < far:
                        far, hx, hy, hz = max(t, 0.0), fx, fy, fz
            # Duas fraturas lá dentro: lâminas que refletem um pouco e escurecem o que está atrás.
            for f in range(2):
                fx, fy, fz, w = c[30 + 4 * f], c[31 + 4 * f], c[32 + 4 * f], c[33 + 4 * f]
                s = d[0] * fx + d[1] * fy + d[2] * fz
                t = (w - (o[0] * fx + o[1] * fy + (o[2] - 0.5 * L) * fz)) / (s if abs(s) > 1e-4 else 1e-4)
                if 0 < t < far and turn < 2:
                    x, y, z = o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t
                    fire, _, _ = inside(c, x, y, z)
                    leaf = ramp(-0.15, 0.35, noise(x / (0.5 * R), y / (0.5 * R), z / (0.5 * R), 11 + f + int(c[5] * 1000)))
                    light += left * leaf * 0.16 * (0.4 + fire)
                    left *= 1 - 0.38 * leaf
            steps = 14
            step = far / steps
            for m in range(steps):
                x, y, z = o[0] + d[0] * step * (m + 0.5), o[1] + d[1] * step * (m + 0.5), o[2] + d[2] * step * (m + 0.5)
                fire, milk, up = inside(c, x, y, z)
                light += left * fire * milk * 0.5 * step / R
                left *= np.exp(-(0.85 + 0.4 * milk) * step / R)
            o = o + d * far
            up = inside(c, o[0], o[1], o[2])[2]
            s = d[0] * hx + d[1] * hy + d[2] * hz
            w = [B[0, e] * d[0] + B[1, e] * d[1] + B[2, e] * d[2] for e in range(3)]
            if up < 0.02 or left < 0.03:
                # Acabou na rocha em que está cravado, acesa pelo fogo dele.
                light += left * 0.12
                break
            total = 1 - s * s > eta * eta
            back = 1.0 if total else 0.05 + 0.95 * (1 - s) ** 5
            # O que sai por uma face de trás mostra o céu, mais claro no alto e muito mais do lado do sol.
            sky = 0.07 + 0.20 * max(0.0, w[1]) + 1.3 * max(0.0, w[0] * SUN[0] + w[1] * SUN[1] + w[2] * SUN[2]) ** 6
            light += left * (1 - back) * sky
            left *= back * 0.96
            d[0], d[1], d[2] = d[0] - 2 * s * hx, d[1] - 2 * s * hy, d[2] - 2 * s * hz
        out[i] = 1 - np.exp(-0.95 * c[19] * light)
    return out


def gems(k, p, q):
    """
    Os cristais de um portal: colunas de seis lados e tampo chato, com as quinas chanfradas. Na cor do vértice, o azul zero diz
    que é cristal, e o alfa, que é quina: src/worlds/saturno/gates.ts a acende.
    """
    v, r = ARCHES[k], np.random.default_rng(900 + k)
    rock, tree, N, win = scene(p, q), cKDTree(p), normals(p, q), np.array(v['win'], float)
    P, NN, Q, UV, CH, COL, FAR, FINE, OF = [], [], [], [], [], [], [], [], []
    C, basis, taken = [], [], []

    def plant(x, y, R, high, spin, fire, lean):
        h = hit(rock, np.array([[x, y, 30.0]]), np.array([[0, 0, -1.0]]))
        if h['primID'][0] < 0:
            return
        at = np.array([x, y, 30 - h['tfar'][0]])
        M = unit(N[tree.query_ball_point(at, max(0.35, 0.8 * R))].mean(0).astype(float)[None])[0]
        # O tampo olha para fora da rocha e um pouco para quem vem.
        A = unit((0.85 * M + [0, 0.16, 0.62] + lean * r.normal(size=3))[None])[0]
        U = unit(np.cross([0.0, 1, 0] if abs(A[1]) < 0.9 else [1.0, 0, 0], A)[None])[0]
        V, deep, H = np.cross(A, U), R * (0.55 + 0.8 * np.sqrt(max(0, 1 - (A @ M) ** 2))), R * high
        base, L, a = at - A * deep, deep + H, R * 0.866
        # Lados um pouco desiguais, como num cristal de verdade, mas sempre a 120 graus.
        apo, turn_ = a * (1 + 0.1 * r.uniform(-1, 1, 6)), np.radians(spin)
        dirs = np.array([[np.cos(turn_ + i * np.pi / 3), np.sin(turn_ + i * np.pi / 3)] for i in range(6)])

        def ring(inset):
            """Os seis cantos: o `i` fica entre o lado `i` e o seguinte."""
            w = apo - inset
            n = np.roll(w, -1)
            return dirs * ((w - 0.5 * n) * 4 / 3)[:, None] + np.roll(dirs, -1, 0) * ((n - 0.5 * w) * 4 / 3)[:, None]

        world = lambda c, z: base + c[0] * U + c[1] * V + z * A
        edge, out = ring(0), ring(0.11 * R)
        corners = np.array([world(c, z) for c in edge for z in (deep, L)])
        g = np.array([window(c[0], c[1], win) for c in corners])
        lane = np.abs(corners[:, 0]) < 2.9
        if (g[np.abs(corners[:, 2]) < 6] < 0.10).any() or (lane & (np.abs(corners[:, 1]) < 4.2) & (corners[:, 2] > 2.68)).any() or corners[:, 2].max() > 9:
            return
        if any(np.linalg.norm(at - b) < 0.66 * (R + c) for b, c in taken):
            return
        taken.append((at, R))
        me, weight = len(C), 1.6 if R > 0.55 else 1.35

        def face(points, flat, uv, kind, fine):
            first, pts = sum(map(len, P)), np.array(points)
            n = unit(np.cross(pts[1] - pts[0], pts[2] - pts[0])[None])
            tri = [[first, first + i, first + i + 1] for i in range(1, len(pts) - 1)]
            P.append(pts), NN.append(np.repeat(n, len(pts), 0)), Q.extend(tri), UV.append(np.array(uv) * weight), CH.extend([kind] * len(pts))
            COL.append(np.tile([luck, fire, 0, fine], (len(pts), 1))), FAR.append(np.array(flat)), FINE.extend([fine] * len(tri)), OF.extend([me] * len(tri))

        luck, lid = r.random(), me * 7 + 6
        # Nos pequenos não se veriam as quinas.
        big, bevel = R > 0.42, 0.11 * R
        cut = 0.055 * R * big
        t = np.array([unit((edge[i] - edge[i - 1])[None])[0] for i in range(6)])
        for i in range(6):
            a0, a1, n = edge[i - 1], edge[i], (i + 1) % 6
            l0, l1, wide = a0 + t[i] * cut, a1 - t[i] * cut, np.linalg.norm(a1 - a0)
            r0 = a1 + t[n] * cut
            top = L - bevel
            # Um lado, e a quina que o separa do seguinte.
            face([world(l0, 0), world(l1, 0), world(l1, top), world(l0, top)], [world(a0, 0), world(a1, 0), world(a1, L), world(a0, L)], [(cut, 0), (wide - cut, 0), (wide - cut, top), (cut, top)], me * 7 + i, False)
            e = wide - cut + np.linalg.norm(r0 - l1)
            if big:
                face([world(l1, 0), world(r0, 0), world(r0, top), world(l1, top)], [world(a1, 0)] * 2 + [world(a1, L)] * 2, [(wide - cut, 0), (e, 0), (e, top), (wide - cut, top)], me * 7 + i, True)
            # O chanfro vai no recorte do tampo.
            o0, o1 = out[i - 1], out[i]
            if big:
                face([world(l1, top), world(r0, top), world(o1, L)], [world(a1, L)] * 3, [l1, r0, o1], lid, True)
            face([world(l0, top), world(l1, top), world(o1, L), world(o0, L)], [world(a0, L), world(a1, L), world(a1, L), world(a0, L)], [l0, l1, o1, o0], lid, True)
        face([world(c, L) for c in out], [world(c, L) for c in edge], list(out), lid, False)
        # Três focos no fundo, do lado em que a rocha está mais perto, e duas fraturas.
        m = np.array([M @ U, M @ V, M @ A])
        low = -m[:2] / (np.linalg.norm(m[:2]) + 1e-6)
        spots = [[*(low * a * r.uniform(0.25, 0.8) + r.normal(size=2) * 0.28 * a), deep + R * r.uniform(-0.1, 0.25)] for _ in range(3)]
        cracks = [[*unit(r.normal(size=3)[None])[0], r.uniform(-0.3, 0.3) * R] for _ in range(2)]
        C.append([R, *m, deep, r.random(), L, turn_, *apo, 0, 0, 0, 0, 0, fire, *np.ravel(spots), 0, *np.ravel(cracks)])
        basis.append([U, V, A, base])

    for x, y, R, high, spin, fire in v['gems']:
        plant(x, y, R, high, spin, fire, 0.05)
    first = len(taken)
    for i in range(4000):
        if len(taken) >= first + SEEDS:
            break
        at, R = taken[r.integers(first)]
        a, far = r.uniform(0, 2 * np.pi), (R + 0.3) * r.uniform(0.9, 1.9)
        size = 0.25 + 0.4 * r.random() ** 2
        # Uns poucos pequenos estão apagados: são eles que fazem os acesos brilharem.
        plant(at[0] + np.cos(a) * far, at[1] + np.sin(a) * far, size, r.uniform(0.7, 1.5), r.uniform(0, 60), 0.4 if r.random() < 0.25 else r.uniform(0.6, 1), 0.28)
    P, NN, UV, COL, FAR = (np.vstack(x) for x in (P, NN, UV, COL, FAR))
    Q, CH, FINE, OF = np.array(Q, np.int32), np.array(CH), np.array(FINE), np.array(OF)
    C, basis = np.array(C), np.array(basis)
    # Face que nenhuma câmera alcança não vai para a folha.
    del rock, tree
    both, seen_ = scene(p, q, Gems(P, NN, Q, UV, CH, COL, FAR, FINE, None, None)), np.zeros(len(Q), bool)
    c, n = P[Q], NN[Q[:, 0]]
    for cam in np.array(NEAR_CAMS, float):
        for w in ([1, 1, 1], [8, 1, 1], [1, 8, 1], [1, 1, 8]):
            s = np.einsum('k,nkj->nj', np.array(w) / sum(w), c)
            d = unit(cam - s)
            m = np.flatnonzero(((d * n).sum(1) > 0) & ~seen_)
            seen_[m] |= free(both, s[m] + n[m] * 0.02, d[m])
    # As duas metades de um lado vão juntas.
    whole = np.zeros(len(P), bool)
    whole[Q[seen_]] = True
    keep = whole[Q].sum(1) >= 2
    Q, FINE, OF = Q[keep], FINE[keep], OF[keep]
    u, back = np.unique(Q, return_inverse=True)
    log('cristais', k, len(C), 'triângulos', len(Q))

    def look(X, Y, t):
        return through(X.astype(float), unit(X - EYE).astype(float), Y.astype(float), OF[t], C, basis)

    return Gems(P[u].astype(np.float32), NN[u].astype(np.float32), back.reshape(-1, 3).astype(np.int32), UV[u], np.unique(CH[u], return_inverse=True)[1].ravel(),
                np.clip(COL[u] * 255 + 0.5, 0, 255).astype(np.uint8), FAR[u].astype(np.float32), FINE, (1.6 * C[OF, 19] ** 2).astype(np.float32), look)


# ---------------------------------------------------------------- cor


def albedo(P, M, N, hollow, k):
    """Claridade da rocha em cada ponto. Não há pó."""
    s, mid = k * 100, fbm(P, 1.5, k * 100 + 40, 3)
    a = 0.26 * fbm(P, 7, s + 30, 3) + 0.14 * mid + 0.10 * wrap(P, M, tone('dark_rock'), 2.8, 2.3, 0.31) + 0.14 * wrap(P, M, tone('rock_face_03'), 12, 0.4, 0.13)
    a += 0.45 * shards(P.astype(float), SMALL[0], s + SMALL[1])[:, 1]
    # Fundo de fenda é quase preto; quina gasta é clara.
    a = ROCK * np.exp(a) * (1 - 0.6 * smooth(0, 1, hollow)) * (1 + 0.45 * smooth(0.15, 0.9, -hollow))
    # A beirada do vão é escura: do outro lado o ar é sempre claro.
    a *= 1 - 0.3 * (1 - smooth(0.1, 1.1, rim(P.astype(float), np.array(ARCHES[k]['win'], float)) + 0.5 * mid))
    return a, np.zeros(len(P), np.float32)


def tint(P, d, k):
    """Parda, com manchas mais cinzentas e outras de ferrugem."""
    w, r = fbm(P, 6, k * 100 + 70, 3)[:, None], smooth(0.05, 0.55, fbm(P, 2.6, k * 100 + 80, 4))[:, None]
    c = np.array([1.06, 0.98, 0.9]) + w * [0.02, 0.02, 0.06]
    return c * (1 - 0.5 * r) + c * [1.2, 0.95, 0.72] * 0.5 * r


def grain(size):
    """Ladrilho de rocha vulcânica escaneada para a câmera de perto: RG = inclinação, B = claridade."""
    # Já é mais miúdo do que a câmera chega a ver: o que sobra de memória fica para a folha.
    size = min(size, 768)
    fit = lambda a: cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)

    def slope(name):
        n = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'nor.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 * 2 - 1
        n = fit(n)
        s = -n[..., :2] / np.maximum(n[..., 2:], 0.2) * [1, -1]
        return s - gaussian_filter(s, (0.06 * size, 0.06 * size, 0), mode='wrap')

    s = 0.9 * slope('rock_face_03') + 0.4 * slope('rock_pitted_mossy')
    # Furo é escuro e quina é clara: a altura entra na claridade.
    t = sum(0.5 * fit(tone(name, 0.06)) + 0.45 * fit(height(name, 0.03)) for name in ('rock_face_03', 'rock_pitted_mossy'))
    return (np.clip(np.dstack([s * 0.5, t * 0.15]) + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


# ---------------------------------------------------------------- beirada do vão

# A câmera passa a um metro dela. Arestas mais compridas que isto, em metros, apareceriam como riscos retos contra o céu.
LIP = 0.34


def outline(p, n):
    """Os pontos do contorno que se vê do vão: perto da janela deste portal e de lado para a câmera."""
    near = [np.abs(rim(p.astype(float), np.array(v['win'], float))) for v in ARCHES]
    # A janela certa é a que tem mais pedra encostada na beirada do caminho da nave.
    lane = np.abs(p[:, 0]) < 2.1
    best = near[int(np.argmax([(d[lane] < 0.12).sum() for d in near]))]
    return (best < 1.4) & (np.abs(n[:, 2]) < 0.6) & (p[:, 2] > -2.2) & (p[:, 2] < 3.4)


def refine_all(p, q, dense, most):
    """Como `refine`, de formacoes.py, mas na volta inteira do vão: parte as arestas compridas e encosta os pontos novos na pedra."""
    tree = cKDTree(dense)
    for _ in range(4):
        e, at = np.unique(np.sort(np.vstack([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 0]]]), 1), axis=0, return_inverse=True)
        side = outline(p, normals(p, q))
        cut = np.flatnonzero(side[e].all(1) & (np.linalg.norm(p[e[:, 0]] - p[e[:, 1]], axis=1) > most))
        if not len(cut):
            break
        new = np.full(len(e), -1)
        new[cut] = len(p) + np.arange(len(cut))
        p, m, out = np.vstack([p, dense[tree.query((p[e[cut, 0]] + p[e[cut, 1]]) / 2)[1]]]), new[at.reshape(3, -1)].T, []
        for t, h in zip(q, m):
            k = (h >= 0).sum()
            turn = {1: h.argmax(), 2: h.argmin() + 1}.get(k, 0)
            (a, b, c), (u, v, w) = np.roll(t, -turn), np.roll(h, -turn)
            out += [[(a, b, c)], [(a, u, c), (u, b, c)], [(u, b, v), (a, u, v), (a, v, c)], [(a, u, w), (u, b, v), (w, v, c), (u, v, w)]][k]
        q = np.array(out, np.int32)
    log('beirada', len(q))
    return p, q


def spread(p, at, gap):
    """Dos pontos marcados, só os que ficam a `gap` metros um do outro."""
    out = np.zeros(len(p), bool)
    for i in np.flatnonzero(at):
        out[i] = not len(p[out]) or ((p[out] - p[i]) ** 2).sum(1).min() > gap * gap
    return out


def reduce_lip(p, q, tris, far, rim=False, hold=None):
    """
    Como `reduce`, de formacoes.py. Com a beirada tão partida, no nível 0 os pontos que ela prende levariam um quarto da conta: ficam
    só alguns, e também os da frente da rocha logo acima e abaixo do vão, que é onde a nave bate.
    """
    if hold is None and not far and tris == NEAR[0][0]:
        (x, y), z = np.abs(p[:, :2]).T, p[:, 2]
        hold = spread(p, (x < 2.1) & (abs(y - 2.7) < 0.35) & (abs(z) < 2), 0.5) | spread(p, (x < 2.3) & (abs(y - 3.7) < 0.6) & (z > 1.5), 0.7)
        for k in range(-2, 3):
            ridge = np.flatnonzero(abs(p[:, 0] - k) < 0.5)
            hold[ridge[p[ridge, 1].argmax()]] = True
    return reduce(p, q, tris, far, rim, hold)


def big(p, q, least):
    """Os triângulos dos cristais de `least` metros para cima, de canto a canto."""
    weld = np.unique(np.round(p, 3), axis=0, return_inverse=True)[1].ravel()
    of = links(weld.max() + 1, weld[q])
    which = np.unique(connected_components(of, False)[1][weld[q[:, 0]]], return_inverse=True)[1]
    size = [np.linalg.norm(np.ptp(p[q[which == k]].reshape(-1, 3), 0)) for k in range(which.max() + 1)]
    return np.array(size)[which] > least


def deep(data, k, tier, far, mesh):
    """
    Junta os cristais, e os pés vão mais um metro para baixo: abertos assim, na beirada de dentro eles acabariam antes do mar. De longe,
    no nível 0, os cristais miúdos são um ponto na tela e um terço do peso deles: ficam de fora.
    """
    if far and not tier:
        q, fine = data[f'g{k}-q'], data[f'g{k}-fine']
        keep = np.zeros(len(q), bool)
        keep[~fine] = big(data[f'g{k}-far'], q[~fine], 1.8)
        data = dict(data, **{f'g{k}-q': q[keep], f'g{k}-fine': fine[keep]})
    p, *rest = studded(data, k, tier, far, mesh)
    return p - [0, 1, 0] * smooth(12.9, 15, -p[:, 1])[:, None], *rest


# No lugar das de lá, que servem a portais de outro feitio.
formacoes.refine, formacoes.reduce, formacoes.studded = refine_all, reduce_lip, deep


if __name__ == '__main__':
    download(ROCKS, MAPS)
    # Nos níveis 1 e 2 o recorte do vão, rente à câmera, pede mais. No 0, com menos que isto a próxima avança no caminho da nave.
    NEAR.update({2: (22000, 0), 1: (9500, 0), 0: (3500, 0)})
    make(World('saturno', len(ARCHES), arch, 0, None, albedo, tint, grain, ground=GROUND, rock=ROCK, sky=SKY, full=SKY, soft=12, far={2: (1650, 0), 1: (1650, 0), 0: (900, 0)}, sheets={2: (3968, 6), 1: (2496, 8), 0: (1024, 6)}, sealed=True, gems=gems, lip=LIP))
