"""Esculpe os portais de arenito de Marte e assa a luz deles em public/mundos/marte.

    python scripts/marte-portais.py <pasta de trabalho>

Leva uns 25 minutos. As ferramentas, e o que é preciso instalar, estão em formacoes.py.
"""
import formacoes
from formacoes import *

# Claridade da areia e da rocha, e a luz do céu em relação à do sol. A cor entra no jogo (src/worlds/marte/rock.ts).
DUST, ROCK, SKY = 0.13, 0.085, 0.12

ROCKS = ['namaqualand_boulder_03', 'namaqualand_boulder_04', 'namaqualand_boulder_06', 'rock_07', 'rock_09', 'boulder_01']
MAPS = {n: ('disp', 'diff', 'nor') for n in ('cliff_side', 'rock_face_03', 'worn_rock_natural_01')}

# Meia altura do vão. Ali há sempre o plano entre duas camadas: o teto e a soleira são lajes inteiras.
LIP = 2.66

# tubes: espinha do maciço, em pontos (x, y, z, raio, achatamento em z).
# win: metade da largura à esquerda e à direita, metade da altura e quanto o vão é quadrado.
# beds: espessura média das camadas. flat: quanto cada camada é um degrau reto, de 0 a 1.
# faults: falhas verticais (x, inclinação, salto).
ARCHES = [
    # Arco gordo.
    dict(seed=5, top=11.6, win=(6.6, 6.4, LIP, 2.9), beds=1.15, flat=0.72,
         faults=[(-4.6, 0.25, 0.35), (7.4, -0.2, -0.3)],
         tubes=[[(-14.5, -14, 1.2, 6.0, 1.15), (-11.8, -5, 0.7, 4.6, 1.1), (-9.6, 2, 0.3, 3.9, 1.15), (-5, 7, 0, 4.3, 1.4), (1.6, 8.0, 0, 4.5, 1.4), (7.4, 4.2, 0.2, 3.9, 1.2), (10.2, -3.5, 0.5, 3.8, 1.05), (12.6, -14, 1.2, 5.6, 1.1)],
                [(-6.2, 8.5, 0.3, 2.6, 1.2), (-6.0, 12.0, 0.2, 1.8, 1.2)], [(2.2, 9.5, 0, 4.2, 1.35), (3.4, 12.3, 0, 3.3, 1.3)], [(10.5, -3, 1.0, 3.0, 1.0), (16.5, -12, 2.2, 3.4, 1.0)]]),
    # Janela em paredão: uma mesa estreita, de topo plano.
    dict(seed=18, top=11.8, win=(5.8, 6.4, LIP, 3.4), beds=1.2, flat=0.8,
         faults=[(-8.2, 0.1, 0.5), (4.8, -0.3, 0.3), (11.5, 0.2, -0.45)],
         tubes=[[(-14.8, -14, 1.6, 5.8, 1.1), (-13.4, 0, 1.0, 4.7, 1.1), (-12.6, 8.4, 0.6, 4.0, 1.15)], [(-12, 7.6, 0.3, 4.7, 1.3), (-3, 7.3, 0, 4.7, 1.4), (5, 7.2, 0, 4.6, 1.4), (11, 6.4, 0.3, 4.2, 1.25)], [(-3.4, 11.6, 0.2, 2.3, 1.3), (1.8, 12.0, 0, 2.3, 1.3)], [(11, 7, 0.4, 3.8, 1.2), (12, -2, 0.8, 4.5, 1.1), (13.8, -14, 1.4, 5.9, 1.1)]]),
    # Dois pilares e uma torre de lajes em cima do lintel: a coluna empilhada do original.
    dict(seed=37, top=11.5, win=(5.9, 5.7, LIP, 4.2), beds=0.9, flat=0.88,
         faults=[(-2.9, 0.15, -0.25), (6.2, 0.1, 0.35)],
         tubes=[[(-10.8, -14, 1.5, 5.0, 1.0), (-9.8, -6, 1.1, 3.6, 1.0), (-9.3, 0.5, 0.9, 3.2, 1.0), (-9.0, 3.4, 0.6, 3.5, 1.05)], [(-10.5, 4.6, 0.3, 2.6, 1.0), (0, 4.9, 0, 2.7, 1.1), (10.3, 4.6, 0.3, 2.5, 1.0)], [(-2.6, 7.2, 0, 4.0, 1.5), (-0.6, 10.2, 0, 3.3, 1.35), (0.4, 11.9, 0, 2.5, 1.2)], [(9.1, 3.4, 0.5, 3.2, 1.05), (9.3, -0.5, 0.8, 2.9, 1.0), (10.0, -6, 1.1, 3.5, 1.0), (11.4, -14, 1.6, 5.2, 1.0)]]),
    # Arco leve, para vãos do meio para cima.
    dict(seed=44, top=7.6, win=(6.9, 6.5, LIP, 2.7), beds=1.0, flat=0.6,
         faults=[(-7.6, 0.2, 0.3), (3.4, -0.25, -0.25)],
         tubes=[[(-14.5, -14, 1.0, 4.9, 1.1), (-12.2, -5, 0.5, 3.6, 1.05), (-10, 1.2, 0.2, 3.1, 1.1), (-5.2, 5.0, 0, 2.8, 1.2), (0.5, 5.7, 0, 2.7, 1.2), (5.8, 4.6, 0, 2.8, 1.2), (9.8, 0.4, 0.2, 3.2, 1.05), (12, -6, 0.6, 4.0, 1.05), (14, -14, 1.1, 5.2, 1.1)]]),
]


