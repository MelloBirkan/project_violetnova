"""Esculpe os portais de gelo de Netuno e assa neles o sol, a sombra e a luz que atravessa o gelo, em public/mundos/netuno.

    python scripts/netuno-portais.py <pasta de trabalho>

Leva uns 15 minutos. As ferramentas, e o que é preciso instalar, estão em formacoes.py.
"""
import zipfile

import formacoes
from formacoes import *

# Claridade do que há em volta, do gelo e a luz do céu em relação ao sol. Aqui quase tudo vem do clarão do horizonte.
GROUND, ICE, SKY = 0.10, 0.10, 0.34
# Metros de gelo que deixam passar um terço da luz azul-piscina.
CLEAR = 1.0
# Gelo escaneado (ambientCG, CC0): as rachaduras e as bolhas vêm daqui.
SCANS = ('Ice003', 'Ice004')

# big: os blocos que fazem a silhueta: centro (x, y, z), meia-medida (x, y, z) e quanto cada um tomba no plano da tela, em graus.
# win: os cantos do vão, da esquerda embaixo no sentido do relógio. Gelo racha em planos: um vão redondo pareceria um cano.
# bay: um pedaço que caiu ao lado do vão e se abriu para dentro dele, longe do caminho da nave. É o que dá a cada portal uma janela só dele.
# small: quantos blocos menores se encaixam em volta de cada grande.
ARCHES = [
    # Paredão de pé largo, em degraus, que some no alto da tela: o do alvo.
    dict(seed=4, win=[(-5.7, -2.7), (-6.2, -1.2), (-4.7, 1.6), (-3.1, 2.7), (3.1, 2.7), (4.9, 1.7), (5.9, -0.6), (5.5, -2.7)],
         bay=[(-7.2, -1.0), (-6.7, 3.3), (-5.0, 5.3), (-3.6, 4.2), (-2.9, 2.2), (-2.9, -1.0)], small=5, big=[
        (-12.6, -9.5, 1.6, 5.2, 7.6, 4.4, -13), (-10.6, 0.5, 0.6, 4.0, 6.2, 3.5, -11), (-7.4, 9.0, 0.1, 4.2, 5.6, 2.9, -12),
        (-0.6, 11.0, 0.0, 5.6, 7.6, 2.3, 4), (6.6, 8.4, 0.2, 3.9, 6.0, 2.8, 13), (10.0, -0.5, 0.8, 4.0, 6.4, 3.5, 12),
        (13.2, -9.8, 1.8, 5.4, 7.2, 4.6, 14), (-17.6, -12.0, 1.0, 3.0, 4.6, 3.2, -7), (18.0, -12.6, 1.0, 3.0, 4.2, 3.2, 9),
        (-6.2, -8.0, 0.5, 3.4, 5.4, 2.6, -9), (6.4, -8.6, 0.4, 3.6, 5.4, 2.4, 11)]),
    # Vela: duas lâminas enormes à esquerda e, apoiadas nelas, lajes que descem em diagonal até um ombro baixo.
    dict(seed=12, win=[(-6.7, -2.7), (-6.5, -1.7), (-3.5, 2.7), (4.1, 2.7), (7.1, -0.3), (6.7, -1.6), (3.5, -2.7)], small=4, big=[
        (-10.4, 5.5, 0.1, 2.9, 15.2, 2.6, -21), (-13.4, 0.5, 0.9, 3.4, 11.5, 2.9, -12), (-17.0, -3.5, -0.3, 2.6, 11.0, 2.4, -21), (-14.4, -10.0, 1.9, 5.6, 7.0, 4.5, -8),
        (-1.2, 9.2, -0.1, 6.0, 5.4, 2.2, -27), (5.2, 8.2, 0.3, 5.2, 4.2, 2.6, 17), (10.2, -1.0, 0.8, 3.5, 7.6, 3.3, 9), (13.8, -10.0, 1.7, 5.0, 6.6, 4.3, 13), (7.4, 4.4, 1.0, 3.0, 3.4, 2.6, -24),
        (-5.6, -8.6, 0.3, 3.6, 5.6, 2.4, 12), (6.6, -8.3, 0.6, 3.4, 5.3, 2.6, 7)]),
    # Dólmen: duas lajes pesadas deitadas sobre dois pés desiguais, com a ponta no ar.
    dict(seed=27, win=[(-6.1, -2.7), (-6.3, 1.7), (-5.2, 2.7), (3.2, 2.7), (5.4, 2.0), (5.9, -0.4), (4.8, -2.7)],
         bay=[(3.1, -2.3), (3.2, 0.6), (6.6, 1.5), (7.3, -2.2), (6.3, -4.8), (4.2, -4.5)], small=4, big=[
        (-10.7, -4.5, 0.7, 3.3, 10.5, 3.1, -4), (11.2, -5.0, 1.2, 4.5, 10.5, 3.9, 6), (0.2, 5.6, 0.2, 14.2, 2.7, 2.7, 3),
        (3.0, 10.4, -0.1, 12.0, 3.0, 2.2, -4), (-13.4, -11.0, 1.6, 5.2, 5.4, 4.0, -12), (14.6, -11.6, 2.0, 5.8, 5.2, 4.7, 10), (-6.6, 12.8, 0.1, 2.6, 2.2, 1.9, -16),
        (-6.0, -8.4, 0.5, 3.6, 5.3, 2.6, 5), (6.4, -8.2, 0.3, 3.6, 5.6, 2.3, -10)]),
    # Lâminas em leque: um arco mais leve, para vãos do meio para cima.
    dict(seed=35, win=[(-3.2, -2.7), (-7.3, 0.5), (-6.7, 1.5), (-3.0, 2.7), (3.1, 2.7), (6.9, -0.7), (6.7, -1.7), (4.2, -2.7)], small=3, big=[
        (0.0, 5.6, 0.0, 5.6, 2.9, 2.2, 4), (-7.4, 3.9, 0.2, 3.9, 3.6, 2.5, 34), (7.4, 3.6, 0.3, 3.8, 3.4, 2.5, -31),
        (-7.4, 6.6, -0.3, 2.0, 7.2, 1.7, 9), (-10.4, 4.6, 0.4, 2.4, 9.4, 2.1, 20), (-13.4, 0.4, 0.9, 2.5, 9.6, 2.3, 32), (-15.8, -6.0, 1.2, 2.6, 8.6, 2.6, 41),
        (8.6, 5.4, 0.0, 2.1, 7.0, 1.8, -14), (12.0, 1.4, 0.8, 2.5, 8.8, 2.3, -29), (-11.2, -6.5, 1.0, 3.5, 8.6, 3.3, -6), (11.6, -6.5, 1.1, 3.7, 8.6, 3.5, 8),
        (-14.6, -12.0, 1.6, 4.8, 4.6, 4.0, -14), (15.0, -12.4, 1.8, 4.8, 4.4, 4.2, 13), (-6.2, -8.8, 0.4, 3.5, 5.4, 2.5, -7), (6.2, -8.4, 0.4, 3.3, 5.4, 2.4, 10)]),
]
FACETS = 10