def strata(v):
    """
    As camadas de um portal, de baixo para cima, sem repetir ritmo: lajes duras, que sobram, e faixas moles, que o vento cava.
    Por camada: base, topo, dureza (de -1 a 1), rumo e inclinação das lâminas, e sorteio.
    """
    r = np.random.default_rng(v['seed'])
    out = []

    def fill(y, end, first):
        kind = first
        while y < end - 0.01:
            thick = v['beds'] * (r.uniform(1.2, 3.1) if kind == 2 else r.uniform(0.45, 1.1) if kind == 1 else r.uniform(0.18, 0.5))
            thick = end - y if end - y - thick < 0.3 else thick
            hard = {2: r.uniform(0.5, 0.9), 1: r.uniform(0.1, 1.0), 0: r.uniform(-1, -0.5)}[kind]
            out.append((y, y + thick, hard, r.uniform(0, 9.3), r.choice([-1, 1]) * r.uniform(0.1, 0.45), r.uniform()))
            y += thick
            kind = r.choice([0, 0, 1]) if kind else r.choice([1, 2, 2])

    # Há sempre um plano entre camadas no teto e na soleira. Para baixo do vão a conta é a mesma, espelhada.
    fill(LIP, 17.5, 2)
    above, out = out, []
    fill(LIP, 17.5, 1)
    below, out = [(-b, -a, *rest) for a, b, *rest in out][::-1], []
    fill(-LIP, LIP, 1)
    return np.array([*below, *out, *above], float)


@jit
def bedding(x, y, z, side, faults, seed):
    """Altura na pilha de camadas: o que era plano ondula de leve e pula nas falhas. No caminho da nave, não."""
    w = y + side * (0.32 * noise(x / 10, z / 10, 3.7, seed + 11) + 0.1 * noise(x / 2.9, z / 2.9, 9.1, seed + 12))
    for q in range(len(faults)):
        d = x - faults[q, 0] - faults[q, 1] * y
        if (d > 0) == (faults[q, 0] > 0):
            w += side * faults[q, 2]
    return w


@jit
def chunks(x, y, z, s):
    """
    Blocos em que a rocha se partiu: sorteio do bloco, quanto a face dele está tombada neste ponto e distância até a junta
    mais próxima. Tudo em larguras de bloco.
    """
    i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    a = b = 9.0
    luck = tilt = 0.0
    for di in range(-1, 2):
        for dj in range(-1, 2):
            for dk in range(-1, 2):
                p, q, r = i + di, j + dj, k + dk
                dx, dy, dz = x - p - 0.12 - 0.76 * cell(p, q, r, s), y - q - 0.12 - 0.76 * cell(p, q, r, s + 1), z - r - 0.12 - 0.76 * cell(p, q, r, s + 2)
                d = dx * dx + dy * dy + dz * dz
                if d < a:
                    a, b, luck = d, a, cell(p, q, r, s + 3)
                    tilt = (cell(p, q, r, s + 4) - 0.5) * dx + (cell(p, q, r, s + 5) - 0.5) * dy + (cell(p, q, r, s + 6) - 0.5) * dz
                elif d < b:
                    b = d
    return luck, tilt, 0.5 * (np.sqrt(b) - np.sqrt(a))