def spun(a, b, c):
    """Giro em volta de z, x e y, em radianos."""
    return np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]]) @ np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]]) @ np.array([[np.cos(c), 0, np.sin(c)], [0, 1, 0], [-np.sin(c), 0, np.cos(c)]])


def quarry(v):
    """Os blocos de um portal: para cada um, as faces (normal e distância da origem) e a esfera que o contém."""
    r = np.random.default_rng(v['seed'])
    planes, balls = [], []

    def put(at, half, R):
        n = np.vstack([np.eye(3), -np.eye(3)])
        d = np.r_[half, half]
        # Nenhuma face sai no esquadro, e quatro cantos foram cortados por onde o gelo quebrou. Lâmina comprida afina para a ponta.
        n = unit(n + r.normal(0, 0.15, (6, 3)) + 0.2 * (half[1] > 3 * half[0]) * np.array([[0, 1, 0]] * 6) * np.abs(n[:, :1]))
        corner = np.array([[1 if (i >> b) & 1 else -1 for b in range(3)] for i in r.permutation(8)[: FACETS - 6]], float)
        m = unit(corner / half * half.min() * r.uniform(0.35, 1.3, (len(corner), 3)))
        cut = (m * corner * half).sum(1) * r.uniform(0.62, 0.86, len(corner))
        if half[1] > half[0] and at[1] + half[1] > 12:
            # Contra o céu, o bloco alto termina em bico, partido em diagonal: de topo reto, pareceria serrado.
            tip = half[0] * (0.32 if half[1] > 3 * half[0] else 1)
            m[:2] = unit([[2.4 / tip, 1, 0.3], [-1.4 / tip, 1, -0.2]])
            cut[:2] = half[1] * m[:2, 1] * [0.86, 0.9]
        n, d = np.vstack([n, m]) @ R.T, np.r_[d, cut]
        planes.append(np.c_[n, d + n @ at])
        balls.append([*at, np.linalg.norm(half)])

    for x, y, z, a, b, c, roll in v['big']:
        at, half = np.array([x, y, z], float), np.array([a, b, c], float)
        R = spun(np.radians(roll), r.normal(0, 0.08), r.normal(0, 0.14))
        put(at, half, R)
        for _ in range(v['small']):
            # Os menores nascem na frente e nos lados do grande, tombados quase como ele: a mesma fratura partiu todos.
            # Na ponta de uma lâmina comprida, um bloco pareceria boiar.
            u = np.array([r.uniform(-1, 1), r.uniform(-1, 0.3 if b > 2 * a else 0.75), r.uniform(0.15, 1)])
            u /= np.abs(u[[0, 2]]).max()
            spot, size = at + R @ (u * half * 0.86), r.uniform(0.22, 0.55) * np.array([1, r.uniform(0.9, 1.5), 1]) * (half * half.min()) ** 0.5
            # No caminho da nave manda a parede lisa.
            if abs(spot[0]) - size[0] < 3.2 and -9 < spot[1] < 8:
                continue
            put(spot, size, R @ spun(r.normal(0, 0.2), r.normal(0, 0.2), r.normal(0, 0.25)))
    return np.array(planes), np.array(balls)


def breach(v):
    """As faces do vão: normal no plano da tela, distância do meio, quanto cada uma se abre para a câmera, por metro, e se é do `bay`. Só as que
    batem, a de cima e a de baixo, saem retas."""
    r, out = np.random.default_rng(v['seed'] + 9), []
    for i, p in enumerate(np.array(v[name], float) for name in ('win', 'bay') if name in v):
        e = np.roll(p, -1, 0) - p
        n = np.c_[-e[:, 1], e[:, 0]] / np.linalg.norm(e, axis=1)[:, None]
        out.append(np.c_[n, (n * p).sum(1), np.where(np.abs(n[:, 1]) > 0.999, 0, r.uniform(0.1, 0.5, len(p))), np.full(len(p), i)])
    return np.vstack(out)


@jit
def hole(x, y, z, win):
    """Metros até a parede do vão: negativo no ar."""
    d, bay = -1e3, -1e3
    for w in win:
        f = w[0] * x + w[1] * y - w[2] - w[3] * (z + 2)
        if w[4]:
            bay = max(bay, f)
        else:
            d = max(d, f)
    return d if bay == -1e3 else min(d, bay)


@pjit
def lip(P, win):
    o = np.empty(len(P))
    for i in nb.prange(len(P)):
        o[i] = abs(hole(P[i, 0], P[i, 1], P[i, 2], win))
    return o


@jit
def stack(x, y, z, planes, balls):
    """O bloco em que o ponto está, ou o mais perto: distância, número e distância até o segundo."""
    best, second, who = 1e3, 1e3, 0
    for i in range(len(planes)):
        b = balls[i]
        if np.sqrt((x - b[0]) ** 2 + (y - b[1]) ** 2 + (z - b[2]) ** 2) - b[3] > second:
            continue
        f = -1e3
        for p in planes[i]:
            f = max(f, p[0] * x + p[1] * y + p[2] * z - p[3])
        if f < best:
            best, second, who = f, best, i
        elif f < second:
            second = f
    return best, who, second


def fractures(v):
    """Por onde rachou a parede em que a nave bate, em cima e embaixo do vão: retas no plano da tela e, do lado de lá de cada uma, quanto
    a face avança e quanto se inclina."""
    r = np.random.default_rng(v['seed'] + 5)
    out = np.empty((2, 6, 5))
    for row, y in zip(out, (6.0, -6.4)):
        sign = r.choice([-1, 1])
        for i, x in enumerate((-5.0, -2.7, 0.3, 2.6, 5.1, 0.0)):
            a = np.radians(r.normal(0, 17) + 90 * (i == 5))
            at = np.array([x + r.normal(0, 0.5), y + r.normal(0, 0.5)])
            # Os degraus vão e voltam, senão a parede viraria escada.
            row[i] = np.cos(a), np.sin(a), at @ [np.cos(a), np.sin(a)], sign * (-1) ** i * r.uniform(0.16, 0.5), r.normal(0, 0.07)
    return out


@jit
def front(x, y, cracks):
    d = 0.0
    for c in cracks[0 if y > 0 else 1]:
        s = c[0] * x + c[1] * y - c[2]
        d += c[3] * (ramp(0.0, 0.12, s) - 0.5) + c[4] * max(0.0, s)
    return d