@pjit
def field(xs, ys, zs, cones, beds, faults, win, top, flat, seed):
    """Distância até o maciço: espinha, miolo no caminho da nave, blocos, camadas e vão."""
    o = np.empty((len(xs), len(ys), len(zs)), np.float32)
    for i in nb.prange(len(xs)):
        x0 = xs[i]
        side, wide = ramp(2.5, 5.2, abs(x0)), ramp(2.3, 8.0, abs(x0))
        for j in range(len(ys)):
            y0 = ys[j]
            # Para baixo da soleira a parede está à vista em todo portal: o relevo dela começa logo.
            far = max(side, ramp(5.5, 9, y0) * 0.6 if y0 > 0 else ramp(3.5, 5.2, -y0) * 0.75)
            for k in range(len(zs)):
                z0 = zs[k]
                # A camada, e a altura em que a forma é medida: onde a rocha virou degrau, a parede de uma camada é quase reta.
                w = bedding(x0, y0, z0, side, faults, seed)
                n = 0
                while n < len(beds) - 1 and w > beds[n, 1]:
                    n += 1
                thick = beds[n, 1] - beds[n, 0]
                t = (w - beds[n, 0]) / thick
                # Nenhuma camada aparece de ponta a ponta: em cada trecho umas estão à mostra e outras se fecham na massa.
                bare = ramp(-0.3, 0.3, noise(x0 / 5.5, w / 2.6, z0 / 5.5, seed + 33))
                step = y0 + (0.5 - t) * thick * flat * far * bare
                x = x0 + far * (1.7 * noise(x0 / 7, step / 7, z0 / 7, seed) + 0.6 * noise(x0 / 2.9, step / 2.9, z0 / 2.9, seed + 1))
                y = step + far * 0.9 * noise(x0 / 6.5, y0 / 8, z0 / 6.5, seed + 2)
                z = z0 + (0.25 + far) * (1.2 * noise(x0 / 5.5, step / 5.5, z0 / 5.5, seed + 4) + 0.4 * noise(x0 / 2.4, step / 2.4, z0 / 2.4, seed + 5))
                # E ela avança e recua em bojos, para não ficar um muro de topo e frente retos.
                z -= ramp(3.9, 5.2, -y0) * (1 - side) * (0.35 + 1.5 * noise(x0 / 2.6, y0 / 2.3, 4.4, seed + 90))
                f = outline = 1e3
                for q in range(len(cones)):
                    f = smin(f, cone(x, y, z, cones[q]), 1.0)
                    outline = min(outline, cone(x, y, cones[q][2], cones[q]))
                # Uma reentrância funda para numa parede, em vez de virar buraco.
                f = min(f, max(outline + 1.0, z0 - 0.2))
                # No caminho da nave a rocha tem a profundidade que bate.
                f = smin(f, box(x0, y0 - (LIP + top) / 2, z, min(3.6, 1.5 + top * 0.5), (top - LIP) / 2, 2.0, 0.6), 0.8)
                f = smin(f, box(x0, y0 + 8.7, z - 0.22 * max(0.0, -4.5 - y0), 8.5, 5.96, 2.0, 0.6), 0.8)
                # As quinas do teto e da soleira lascaram em blocos: só o meio da espessura guarda a linha em que a nave bate.
                luck, tilt, edge = chunks(x0 / 1.6 + 3, 7.5 if y0 > 0 else 2.5, z0 / 1.35, seed + 80)
                bite = ramp(0.5, 1.6, abs(z0)) * (1 - side) * min(0.58, max(0.0, 0.3 + 1.0 * (luck - 0.5) + 1.5 * tilt))
                f = smax(f, LIP + bite - abs(y0) - 6 * side, 0.1)
                shift = face = 0.0
                if -4 < f < 2.5:
                    # As juntas são inclinadas: os blocos ficam tombados para um lado, e nenhum corte sai na vertical.
                    u = x0 + 0.42 * y0 + 0.9 * noise(x0 / 3.1, y0 / 3.1, z0 / 3.1, seed + 30)
                    v = y0 - 0.2 * x0 + 0.9 * noise(x0 / 3.1, y0 / 3.1, z0 / 3.1, seed + 32)
                    # Bojos de uns 5 m, com a junta aberta em alguns trechos; neles, faces de mais ou menos 1,5 m.
                    luck, tilt, edge = chunks(u / 5.2, v / 4.1, z0 / 5.2, seed + 40)
                    chip, lean, crack = chunks(u / 1.9 + 9, v / 1.35, z0 / 1.9, seed + 60)
                    edge, crack = edge * 4.6, crack * 1.6
                    # Rente ao contorno a junta se fecha, senão o céu aparece através da crista.
                    open_ = ramp(-0.1, 0.45, noise(x0 / 2.7, y0 / 2.7, z0 / 2.7, seed + 31)) * ramp(0.2, 1.8, -outline)
                    out = 0.9 * (luck - 0.5) + 2.2 * tilt - 0.26 * np.exp(-((edge / 0.45) ** 2)) - 0.5 * open_ * np.exp(-((edge / 0.09) ** 2))
                    out += 0.26 * (chip - 0.5) + 1.0 * lean - 0.12 * open_ * np.exp(-((crack / 0.05) ** 2))
                    # Laje dura sobra, faixa mole é cavada, e a quina de cada camada se arredonda.
                    hard = beds[n, 2]
                    e = min(1.0, abs(2 * t - 1))
                    curl = min(0.5, 0.4 * thick) * (1 - (1 - e ** (5 + 9 * beds[n, 5])) ** 0.45)
                    # E ali camada ou bloco solto viraria lasca no ar.
                    firm = ramp(-0.1, 1.4, -outline)
                    out += ((0.3 * hard if hard > 0 else 0.6 * hard) - curl) * bare * firm
                    shift = out * (0.4 + 0.6 * far) * (0.55 + 0.45 * firm)
                    face = (0.7 * chip + 0.9 * lean) * (1 - wide)
                f = smax(f - shift, z - (2.65 - face + 5 * wide + 0.5 * max(0.0, abs(y0) - 3.9)), 0.3)
                # No caminho da nave a beirada do vão é a que bate; nos lados, ela acompanha os blocos.
                wx = x0 + side * (0.9 * noise(x0 / 3.5, step / 3.5, z0 / 3.5, seed + 7) + 0.25 * noise(x0 / 1.2, step / 1.2, z0 / 1.2, seed + 8))
                wy = y0 + (step - y0) * side * 0.8
                # Fresta nenhuma abre o vão para fora: a beirada que se vê de longe é uma linha só.
                o[i, j, k] = smax(f, -window(wx, wy - 0.02, win) - 0.8 * side * max(shift, -0.2), 0.35)
    return o