@pjit
def field(xs, ys, zs, planes, balls, cracks, tilt, win, seed):
    """A pilha de blocos, com a parede do caminho da nave na profundidade que bate, e o vão."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        x = xs[i]
        side = ramp(2.4, 5.5, abs(x))
        for j in range(len(ys)):
            y = ys[j]
            for k in range(len(zs)):
                z = zs[k]
                # As faces empenam de leve: plano de régua parece plástico.
                wx, wy, wz = [t + (0.05 + 0.08 * side) * noise(x / 2.9, y / 2.9, z / 2.9, seed + n) for n, t in ((0, x), (1, y), (2, z))]
                f = stack(wx, wy, wz, planes, balls)[0]
                # Em volta do vão, no meio, a parede fica onde a batida é; para os lados e para longe dele, avança e recua à vontade.
                high = max(0.0, abs(y) - 4.2)
                most = 0.3 + 1.1 * side + 0.3 * high
                face = 2.0 + min(max(front(x, y, cracks), -most), most) - (0.1 * high if y > 0 else -0.2 * high)
                f = min(f, max(z - face, -2.0 - z, abs(x) - 7.4, y - 8.4 - tilt * x, -14.6 - y))
                f = smax(f, max(z - (2.45 + 6 * side + 0.35 * high), z - 8.8, abs(x) - 24.4, y - 20.4), 0.2)
                # Nos lados a beirada do vão é roída; no caminho da nave é a que bate.
                a, b = [t + side * 0.35 * noise(x / 2.3, y / 2.3, z / 2.3, seed + n) for n, t in ((7, x), (9, y - 0.06))]
                o[i, j, k] = smax(f, -hole(a, b, z, win), 0.1 + 0.08 * side)
    return o


@jit
def blocks(x, y, z, size, seed):
    """Lasca em que o ponto está: metros até a beirada, o número e o centro dela."""
    x, y, z = x / size, y / size, z / size
    i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    best, bi, bj, bk, bx, by, bz = 1e9, 0, 0, 0, 0.0, 0.0, 0.0
    for a in range(i - 1, i + 2):
        for b in range(j - 1, j + 2):
            for c in range(k - 1, k + 2):
                u, v, w = [t + 0.5 + 0.8 * (cell(a, b, c, seed + n) - 0.5) for n, t in ((0, a), (1, b), (2, c))]
                d = (u - x) ** 2 + (v - y) ** 2 + (w - z) ** 2
                if d < best:
                    best, bi, bj, bk, bx, by, bz = d, a, b, c, u, v, w
    return bi, bj, bk, bx * size, by * size, bz * size


@pjit
def shards(P, size, seed):
    """Lascas: a sorte de cada uma e a rampa da face dela."""
    o = np.empty((len(P), 2), np.float32)
    for i in nb.prange(len(P)):
        x, y, z = P[i]
        u, v, w, cx, cy, cz = blocks(x, y, z, size, seed + 8)
        o[i, 0] = cell(u, v, w, seed + 12) - 0.5
        o[i, 1] = ((x - cx) * (cell(u, v, w, seed + 13) - 0.5) + (y - cy) * (cell(u, v, w, seed + 14) - 0.5) + (z - cz) * (cell(u, v, w, seed + 15) - 0.5)) / size
    return o


@pjit
def seams(P, planes, balls):
    """Por ponto: metros até a rachadura entre dois blocos, e dois sorteios do bloco."""
    o = np.empty((len(P), 3), np.float32)
    for i in nb.prange(len(P)):
        f, who, second = stack(P[i, 0], P[i, 1], P[i, 2], planes, balls)
        o[i] = second - f, cell(who, 1, 2, 50), cell(who, 3, 4, 51)
    return o


def arch(k):
    """Malha densa de um portal, com uns 6 cm entre vértices."""
    return sculpt(k, 0.14)


def sculpt(k, h):
    v, s = ARCHES[k], k * 100
    planes, balls = quarry(v)
    axes = np.arange(-25, 25, h), np.arange(-13, 21, h), np.arange(-3.6, 9.6, h)
    p, q = skin(field(*axes, planes, balls, fractures(v), 0.24 if k % 2 else -0.24, breach(v), s), axes, (0.16, 0.09))
    a = links(len(p), q)
    M = mass(normals(p, q), a, 6)
    away = np.maximum(smooth(2.4, 5, np.abs(p[:, 0])), smooth(3.8, 6, np.abs(p[:, 1])))
    # Há faces inteiras, lisas, e outras todas lascadas: o olho precisa das duas.
    rough = smooth(-0.1, 0.5, fbm(p, 4.5, s + 1, 3))
    # As paredes do vão são sempre lascadas, fora do caminho da nave.
    rough = np.maximum(rough, smooth(1.4, 0.3, lip(p.astype(float), breach(v))) * smooth(2.6, 4.6, np.abs(p[:, 0])))
    (luck, slope), (luck2, slope2) = [shards(p.astype(float), size, s + n).T for size, n in ((2.1, 70), (0.7, 90))]
    d = (0.2 + 0.8 * away) * ((0.1 + 0.9 * rough) * (0.14 * luck + 0.75 * slope) + rough * (0.03 * luck2 + 0.17 * slope2))
    # Quina viva lasca primeiro.
    edge = np.einsum('ni,ni->n', p - blur(a, p, 10), M) / 0.05
    d -= away * 0.08 * smooth(0.1, 1.2, edge) * smooth(-0.1, 0.5, fbm(p, 0.8, s + 7, 3))
    # O vento e a luz roem o gelo em conchas rasas.
    d += 0.018 * fbm(p * [1, 1.6, 1], 1.1, s + 3, 2) + (0.004 + 0.016 * rough) * fbm(p, 0.32, s + 5, 3)
    return (p + M * d[:, None]).astype(np.float32), q


def through(k):
    """Luz que atravessa o gelo até cada ponto da malha densa, de 0 a 1: para dentro saem raios, e o que cada um acha do outro lado perde força no caminho."""
    D = np.load(WORK / 'etapas' / f'densa-{k}.npz')
    p, q, N, S = D['p'], D['q'], D['N'], D['light'].mean(1)
    sc, rng, out, turns = scene(p, q), np.random.default_rng(k), np.zeros(len(p), np.float32), 28
    X = unit(np.cross(N, np.where(np.abs(N[:, :1]) > 0.7, [[0, 1, 0]], [[1, 0, 0]])))
    Y = np.cross(N, X)
    for i in range(turns):
        # Ao entrar, a luz se dobra para dentro: o gelo só vê o lado de fora por um cone.
        r = np.sqrt((i + rng.random(len(p))) / turns) / 1.18
        a = 2 * np.pi * ((i * 0.618034 + rng.random(len(p)) * 0.9) % 1)
        way = X * (r * np.cos(a))[:, None] + Y * (r * np.sin(a))[:, None] - N * np.sqrt(1 - r * r)[:, None]
        h = hit(sc, p - N * 0.04, way)
        t = h['primID']
        m = t >= 0
        # As costas do maciço são abertas: por elas entra o clarão do horizonte, que está lá na frente.
        back = (p[:, 2] + 3.4) / np.maximum(-way[:, 2], 0.05)
        glow = 0.25 + 0.75 * np.maximum(-way[:, 2], 0) * np.exp(-((way[:, 1]) / 0.45) ** 2)
        glow[m] = 0.3 + 0.7 * mixed(S, q, t[m], np.c_[h['u'][m], h['v'][m]])
        out += np.exp(-np.where(m, h['tfar'], back) / CLEAR) * glow
    return dict(t=blur(links(len(p), q), out / turns, 3).astype(np.float32))


_through = {}


def albedo(P, M, N, hollow, k):
    """Onde um mundo de pedra guarda a claridade, aqui vai a luz que atravessa o gelo. E quanto de neve e de geada há ali."""
    s, v = k * 100, ARCHES[k]
    if k not in _through:
        _through.clear()
        _through[k] = cKDTree(np.load(WORK / 'etapas' / f'densa-{k}.npz')['p']), cached(f'luz-{k}', lambda: through(k))['t']
    tree, light = _through[k]
    t = light[tree.query(P, workers=2)[1]]
    P = P.astype(np.float32)
    edge, milk, _ = seams(P, *quarry(v)).T
    veil = fbm(P * [1, 1.8, 1], 2.4, s + 30, 4)
    # Blocos leitosos ao lado de blocos fundos; e a rachadura, por dentro, devolve luz.
    t = t * (0.55 + 0.9 * milk**2) * np.exp(0.45 * veil)
    t += 0.05 * smooth(0.55, 1, milk) * smooth(-0.3, 0.6, veil)
    t += 0.16 * np.exp(-edge / 0.16) * smooth(-0.35, 0.45, fbm(P, 2.2, s + 33, 3))
    # Quina recém-quebrada é fina e clara; fundo de fresta é escuro.
    t *= (1 + 0.9 * smooth(0.1, 0.9, -hollow)) * (1 - 0.4 * smooth(0.1, 1, hollow))
    # A parede do vão está de frente para o clarão do horizonte: acende do fundo para cá, e desenha a borda por onde a nave passa.
    t += 0.95 * np.exp(-lip(P.astype(float), breach(v)) / 0.7) * (0.3 + 0.7 * smooth(2.1, -2.2, P[:, 2])) * (0.6 + 0.5 * smooth(-0.5, 0.5, veil))
    up = 0.55 * N[:, 1] + 0.45 * M[:, 1] + 0.14 * fbm(P, 0.9, s + 60, 3)
    snow = smooth(0.5, 0.8, up + 0.1 * smooth(0, 1, hollow))
    # A geada áspera cresce contra o vento, que vem de frente para o voo: nas quinas de trás e de cima. Um bloco fosco fica ao lado de um limpo.
    rime = 0.5 * smooth(0.1, 0.7, 0.5 * up - 0.5 * N[:, 2] + 0.35 * np.abs(N[:, 0]) + 0.9 * (milk - 0.55) + 0.5 * fbm(P, 1.7, s + 62, 4) + 0.35 * smooth(0.1, 0.8, -hollow))
    return 0.2 * np.clip(t, 0, 1), np.maximum(snow, rime)


def tint(P, d, k):
    """Gelo de verdade nunca tem um azul só: um bloco puxa para o verde, outro para o azul fundo."""
    _, milk, hue = seams(P.astype(np.float32), *quarry(ARCHES[k])).T
    w = np.clip(hue + 0.25 * fbm(P, 5, k * 100 + 70, 3), 0, 1)[:, None]
    return (np.array([0.94, 0.95, 1.05]) + w * [0, 0.13, -0.13]) * (0.92 + 0.16 * milk)[:, None]


def scanned(name, kind):
    """Um mapa de gelo do ambientCG. O arquivo baixado é só lido: nada dele é executado."""
    f = WORK / 'fontes' / f'{name}.zip'
    if not f.exists():
        f.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(f'https://ambientcg.com/get?file={name}_1K-JPG.zip', headers={'User-Agent': 'curl/8'})
        f.write_bytes(urllib.request.urlopen(request).read())
    with zipfile.ZipFile(f) as z:
        return cv2.cvtColor(cv2.imdecode(np.frombuffer(z.read(f'{name}_1K-JPG_{kind}.jpg'), np.uint8), cv2.IMREAD_COLOR), cv2.COLOR_BGR2RGB).astype(np.float32) / 255


def waves(size, octaves, seed):
    """Ruído que se repete nas beiradas, com média 0 e desvio 1. `octaves`: quantas ondas cabem no ladrilho e a força delas."""
    f = np.hypot(*np.meshgrid(np.fft.fftfreq(size, 1 / size), np.fft.fftfreq(size, 1 / size), indexing='ij'))
    a = np.fft.ifft2(np.fft.fft2(np.random.default_rng(seed).normal(size=(size, size))) * sum(k * np.exp(-((f / n - 1) ** 2) / 0.3) / n for n, k in octaves)).real
    return (a - a.mean()) / a.std()


def within(size):
    """O que se vê dentro do gelo: véus, rachaduras compridas, que são planos vistos de lado, e bolhas presas em camadas."""
    r = np.random.default_rng(11)
    cloud = waves(size, [(3, 1), (6, 0.7), (13, 0.4)], 12)
    out = 0.26 + 0.05 * cloud
    y, x = (np.mgrid[:size, :size] + 0.5) / size
    for i in range(15):
        # Duas direções mandam: o gelo se parte ao longo do mesmo esforço.
        turn, half, soft = r.choice([0.5, 1.9]) + r.normal(0, 0.28), r.uniform(0.14, 0.46), r.uniform(0.03, 0.13)
        cx, cy, bend = r.random(), r.random(), r.normal(0, 0.2)
        # Ela corre reta e muda de rumo aos trancos.
        steps = np.cumsum(r.normal(0, 0.007, 17))
        for ox in (-1, 0, 1):
            for oy in (-1, 0, 1):
                dx, dy = x - cx - ox, y - cy - oy
                u, v = dx * np.cos(turn) + dy * np.sin(turn), dy * np.cos(turn) - dx * np.sin(turn)
                v = v - bend * u * u + np.interp(u, np.linspace(-0.5, 0.5, 17), steps - steps[8])
                live = np.clip(1.15 * (1 - (u / half) ** 2), 0, 1)
                out += live * (r.uniform(0.2, 0.3) * np.exp(-((v * size / 1.1) ** 2)) + 0.12 * (v > 0) * np.exp(-v / soft) * np.clip(1 + 0.6 * cloud, 0, 2))
    dots = np.zeros((size, size), np.float32)
    for i in range(7):
        a, b = r.random(2), r.normal(0, 0.28, 2)
        for t in r.normal(0, 0.5, 46):
            c = ((a + b * t + r.normal(0, 0.014, 2)) % 1 * size).astype(int)
            n = int(r.exponential(1.1) * size / 512) + 1
            cv2.circle(dots, tuple(int(k) for k in c), n, r.uniform(0.15, 0.55), 1 if n > 2 else -1, cv2.LINE_AA)
    return out + gaussian_filter(dots, 0.6, mode='wrap')


def grain(size):
    """Ladrilho de gelo: RG = inclinação da face, do gelo escaneado, B = o que há dentro dele."""
    size = min(size, 768)
    fit = lambda a: cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)
    s = 0
    for name in SCANS:
        n = fit(scanned(name, 'NormalGL') * 2 - 1)
        s = s - 0.5 * n[..., :2] / np.maximum(n[..., 2:], 0.3) * [1, -1]
    s -= gaussian_filter(s, (0.1 * size, 0.1 * size, 0), mode='wrap')
    # A pele do gelo é de cristais miúdos, cada um virado para um lado: é isso que quebra o brilho do sol em pontos secos.
    r = np.random.default_rng(15)
    at, tilt = r.random((3600, 2)), r.normal(0, 1, (3600, 2)) * (0.02 + 0.08 * r.random((3600, 1)) ** 2)
    y, x = (np.mgrid[:size, :size] + 0.5) / size
    nearest = cKDTree(at, boxsize=1).query(np.stack([x, y], -1).reshape(-1, 2))[1].reshape(size, size)
    s += tilt[nearest] * (0.25 + 0.75 * np.clip(0.5 + 0.6 * waves(size, [(2, 1), (5, 0.7)], 16), 0, 1))[..., None]
    return (np.clip(np.dstack([s * 0.5 + 0.5, within(size)]), 0, 1) * 255 + 0.5).astype(np.uint8)


def rooted(data):
    """Estica até bem fundo a barra de baixo dos portais: em alguns, o que a câmera não vê foi cortado ainda acima do mar."""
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


def rough(data):
    """A beirada do vão é o que mais se vê contra o céu, e a malha leve a faz de retas compridas: aqui ela se parte em lascas de um palmo."""
    for k, v in enumerate(ARCHES):
        mesh, win = [data[f'{2 * k}-{x}'] for x in ('p', 'n', 'uv', 'c', 'q')], breach(v)
        for _ in range(3):
            p, n, uv, c, q = mesh
            e = np.sort(brink(p, q, win), 1)
            e = e[np.linalg.norm(p[e[:, 0]] - p[e[:, 1]], axis=1) > 0.42]
            # A emenda da folha repete a aresta: cada cópia ganha o seu ponto do meio, no mesmo lugar.
            twins = np.unique(p.round(3), axis=0, return_inverse=True)[1].ravel()
            key = lambda a: np.sort(twins[a], -1) @ [len(p), 1]
            sides = np.stack([q, np.roll(q, -1, 1)], -1)
            cut = np.isin(key(sides), key(e))
            # Uma aresta por triângulo a cada volta, e só se os dois vizinhos a escolheram: assim a malha não abre.
            long = np.where(cut, np.linalg.norm(p[sides[..., 0]] - p[sides[..., 1]], axis=2), 0)
            pick = np.argmax(long, 1)
            face = np.flatnonzero(cut.any(1))
            chosen = key(sides[face, pick[face]])
            name, times = np.unique(chosen, return_counts=True)
            face = face[np.isin(chosen, name[times == 2])]
            a, b, far = [q[face, (pick[face] + i) % 3] for i in range(3)]
            mid = len(p) + np.arange(len(face))
            q = q.copy()
            q[face] = np.c_[a, mid, far]
            mesh = [*(np.concatenate([x, ((x[a].astype(float) + x[b]) / 2).astype(x.dtype)]) for x in (p, n, uv, c)), np.vstack([q, np.c_[mid, b, far]])]
        p, n, uv, c, q = mesh
        # A parede inteira acompanha a lasca, da frente às costas: de frente, o que se vê é o ponto mais saliente dela.
        twins = np.unique(p.round(3), axis=0, return_inverse=True)[1].ravel()
        edge = np.flatnonzero(((lip(p, win) < 0.45) & (p[:, 2] < 2.5)) | np.isin(twins, twins[brink(p, q, win)]))
        at, step = p[edge].astype(float), 0.01 * np.eye(3)[:2]
        wall = lambda d: np.array([hole(*x, win) for x in at + d])
        out = unit(np.stack([wall(s) - wall(-s) for s in step], -1))
        chip = fbm(at * [1, 1, 0.1], 0.55, 70 + k, 2)
        chip = np.tanh((chip - chip.mean()) / chip.std())
        # Onde a nave bate, a borda que se vê tem de ser a que bate: ali a lasca cabe numa mão. Para os lados, um palmo.
        high = np.abs(at[:, 1])
        course = (np.abs(at[:, 0]) < 3) & (np.abs(high - 2.67) < 0.2) & (np.abs(out[:, 1]) > 0.9)
        shift = np.where(course, 2.655 + 0.095 * chip - high, 0.05 + 0.22 * chip)
        before, smooth = faces(p, q)[1], p
        for _ in range(6):
            p = smooth.copy()
            p[edge, :2] += (out * shift[:, None]).astype(p.dtype)
            # Lasca que dobraria a parede sobre ela mesma sai menor.
            bent = np.unique(twins[q[(faces(p, q)[1] * before).sum(1) < 0.5]])
            shift = np.where(~course & np.isin(twins[edge], bent), 0.5 * shift, shift)
        data.update({f'{2 * k}-{x}': a for x, a in zip(('p', 'n', 'uv', 'c', 'q'), (p, n, uv, c, q))})
    return data


def brink(p, q, win):
    """As arestas da beirada do vão: onde a parede dele dobra, e as que fazem o contorno de quem olha de frente."""
    twins = np.unique(p.round(3), axis=0, return_inverse=True)[1].ravel()
    nor = faces(p, q)[1]
    e = np.stack([q, np.roll(q, -1, 1)], -1).reshape(-1, 2)
    key = np.sort(twins[e], 1) @ [len(p), 1]
    o = np.argsort(key, kind='stable')
    same = np.flatnonzero(key[o][1:] == key[o][:-1])
    a, b = nor[o[same] // 3], nor[o[same + 1] // 3]
    far = lip(p, win)[e[o[same]]].max(1)
    # O que fecha o contorno pode ser um bloco das costas, um pouco para dentro do vão.
    brim = (((a * b).sum(1) < 0.72) & (far < 0.45)) | (((a[:, 2] > 0.03) != (b[:, 2] > 0.03)) & (far < 1.1))
    return e[o[np.r_[same[brim], same[brim] + 1]]]


def held(data):
    """A simplificação de formacoes.py, só que as lascas da beirada do vão ficam. O nível leve não tem triângulos para elas."""
    simplify = formacoes.reduce

    def go(p, q, tris, far, rim=False):
        k = next((k for k in range(len(ARCHES)) if p is data[f'{2 * k}-p']), None)
        if k is None or tris <= NEAR[0][0]:
            return simplify(p, q, tris, far, rim)
        x, y, z = np.abs(p[:, 0]), np.abs(p[:, 1]), p[:, 2]
        hold = (x < 2.1) & (np.abs(y - 2.7) < 0.35) & (z < 2)
        for m in range(-2, 3):
            hold[np.where(np.abs(p[:, 0] - m) < 0.5, p[:, 1], -99).argmax()] = True
        hold[brink(p, q, breach(ARCHES[k]))] = True
        return simplify(p, q, tris, far, rim, hold)

    return go


def upright(name, p, n, uv, c, q):
    """Na quina viva, um ponto só guarda a média da frente com as costas, e a face sairia pintada como se olhasse para trás:
    ali o canto ganha um ponto dele, com a normal das faces que olham para o mesmo lado."""
    if not name[-1].isdigit():
        return name, p, n, uv, c, q
    _, nor, area = faces(p, q)
    at = np.unique(p.round(3), axis=0, return_inverse=True)[1].ravel()[q]
    order = at.ravel().argsort(kind='stable')
    start = np.searchsorted(at.ravel()[order], np.arange(at.max() + 2))
    new = {}
    q = q.copy()
    for t, k in np.argwhere((n[q] * nor[:, None]).sum(2) < 0.2):
        star = order[start[at[t, k]]:start[at[t, k] + 1]] // 3
        star = star[nor[star] @ nor[t] > 0.5]
        if len(star):
            m = unit((nor[star] * area[star, None]).sum(0))
            q[t, k] = new.setdefault((q[t, k], *m.round(1)), (len(p) + len(new), m))[0]
    i = [v for v, *_ in new]
    return name, np.concatenate([p, p[i]]), np.concatenate([n, [m for _, m in new.values()]]), np.concatenate([uv, uv[i]]), np.concatenate([c, c[i]]), q


def softened(sheet):
    """A sombra do sol foi assada com um raio por ponto: sem isto, a borda dela desce em degraus quando a nave passa rente."""
    sheet = sheet.copy()
    for c in (0, 1):
        sheet[..., c] = cv2.GaussianBlur(sheet[..., c], (0, 0), 1)
    return sheet


# ---------------------------------------------------------------- samambaias de geada

# A folha das samambaias, na largura de 1024: quatro delas lado a lado e, na última fileira, os cacos em que se desfazem.
FROND, CHIP = (256, 448), 64
# Tufos por portal, em cada nível.
TUFTS = {2: 46, 1: 32, 0: 10}


def branch(ink, r, x, y, turn, length, wide, room, level=0):
    """Um ramo e os filhos dele. Todo filho sai quase no mesmo ângulo e para antes de encostar no irmão."""
    n = 14
    bend = r.normal(0, 0.12)
    at = [(x, y)]
    for i in range(n):
        a = turn + bend * (i / n) ** 2
        at.append((at[-1][0] + np.sin(a) * length / n, at[-1][1] - np.cos(a) * length / n))
    step = (0.085, 0.15, 0.3)[level] if level < 3 else 2
    for t in np.arange(0.06 if level == 0 else 0.2, 0.97, step):
        i = int(t * n)
        # Uma pena: larga no pé e em ponta em cima. Entre um ramo e outro sobra ar: é ele que faz o desenho.
        reach = min(room, length * 0.56) * np.sin(np.pi * min(1, 0.3 + 0.6 * t)) ** 0.7 * (1.1 - 0.8 * t)
        for side in (-1, 1):
            if reach > 2 * wide and r.random() < 0.94:
                branch(ink, r, *at[i], turn + bend * t * t + side * np.radians(52 + r.normal(0, 5)), reach * r.uniform(0.72, 1.08), max(wide * 0.6, 6), 0.7 * step * length, level + 1)
    for i in range(n):
        t = i / n
        a, b = [tuple(int(v * 64) for v in at[j]) for j in (i, i + 1)]
        # A ponta pega luz; o pé é mais azul.
        cv2.line(ink, a, b, (0.6 + 0.2 * t + 0.07 * level + r.uniform(-0.06, 0.06), 1.0), max(1, int(wide * (1 - 0.55 * t))), cv2.LINE_AA, 6)


def fronds():
    """Desenha a folha: claridade e recorte."""
    k, r = 4, np.random.default_rng(8)
    w, h = FROND
    sheet = np.zeros((512 * k, 1024 * k, 2), np.float32)
    for i in range(4):
        cell = np.zeros((h * k, w * k, 2), np.float32)
        branch(cell, r, w * k / 2, (h - 4) * k, r.normal(0, 0.05), h * k * 0.94, 7 * k, w * k * 0.5)
        sheet[: h * k, i * w * k : (i + 1) * w * k] = cell
    for i in range(16):
        cell = np.zeros((CHIP * k, CHIP * k, 2), np.float32)
        for arm in range(6 if i % 3 == 0 else 3):
            branch(cell, r, CHIP * k / 2, CHIP * k / 2, arm * np.pi / 3 + i, CHIP * k * 0.45 * r.uniform(0.6, 1), 4 * k, CHIP * k * 0.16, 2)
        sheet[h * k :, i * CHIP * k : (i + 1) * CHIP * k] = cell
    light, cover = [cv2.resize(sheet[..., c], (1024, 512), interpolation=cv2.INTER_AREA) for c in (0, 1)]
    # A claridade se estende por baixo do recorte, e o alfa nunca é zero: há navegador que apaga a cor do que é transparente.
    soft = lambda a: gaussian_filter(a, 6)
    light = np.where(cover > 0.3, light / np.maximum(cover, 0.3), soft(light) / (soft(cover) + 0.02))
    return light, cover


def frost(k, tier, D, light):
    """Os tufos de um portal: cartões cruzados que nascem de um ponto, na beirada das bancadas e nas quinas."""
    r = np.random.default_rng(900 + k)
    p, N, hollow = D['p'], D['N'], D['hollow']
    x, y, z = p.T
    # Fora do caminho da nave, longe da janela, à vista da câmera, e de preferência onde o gelo faz beirada.
    free_ = (np.abs(x) > 3.4) & ((x / 8.2) ** 2 + (y / 4.9) ** 2 > 1) & (z > -0.5) & (y > -10.5) & (N[:, 2] > -0.2)
    want = np.where(free_, smooth(0.35, 0.8, N[:, 1]) * (0.15 + smooth(0.0, 0.5, -hollow)) + 0.05 * smooth(0.5, 1.2, -hollow), 0)
    spots = r.choice(len(p), 400, p=want / want.sum(), replace=False)
    # Em bandos: um tufo chama outro, e sobra parede limpa entre eles.
    lead = spots[:9]
    near = cKDTree(p[lead]).query(p[spots])[0]
    spots = spots[np.argsort(near + r.exponential(1.6, len(spots)))]
    # O pé assenta na malha leve, que é a que se vê: nas quinas ela passa a mais de um palmo da densa, e onde não passa o tufo boiaria.
    way = unit(0.55 * N[spots] + [0, 0.75, 0.15])
    h = hit(scene(*light), p[spots] + way, -way)
    chosen = []
    for i, out, far in zip(spots, way, np.where(h['primID'] >= 0, h['tfar'], 9)):
        if far < 1.35 and all(np.linalg.norm(p[i] - p[j]) > 0.45 for j, *_ in chosen):
            chosen.append((i, out, p[i] + out * (1 - far)))
    sc, P, U, C, T = scene(p, D['q']), [], [], [], []
    for j, (i, out, root) in enumerate(chosen[: TUFTS[tier]]):
        luck = np.random.default_rng(i)
        size = 0.5 + 0.85 * luck.random() ** 1.5
        pink = k == 1 and j == 5
        for c in range((2, 3, 4)[tier]):
            tall = size * luck.uniform(0.7, 1.1)
            side = tall * FROND[0] / FROND[1] / 2
            yaw, lean = luck.uniform(-0.75, 0.75), (c - 1) * 0.55 + luck.normal(0, 0.18)
            right = np.array([np.cos(yaw), 0, np.sin(yaw)])
            up = unit(out * np.cos(lean) + right * np.sin(lean))
            right = unit(right - up * (right @ up))
            foot = root - up * 0.08 * tall
            corners = np.array([foot - right * side, foot + right * side, foot - right * side + up * tall, foot + right * side + up * tall])
            if (np.abs(corners[:, 0]) < 3.2).any() or ((corners[:, 0] / 7.2) ** 2 + (corners[:, 1] / 3.9) ** 2 < 1).any():
                continue
            cell = luck.integers(4)
            u = np.array([[cell, 1], [cell + 1, 1], [cell, 0], [cell + 1, 0]], float) * [0.25, FROND[1] / 512]
            middle = np.repeat((foot + up * tall * 0.6)[None], 2, 0) + [0, 0, 0.1]
            sun = free(sc, middle, np.array(SUNS))
            sky = np.mean(~hit_any(sc, np.repeat(middle[:1], 24, 0), unit(luck.normal(0, 1, (24, 3)) + [0, 0.3, 0.6])))
            T.append(len(P) * 4 + np.array([[0, 1, 2], [2, 1, 3]]))
            P.append(corners), U.append(u)
            C.append(np.tile([sun[0], sun[1], 0.25 + 0.75 * sky, float(pink)], (4, 1)))
    P, n = np.concatenate(P), len(P) * 4
    return P, np.tile([0.0, 0, 1], (n, 1)), np.concatenate(U), (np.concatenate(C) * 255 + 0.5).astype(np.uint8), np.concatenate(T)


def hit_any(sc, P, D):
    return ~free(sc, P, D)


def foliage(tier, data):
    """As samambaias de cada portal e os cacos delas: as malhas `-folhas` e `soltas` que src/worlds/kit/arches.ts procura."""
    out = [(f'portal{k}-folhas', *frost(k, tier, np.load(WORK / 'etapas' / f'densa-{k}.npz'), (data[f'{2 * k}-p'], data[f'{2 * k}-q']))) for k in range(len(ARCHES))]
    r, P, U = np.random.default_rng(4), [], []
    for i in range(16):
        box = np.array([[0, 0], [1, 0], [0, 1], [1, 1]], float)
        P.append(np.c_[(box - 0.5) * r.uniform(0.16, 0.42), np.zeros(4)])
        U.append((np.c_[box[:, 0], 1 - box[:, 1]] + [i, 0]) * CHIP / [1024, 512] + [0, FROND[1] / 512])
    t = (np.arange(16)[:, None, None] * 4 + [[0, 1, 2], [2, 1, 3]]).reshape(-1, 3)
    return [*out, ('soltas', np.concatenate(P), np.tile([0.0, 0, 1], (64, 1)), np.concatenate(U), np.tile(np.array([200, 200, 230, 0], np.uint8), (64, 1)), t)]


if __name__ == '__main__':
    world = World('netuno', len(ARCHES), arch, 0, None, albedo, tint, grain, ground=GROUND, rock=ICE, sky=SKY, full=SKY, rays=32,
                  sheets={2: (3072, 6), 1: (2048, 7), 0: (1024, 6)}, more=foliage, lip=0.9, spare=1)
    # A luz de cada portal sai antes da folha: juntas, as duas contas não caberiam.
    for k in range(len(ARCHES)):
        cached(f'densa-{k}', lambda: dense(world, k))
        cached(f'luz-{k}', lambda: through(k))
    data = rough(rooted(dict(cached('assado', lambda: build(world)))))
    data['sheet'] = softened(data['sheet'])
    formacoes.reduce, write = held(data), formacoes.glb
    formacoes.glb = lambda path, meshes: write(path, [upright(*m) for m in meshes])
    export(world, data)
    # De perto o ladrilho entra miúdo e com força: com a folga dos outros mundos, os quadrados da compressão apareceriam no gelo.
    for name, size in {'grao': 768, 'grao-leve': 512}.items():
        formacoes.jpeg(PUBLIC / 'netuno' / f'{name}.jpg', grain(size), 6)
    light, cover = fronds()
    sheet = (np.clip(np.dstack([light, light, light, np.maximum(cover, 0.01)]), 0, 1) * 255 + 0.5).astype(np.uint8)
    for name, width in {'1': 1024, '0': 384}.items():
        Image.fromarray(sheet).resize((width, width // 2), Image.LANCZOS).save(PUBLIC / 'netuno' / f'geada-{name}.webp', quality=78, method=6, exact=True)