def shape(k):
    v = ARCHES[k]
    cones = np.array([[*a[:4], *b[:4], (a[4] + b[4]) / 2] for t in v['tubes'] for a, b in zip(t, t[1:])], float)
    return cones, strata(v), np.array(v['faults'], float), np.array(v['win'], float), float(v['top']), float(v['flat']), v['seed']


@pjit
def layer(P, beds, faults, seed):
    """Camada de cada ponto, a altura dele dentro dela (de 0 a 1) e a altura na pilha, em metros."""
    n, t, w = np.zeros(len(P), np.int64), np.empty(len(P), np.float32), np.empty(len(P), np.float32)
    for i in nb.prange(len(P)):
        x, y, z = P[i]
        w[i] = bedding(x, y, z, ramp(2.5, 5.2, abs(x)), faults, seed)
        while n[i] < len(beds) - 1 and w[i] > beds[n[i], 1]:
            n[i] += 1
        t[i] = (w[i] - beds[n[i], 0]) / (beds[n[i], 1] - beds[n[i], 0])
    return n, t, w


def laminae(P, k, size):
    """Camadas finas cruzadas: em cada banco elas se inclinam para um lado, como em duna virada pedra. De 0 a 1, em dente de serra."""
    _, beds, faults, *_, seed = shape(k)
    n, _, w = layer(P.astype(float), beds, faults, seed)
    b = beds[n]
    s = w + b[:, 4] * (P[:, 0] * np.cos(b[:, 3]) + P[:, 2] * np.sin(b[:, 3])) + 0.05 * fbm(P, 1.1, seed + 50, 2)
    return n, (s / size + 7 * b[:, 5]) % 1


def axes(side, h):
    return np.arange(-side, side, h), np.arange(-13.5, 20, h), np.arange(-3.6, 10.2, h)


def arch(k):
    """Malha densa de um portal, com uns 6 cm entre vértices."""
    fine = axes(23, 0.125)
    p, q = skin(field(*fine, *shape(k)), fine)
    a, s = links(len(p), q), k * 100
    M = mass(normals(p, q), a, 8)
    away = np.maximum(smooth(2.6, 5, np.abs(p[:, 0])), smooth(4.4, 6, np.abs(p[:, 1])))
    dust = smooth(0.72, 0.92, M[:, 1])
    rough = 0.45 + 0.8 * smooth(-0.35, 0.45, fbm(p, 4.5, s + 1, 3))
    # O paredão escaneado também é de arenito em camadas: entra sem girar, com as camadas deitadas.
    d = (0.03 + 0.03 * away) * rough * wrap(p, M, height('cliff_side'), 5.6, 0, 0.13) + (0.02 + 0.02 * away) * rough * wrap(p, M, height('rock_face_03'), 7.3, 0, 0.57)
    p = (p + M * (d * (1 - 0.7 * dust))[:, None]).astype(np.float32)
    M = mass(normals(p, q), a, 3)
    thin = laminae(p, k, 0.26)[1]
    d = 0.03 * (0.5 - thin) * smooth(-0.15, 0.35, fbm(p, 2.3, s + 5, 3)) * (1 - M[:, 1] ** 2)
    d += 0.016 * wrap(p, M, height('cliff_side', 0.1), 2.3, 0, 0.41) + 0.012 * wrap(p, M, height('worn_rock_natural_01'), 1.9, 0.3, 0.77)
    return (p + M * (d * (1 - 0.7 * dust))[:, None]).astype(np.float32), q


def stones(k):
    """Blocos que já caíram do portal."""
    p, q = heap(900 + k, ROCKS, [0.34, 0.16, 0.14, 0.2, 0.08, 0.08])
    M = mass(normals(p, q), links(len(p), q), 4)
    d = 0.03 * wrap(p, M, height('cliff_side'), 3.1, 0.2, 0.31) + 0.014 * wrap(p, M, height('worn_rock_natural_01'), 1.9, 1.3, 0.13)
    return (p + M * d[:, None]).astype(np.float32), q


def albedo(P, M, N, hollow, k):
    """Claridade da rocha em cada ponto e quanto de pó está pousado ali."""
    s, mid = k * 100, fbm(P, 1.5, k * 100 + 40, 3)
    a = 0.15 * fbm(P, 7, s + 30, 3) + 0.1 * mid
    a += 0.15 * wrap(P, M, tone('cliff_side'), 5.6, 0, 0.13) + 0.09 * wrap(P, M, tone('worn_rock_natural_01'), 1.9, 0.3, 0.77)
    wall = 1 - smooth(0.3, 0.7, np.abs(M[:, 1]))
    if k < len(ARCHES):
        beds = shape(k)[1]
        n, thin = laminae(P, k, 0.13)
        # Cada camada tem o seu tom, e as lâminas aparecem como riscas finas.
        a += 0.34 * (beds[n, 5] - 0.45) + 0.1 * beds[n, 2] + 0.1 * (thin - 0.5) * smooth(-0.3, 0.3, fbm(P, 2.3, s + 5, 3))
        # Verniz do deserto: escorre das lajes em faixas escuras.
        run = fbm(P * [1, 0.09, 1], 0.5, s + 90, 2) + 0.7 * fbm(P, 3.4, s + 95, 2)
        a -= 0.5 * smooth(0.25, 0.9, run) * wall
        # A beirada do vão quebrou há menos tempo: mais clara.
        a += 0.28 * (1 - smooth(0.1, 1.0, rim(P.astype(float), np.array(ARCHES[k]['win'], float)) + 0.5 * mid))
    a = ROCK * np.exp(a) * (1 - 0.4 * smooth(0, 1, hollow))
    d = smooth(0.52, 0.84, 0.5 * N[:, 1] + 0.5 * M[:, 1] + 0.16 * fbm(P, 0.9, s + 60, 3) + 0.1 * smooth(0, 1, hollow))
    return a * (1 - d) + DUST * (1 + 0.05 * mid) * d, d


def tint(P, d, k):
    """Camadas alternadas: umas mais vermelhas de ferrugem, outras mais claras e rosadas; o pó cobre com a cor da areia."""
    w = 0.5 * fbm(P, 5, k * 100 + 70, 3)
    if k < len(ARCHES):
        _, beds, faults, *_, seed = shape(k)
        w = w + 1.5 * (beds[layer(P.astype(float), beds, faults, seed)[0], 5] - 0.5)
    w = smooth(-0.7, 0.7, w)[:, None]
    c = np.array([1.2, 0.93, 0.82]) * (1 - w) + np.array([0.98, 1.02, 1.05]) * w
    return c * (1 - d[:, None]) + np.array([1.12, 0.97, 0.86]) * d[:, None]


def grain(size):
    """Ladrilho de arenito escaneado para a câmera de perto: RG = inclinação, B = claridade."""
    fit = lambda a: cv2.resize(a, (size, size), interpolation=cv2.INTER_AREA)

    def slope(name):
        n = cv2.cvtColor(cv2.imread(str(WORK / 'fontes' / name / 'nor.jpg')), cv2.COLOR_BGR2RGB).astype(np.float32) / 255 * 2 - 1
        n = fit(n)
        s = -n[..., :2] / np.maximum(n[..., 2:], 0.2) * [1, -1]
        return s - gaussian_filter(s, (0.06 * size, 0.06 * size, 0), mode='wrap')

    s = 0.5 * slope('cliff_side') + 0.75 * slope('worn_rock_natural_01') + 0.35 * slope('rock_face_03')
    # Furo é escuro e quina é clara: a altura entra na claridade.
    t = 0.45 * fit(tone('cliff_side', 0.05)) + 0.5 * fit(tone('worn_rock_natural_01', 0.06)) + 0.45 * fit(height('cliff_side', 0.02)) + 0.4 * fit(height('worn_rock_natural_01', 0.03))
    return (np.clip(np.dstack([s * 0.5, t * 0.15]) + 0.5, 0, 1) * 255 + 0.5).astype(np.uint8)


# Na malha de longe, errar em profundidade custa menos que errar no contorno: os triângulos vão para a crista, as quinas e as
# frestas contra o céu, e a troca pela de perto quase não se vê.
SHALLOW = np.array([1, 1, 0.35], np.float32)
_light_mesh, _reduce = formacoes.light_mesh, formacoes.reduce


def outline(p, q, tris):
    p, q = thin(p * SHALLOW, q, tris)
    return p / SHALLOW, q


def light_mesh(p, q, tris, low, cams=NEAR_CAMS, suns=SUNS, go=thin, spare=0):
    return _light_mesh(p, q, tris, low, cams, suns, outline if cams is FAR_CAMS else go, spare)


def reduce(p, q, tris, far, rim=False, hold=None):
    if not far:
        return _reduce(p, q, tris, far, rim, hold)
    # O ponto mais baixo de cada palmo fica: é por eles que o pé entra no chão.
    feet, used = np.zeros(len(p), bool), np.unique(q)
    for x in np.arange(p[used, 0].min(), p[used, 0].max(), 0.4):
        near = used[abs(p[used, 0] - x) <= 0.2]
        feet[near[p[near, 1].argsort()[:1]]] = True
    return _reduce(p * SHALLOW, q, tris, far, rim, feet)


formacoes.light_mesh, formacoes.reduce = light_mesh, reduce


if __name__ == '__main__':
    download(ROCKS, MAPS)
    make(World('marte', len(ARCHES), arch, 2, stones, albedo, tint, grain, ground=0.25, rock=0.16, sky=SKY, full=0.16,
               sheets={2: (4096, 6.2), 1: (2400, 7), 0: (1024, 7)}, far={2: (2400, 200), 1: (2000, 160), 0: (750, 70)}))
