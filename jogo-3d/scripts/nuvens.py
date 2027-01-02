"""Nuvens dos gigantes gasosos: forma, luz dentro do volume, desenho de faixas e folhas prontas para o jogo.

O sol e a câmera do jogo nunca giram, então a luz pode ser calculada aqui, com calma, e guardada em imagens:
- `cumulo` e `farrapo` fazem o volume: cada ponto do espaço com a sua densidade;
- `ilumina` segue a luz lá dentro, com dezenas de desvios por caminho, e devolve claridade, cobertura e profundidade;
- `fluido` faz as faixas e os redemoinhos com uma simulação de fluido que se repete sem emenda;
- `mar` ilumina o topo de um mar de nuvens visto pela câmera do jogo.
Cada mundo tem o seu script (o de Júpiter é jupiter-mar.py), com as formas e os números dele.

Medidas em pontos do volume, eixos como no jogo: x para a direita, y para cima, z para a câmera. Vetores na ordem (z, y, x).
"""
import numpy as np
from numba import njit, prange
from scipy import fft, ndimage


def sol(azimute, elevacao):
    """De onde vem o sol, (x, y, z). Azimute 0 = à frente da nave, positivo para a esquerda, como em src/config.ts."""
    a, e = np.deg2rad(azimute), np.deg2rad(elevacao)
    return np.array([-np.sin(a) * np.cos(e), np.sin(e), -np.cos(a) * np.cos(e)])


# O do jogo, o mesmo de src/config.ts. Nas folhas de nuvem ele vem um pouco mais de lado e do alto: de frente, a luz
# apagaria o volume, e ninguém vê a diferença entre a sombra de uma nuvem e a de um portal.
SOL = sol(130, 24)
SOL_FOLHA = sol(108, 33)


# ---------------------------------------------------------------- ruído

@njit(inline="always", cache=True)
def _mexe(i, j, k, s):
    """Embaralha o número de uma célula: 32 bits ao acaso, sempre os mesmos para a mesma célula."""
    h = np.uint32(i) * np.uint32(374761393) + np.uint32(j) * np.uint32(668265263) + np.uint32(k) * np.uint32(2147483647) + np.uint32(s) * np.uint32(1274126177)
    h = (h ^ (h >> np.uint32(13))) * np.uint32(1274126177)
    h = (h ^ (h >> np.uint32(16))) * np.uint32(2246822519)
    return h ^ (h >> np.uint32(13))


@njit(inline="always", cache=True)
def _sorte(i, j, k, s):
    return np.float32(_mexe(i, j, k, s) & np.uint32(0xFFFFFF)) * np.float32(1 / 0x1000000)


@njit(inline="always", fastmath=True, cache=True)
def _liso(z, y, x, s, pz, px):
    """Ruído suave de -1 a 1. `pz` e `px`, quando não são zero, fazem o desenho se repetir a cada tantas células."""
    i, j, k = int(np.floor(z)), int(np.floor(y)), int(np.floor(x))
    u, v, w = z - i, y - j, x - k
    u, v, w = u * u * u * (u * (u * 6 - 15) + 10), v * v * v * (v * (v * 6 - 15) + 10), w * w * w * (w * (w * 6 - 15) + 10)
    i2, k2 = i + 1, k + 1
    if pz: i, i2 = i % pz, i2 % pz
    if px: k, k2 = k % px, k2 % px
    a = _sorte(i, j, k, s) * (1 - w) + _sorte(i, j, k2, s) * w
    b = _sorte(i, j + 1, k, s) * (1 - w) + _sorte(i, j + 1, k2, s) * w
    c = _sorte(i2, j, k, s) * (1 - w) + _sorte(i2, j, k2, s) * w
    d = _sorte(i2, j + 1, k, s) * (1 - w) + _sorte(i2, j + 1, k2, s) * w
    return ((a * (1 - v) + b * v) * (1 - u) + (c * (1 - v) + d * v) * u) * 2 - 1


@njit(inline="always", fastmath=True, cache=True)
def _bolhas(z, y, x, s, pz, px):
    """Gomos arredondados de couve-flor: 1 no meio de cada um, 0 nas fendas entre eles."""
    i, j, k = int(np.floor(z)), int(np.floor(y)), int(np.floor(x))
    perto = np.float32(9.0)
    m = np.float32(1 / 1023)
    for a in range(i - 1, i + 2):
        ia = a % pz if pz else a
        for b in range(j - 1, j + 2):
            for c in range(k - 1, k + 2):
                h = _mexe(ia, b, c % px if px else c, s)
                dz = a + np.float32(h & np.uint32(1023)) * m - z
                dy = b + np.float32((h >> np.uint32(10)) & np.uint32(1023)) * m - y
                dx = c + np.float32((h >> np.uint32(20)) & np.uint32(1023)) * m - x
                perto = min(perto, dz * dz + dy * dy + dx * dx)
    return max(np.float32(0), 1 - perto)


@njit(inline="always", fastmath=True, cache=True)
def _fbm(z, y, x, s, n):
    t, a = np.float32(0), np.float32(0.5)
    for o in range(n):
        t += a * _liso(z, y, x, s + o * 7, 0, 0)
        z, y, x, a = z * 2.03 + 11.1, y * 2.03 + 5.7, x * 2.03 + 3.3, a * 0.5
    return t


# ---------------------------------------------------------------- volumes

def _brota(esferas, filhos, razao, acaso, piso):
    """Couve-flor: em volta de cada bola nascem bolas menores, só por fora e quase nunca por baixo."""
    novas = []
    for z, y, x, r in esferas:
        for _ in range(filhos):
            d = acaso.normal(size=3)
            d /= np.linalg.norm(d)
            if d[1] < -0.25:
                continue
            q = r * acaso.uniform(*razao)
            c = np.array([z, y, x]) + d * r * acaso.uniform(0.78, 0.98)
            if c[1] < piso:
                continue
            # Enterrada em outra bola, não aparece.
            dentro = esferas[:, 3] - np.linalg.norm(esferas[:, :3] - c, axis=1)
            if (dentro > q * 0.7).any():
                continue
            novas.append([*c, q])
    return np.array(novas) if novas else np.zeros((0, 4))


@njit(parallel=True, fastmath=True, cache=True)
def _une(campo, esferas):
    """Distância até a superfície da união das bolas, positiva por dentro."""
    nz, ny, nx = campo.shape
    for k in prange(nz):
        for m in range(len(esferas)):
            cz, cy, cx, r = esferas[m]
            alcance = r * 1.35 + 6
            if abs(k - cz) > alcance:
                continue
            for j in range(max(0, int(cy - alcance)), min(ny, int(cy + alcance) + 1)):
                for i in range(max(0, int(cx - alcance)), min(nx, int(cx + alcance) + 1)):
                    d = r - np.sqrt((k - cz) ** 2 + (j - cy) ** 2 + (i - cx) ** 2)
                    if d > campo[k, j, i]:
                        campo[k, j, i] = d


@njit(parallel=True, fastmath=True, cache=True)
def _completa(campo, longe):
    """Em volta das bolas a conta exata só vai até perto: dali para fora vale a distância contada de dois em dois pontos."""
    nz, ny, nx = campo.shape
    for k in prange(nz):
        for j in range(ny):
            for i in range(nx):
                if campo[k, j, i] < -90:
                    campo[k, j, i] = -2 * longe[k >> 1, j >> 1, i >> 1]


@njit(parallel=True, fastmath=True, cache=True)
def _entorta(nz, ny, nx, g, semente):
    """Desvios que entortam o espaço, um a cada 4 pontos: (z, y, x). Sem isso as bolas continuariam redondas demais."""
    w = np.zeros((3, nz // 4 + 2, ny // 4 + 2, nx // 4 + 2), np.float32)
    for k in prange(w.shape[1]):
        for j in range(w.shape[2]):
            for i in range(w.shape[3]):
                z, y, x = k * 4 * g, j * 4 * g, i * 4 * g
                for e in range(3):
                    w[e, k, j, i] = _liso(z * 0.35, y * 0.35, x * 0.35, semente + e * 2, 0, 0) + 0.5 * _liso(z * 0.9, y * 0.9, x * 0.9, semente + 1 + e * 2, 0, 0)
    return w


@njit(parallel=True, fastmath=True, cache=True)
def _veste(campo, w, grao, gomo, fiapo, moleza, semente):
    """Da forma lisa à nuvem: entorta, põe gomos miúdos onde ela é firme e desfia onde ela se desmancha."""
    nz, ny, nx = campo.shape
    fora = np.zeros((nz, ny, nx), np.uint8)
    g = np.float32(1 / grao)
    q = np.float32(grao * 0.5)
    fundo = gomo * 1.7 + fiapo + 3
    B = 8
    for bk in prange((nz + B - 1) // B):
        for bj in range((ny + B - 1) // B):
            for bi in range((nx + B - 1) // B):
                # Só a casca precisa de detalhe: longe dela, o bloco é ar puro ou nuvem cheia.
                c = campo[min(nz - 1, bk * B + 4), min(ny - 1, bj * B + 4), min(nx - 1, bi * B + 4)]
                if c < -fundo - q * 1.5 - B:
                    continue
                cheio = c > fundo + q * 1.5 + B
                for k in range(bk * B, min(nz, bk * B + B)):
                    for j in range(bj * B, min(ny, bj * B + B)):
                        for i in range(bi * B, min(nx, bi * B + B)):
                            if cheio:
                                fora[k, j, i] = 255
                                continue
                            z, y, x = k * g, j * g, i * g
                            wz, wy, wx = _le(w[0], k * 0.25, j * 0.25, i * 0.25), _le(w[1], k * 0.25, j * 0.25, i * 0.25), _le(w[2], k * 0.25, j * 0.25, i * 0.25)
                            a = _le(campo, k + wz * q, j + wy * q, i + wx * q)
                            if a < -fundo:
                                continue
                            # Firme no alto, desfeita perto da base e em algumas partes escolhidas ao acaso.
                            mole = _liso(z * 0.22 + 9, y * 0.22, x * 0.22, semente + 60, 0, 0) * 0.9 + moleza - j / ny * 0.9
                            mole = min(max(mole, np.float32(0)), np.float32(1))
                            b = _bolhas(z + wz * 0.3, y + wy * 0.3, x + wx * 0.3, semente + 70, 0, 0)
                            d = _bolhas(z * 2.2 + wx * 0.3, y * 2.2, x * 2.2 + wz * 0.3, semente + 73, 0, 0)
                            e = _bolhas(z * 4.7, y * 4.7 + wx * 0.4, x * 4.7, semente + 76, 0, 0)
                            f = _bolhas(z * 9.6, y * 9.6, x * 9.6 + wy * 0.4, semente + 77, 0, 0)
                            a += gomo * ((b - 0.5) + (d - 0.5) * 0.6 + (e - 0.5) * 0.36 + (f - 0.5) * 0.2) * (1 - 0.7 * mole)
                            if mole > 0:
                                a += fiapo * mole * 1.6 * _fbm(z * 0.9, y * 1.5, x * 0.7, semente + 80, 5)
                            a = min(max(a / (1.6 + fiapo * mole) + 0.35 * (1 - mole), np.float32(0)), np.float32(1))
                            fora[k, j, i] = np.uint8(a * 255 * (1 - 0.45 * mole))
    return fora


@njit(inline="always", fastmath=True, cache=True)
def _le(v, z, y, x):
    """Leitura com mistura entre pontos vizinhos; fora do volume vale o da beirada."""
    nz, ny, nx = v.shape
    z, y, x = min(max(z, 0.0), nz - 1.001), min(max(y, 0.0), ny - 1.001), min(max(x, 0.0), nx - 1.001)
    k, j, i = int(z), int(y), int(x)
    u, t, s = np.float32(z - k), np.float32(y - j), np.float32(x - i)
    a = (v[k, j, i] * (1 - s) + v[k, j, i + 1] * s) * (1 - t) + (v[k, j + 1, i] * (1 - s) + v[k, j + 1, i + 1] * s) * t
    b = (v[k + 1, j, i] * (1 - s) + v[k + 1, j, i + 1] * s) * (1 - t) + (v[k + 1, j + 1, i] * (1 - s) + v[k + 1, j + 1, i + 1] * s) * t
    return a * (1 - u) + b * u


def montes(semente, cabecas, alto, largo=0.36, fundo=0.105, bolas=40):
    """Troncos de uma nuvem comprida: bolas empilhadas até um contorno de `cabecas` corcovas, de alturas e larguras diferentes, sobre
    uma base que vai de ponta a ponta. `fundo` é até onde elas vão para a frente e para trás."""
    acaso = np.random.default_rng(semente)
    meio = ((np.arange(cabecas) + acaso.uniform(0.2, 0.8, cabecas)) / cabecas * 2 - 1) * largo
    porte = alto * acaso.uniform(0.45, 0.9, cabecas)
    porte[acaso.integers(cabecas)] = alto
    vao = porte * acaso.uniform(0.45, 0.8, cabecas) + 0.03
    troncos = []
    for _ in range(bolas * cabecas):
        x = acaso.uniform(-0.45, 0.45)
        # Para as pontas a nuvem abaixa e as bolas encolhem: nenhuma, nem os brotos dela, pode ser cortada pela beirada do volume.
        h = max(0.25 * alto, (porte * np.exp(-((x - meio) / vao) ** 2)).max()) * (1 - (x / 0.46) ** 6)
        r = min(np.clip(h * acaso.uniform(0.2, 0.42), 0.02, fundo * 0.7), 0.25 - abs(x) / 2)
        y = max(0, h * acaso.uniform(0.3, 1) - r)
        troncos.append((x, y, acaso.uniform(-1, 1) * max(0, fundo - r * 1.2), r))
    return troncos


def cumulo(forma, troncos, semente, grao=0.08, gomo=0.018, fiapo=0.02, moleza=0.3):
    """Nuvem de couve-flor. `forma` é (fundo, altura, largura) em pontos; tudo o mais, em fração da largura. `troncos` são as
    bolas maiores: (x, y, z, raio), com x e z a partir do meio e y a partir da base. `grao` é o tamanho dos gomos, `gomo`
    quanto saltam, `fiapo` quanto a nuvem desfia e `moleza` quanto dela desfia."""
    nz, ny, nx = forma
    acaso = np.random.default_rng(semente)
    grandes = np.array([[nz / 2 + z * nx, y * nx, nx / 2 + x * nx, r * nx] for x, y, z, r in troncos])
    juntas = np.concatenate([grandes, _brota(grandes, 26, (0.34, 0.56), acaso, 0)])
    miudas = _brota(juntas, 15, (0.30, 0.50), acaso, 0)
    # Cada bola miúda tem de caber no que o volume consegue desenhar.
    campo = np.full(forma, -99, np.float32)
    _une(campo, np.concatenate([juntas, miudas[miudas[:, 3] > 3]]))
    _completa(campo, ndimage.distance_transform_edt(campo[::2, ::2, ::2] <= 0).astype(np.float32))
    return _veste(campo, _entorta(nz, ny, nx, 1 / (grao * nx), semente + 50), grao * nx, gomo * nx, fiapo * nx, moleza, semente)


@njit(parallel=True, fastmath=True, cache=True)
def _fiapos(nz, ny, nx, n, semente, corte):
    fora = np.zeros((nz, ny, nx), np.uint8)
    for k in prange(nz):
        for j in range(ny):
            for i in range(nx):
                u, v, w = 2 * (i + 0.5) / nx - 1, 2 * (j + 0.5) / ny - 1, 2 * (k + 0.5) / nz - 1
                z, y, x = k / n, j / n, i / n
                # O vento curva e espalha os fios: cada um é a crista de um ruído muito esticado.
                e = _liso(z * 2, y * 2.5, x * 2, semente, 0, 0)
                d = _liso(z * 5, y * 6, x * 4.5, semente + 1, 0, 0)
                c = y + 0.11 * e + 0.035 * d
                fio = 1 - min(1.0, abs(_fbm(z * 5, c * 13, x * 1.7 + e * 0.4, semente + 2, 5)) * 3.2)
                outro = 1 - min(1.0, abs(_fbm(z * 7 + 9, c * 22 + x * 2, x * 2.6 + d * 0.4, semente + 4, 4)) * 3.5)
                nuvem = 0.5 + _fbm(z * 4 + e, c * 7, x * 3 + e, semente + 9, 6)
                v += 0.25 * _liso(0, 0, x * 2 + 0.5, semente + 31, 0, 0)
                meio = max(0.0, 1 - (u * u * 1.05 + (v * (1 + 1.1 * abs(u))) ** 2 * 1.15 + w * w))
                a = (0.62 * fio * fio + 0.4 * outro * outro + 0.75 * nuvem) * min(1.0, meio * 1.6) - corte
                fora[k, j, i] = np.uint8(min(max(a, 0.0) * 1.1, 1.0) * 255)
    return fora


def farrapo(forma, semente, corte=0.62):
    """Pedaço de nuvem rasgado pelo vento: fios que se curvam e somem em todas as beiradas."""
    nz, ny, nx = forma
    return _fiapos(nz, ny, nx, nx, semente, corte)


# ---------------------------------------------------------------- luz

# A luz do sol que já desviou muitas vezes entra mais fundo que a direta. Cada pista é o sol atenuado numa medida:
# sem ruído nenhum, e a luz de verdade é quase uma soma delas.
PISTAS = np.array([1.0, 0.4, 0.14, 0.04], np.float32)


@njit(parallel=True, fastmath=True, cache=True)
def _sombra(v, sol, sigma, roda):
    """Densidade somada até sair do volume na direção do sol, em metade da resolução. Com `roda`, o volume se repete em z e em x."""
    nz, ny, nx = v.shape
    mz, my, mx = (nz + 1) // 2, (ny + 1) // 2, (nx + 1) // 2
    fora = np.zeros((mz, my, mx), np.float32)
    passo = 1.7
    dz, dy, dx = sol[2] * passo, sol[1] * passo, sol[0] * passo
    chega = 30 * 255 / (sigma * passo)
    for k in prange(mz):
        for j in range(my):
            for i in range(mx):
                z, y, x = k * 2 + 0.5 + dz * 0.6, j * 2 + 0.5 + dy * 0.6, i * 2 + 0.5 + dx * 0.6
                t = 0.0
                while 0 <= y < ny - 1 and t < chega:
                    if roda:
                        t += v[int(z) % nz, int(y), int(x) % nx]
                    else:
                        if not (0 <= z < nz - 1 and 0 <= x < nx - 1):
                            break
                        t += v[int(z), int(y), int(x)]
                    z += dz; y += dy; x += dx
                fora[k, j, i] = t * (sigma * passo / 255)
    return fora


@njit(inline="always", cache=True)
def _dado(e):
    """Sorteio rápido (xorshift): devolve o próximo estado e um número de 0 a 1."""
    e ^= e << np.uint64(13)
    e ^= e >> np.uint64(7)
    e ^= e << np.uint64(17)
    return e, np.float32(e >> np.uint64(40)) * np.float32(1 / 16777216.0)


@njit(inline="always", fastmath=True, cache=True)
def _desvia(dz, dy, dx, g, r1, r2):
    """Nova direção depois de bater numa gotinha: quase sempre para a frente, na medida `g`."""
    if g > 0.01:
        q = (1 - g * g) / (1 - g + 2 * g * r1)
        c = (1 + g * g - q * q) / (2 * g)
    else:
        c = 1 - 2 * r1
    s = np.sqrt(max(0.0, 1 - c * c))
    a = 6.2831853 * r2
    sa, ca = np.sin(a) * s, np.cos(a) * s
    if abs(dy) < 0.99:
        n = 1 / np.sqrt(dz * dz + dx * dx)
        ux, uz = dz * n, -dx * n
        wx, wy, wz = dy * uz, dz * ux - dx * uz, -dy * ux
        return dz * c + uz * ca + wz * sa, dy * c + wy * sa, dx * c + ux * ca + wx * sa
    return sa, np.sign(dy) * c, ca


@njit(inline="always", fastmath=True, cache=True)
def _fase(c, g):
    return (1 - g * g) / (1 + g * g - 2 * g * c) ** 1.5


@njit(inline="always", fastmath=True, cache=True)
def _passeia(v, vazio, sol_v, sol, cima, sigma, albedo, g, ceu, chao, desvios, roda, z, y, x, dz, dy, dx, e):
    """Um caminho de luz ao contrário, a partir do primeiro encontro com a nuvem. Devolve o que veio do sol, do céu e do chão.
    Com `roda`, o volume se repete para os lados e continua para baixo sem fim: o fundo devolve a luz como um espelho."""
    nz, ny, nx = v.shape
    nh, nv = ceu.shape
    inv = np.float32(1 / 255.0)
    s_sol = s_ceu = s_chao = 0.0
    peso = 1.0
    for b in range(desvios):
        peso *= albedo
        gb = g if b < 5 else 0.0
        c = dz * sol[2] + dy * sol[1] + dx * sol[0]
        t = _le(sol_v, z * 0.5 - 0.25, y * 0.5 - 0.25, x * 0.5 - 0.25) if not roda else _le_roda(sol_v, z * 0.5 - 0.25, y * 0.5 - 0.25, x * 0.5 - 0.25)
        if b >= 5:
            t *= 1 - g
        if t < 30:
            s_sol += peso * _fase(c, gb) * np.exp(-t)
        e, r1 = _dado(e)
        e, r2 = _dado(e)
        dz, dy, dx = _desvia(dz, dy, dx, gb, r1, r2)
        # Depois de alguns desvios a direção já não importa: passos mais longos dão a mesma luz.
        sg = sigma if b < 5 else sigma * (1 - g)
        saiu = False
        while True:
            if roda:
                z = z % nz; x = x % nx
                if y < 0:
                    y, dy = -y, -dy
            if z < 0 or y < 0 or x < 0 or z >= nz or y > ny - 1 or x >= nx:
                saiu = True
                break
            livre = vazio[int(z) >> 2, int(y) >> 2, int(x) >> 2]
            if livre > 1:
                z += dz * livre; y += dy * livre; x += dx * livre
                continue
            e, r1 = _dado(e)
            p = -np.log(1 - r1 * 0.9999999) / sg
            z += dz * p; y += dy * p; x += dx * p
            if roda:
                z = z % nz; x = x % nx
                if y < 0:
                    y, dy = -y, -dy
            if z < 0 or y < 0 or x < 0 or z >= nz or y > ny - 1 or x >= nx:
                saiu = True
                break
            e, r1 = _dado(e)
            if r1 < v[int(z), int(y), int(x)] * inv:
                break
        if saiu:
            alto = dz * cima[2] + dy * cima[1] + dx * cima[0]
            if alto < 0:
                s_chao += peso * chao
            else:
                h = min(nh - 1, int(alto * nh))
                q = int((np.arctan2(dx, -dz) / 6.2831853 + 0.5) * nv) % nv
                s_ceu += peso * ceu[h, q]
            break
        if b > 12:
            e, r1 = _dado(e)
            if r1 > 0.96:
                break
            peso /= 0.96
    return s_sol, s_ceu, s_chao, e


@njit(inline="always", fastmath=True, cache=True)
def _le_roda(v, z, y, x):
    """Como `_le`, num volume que se repete em z e em x."""
    nz, ny, nx = v.shape
    y = min(max(y, 0.0), ny - 1.001)
    k, j, i = int(np.floor(z)), int(y), int(np.floor(x))
    u, t, s = np.float32(z - k), np.float32(y - j), np.float32(x - i)
    k, k2, i, i2 = k % nz, (k + 1) % nz, i % nx, (i + 1) % nx
    a = (v[k, j, i] * (1 - s) + v[k, j, i2] * s) * (1 - t) + (v[k, j + 1, i] * (1 - s) + v[k, j + 1, i2] * s) * t
    b = (v[k2, j, i] * (1 - s) + v[k2, j, i2] * s) * (1 - t) + (v[k2, j + 1, i] * (1 - s) + v[k2, j + 1, i2] * s) * t
    return a * (1 - u) + b * u


@njit(inline="always", cache=True)
def _semente(j, i, s):
    e = np.uint64(j) * np.uint64(0x9E3779B97F4A7C15) ^ np.uint64(i) * np.uint64(0xC2B2AE3D27D4EB4F) ^ np.uint64(s + 1) * np.uint64(0x165667B19E3779F9)
    e = (e ^ (e >> np.uint64(31))) * np.uint64(0x94D049BB133111EB)
    return e ^ (e >> np.uint64(29)) | np.uint64(1)


@njit(parallel=True, fastmath=True, cache=True)
def _retrato(v, vazio, sol_v, sol, cima, sigma, albedo, g, ceu, chao, amostras, desvios, semente, pistas):
    """Olha ao longo de -z. Devolve a luz sorteada, a cobertura, a profundidade e as pistas sem ruído."""
    nz, ny, nx = v.shape
    np_ = len(pistas)
    luz = np.zeros((ny, nx, 3), np.float32)
    certo = np.zeros((ny, nx, 3 + np_), np.float32)
    for j in prange(ny):
        fila = np.zeros(nz, np.float32)
        for i in range(nx):
            t, ja, fundo, alto = 0.0, 1.0, 0.0, 0.0
            for m in range(nz):
                k = nz - 1 - m
                d = v[k, j, i]
                if d:
                    t += d * (sigma / 255)
                    a = np.exp(-t)
                    w = ja - a
                    ja = a
                    fundo += w * k
                    s = _le(sol_v, k * 0.5 - 0.25, j * 0.5 - 0.25, i * 0.5 - 0.25)
                    for q in range(np_):
                        certo[j, i, 3 + q] += w * np.exp(-s * pistas[q])
                fila[m] = 1 - ja
            cobre = 1 - ja
            certo[j, i, 0] = cobre
            if cobre < 0.002:
                continue
            certo[j, i, 1] = fundo / cobre
            for q in range(np_):
                certo[j, i, 3 + q] /= cobre
            e = _semente(j, i, semente)
            m = 0
            for n in range(amostras):
                e, r = _dado(e)
                alvo = (n + r) / amostras * cobre
                while m < nz - 1 and fila[m] < alvo:
                    m += 1
                antes = fila[m - 1] if m > 0 else 0.0
                z = nz - m - (alvo - antes) / max(fila[m] - antes, 1e-6)
                e, r1 = _dado(e)
                e, r2 = _dado(e)
                a, b, c, e = _passeia(v, vazio, sol_v, sol, cima, sigma, albedo, g, ceu, chao, desvios, False, min(max(z, 0.0), nz - 0.01), j + r1, i + r2, -1.0, 0.0, 0.0, e)
                luz[j, i, 0] += a; luz[j, i, 1] += b; luz[j, i, 2] += c
            luz[j, i] /= amostras
    return luz, certo


def _livre(v):
    """Distância, em pontos, que se pode andar sem encontrar nuvem. Um número para cada 4 x 4 x 4 pontos."""
    nz, ny, nx = v.shape
    cheio = np.zeros(((nz + 3) // 4, (ny + 3) // 4, (nx + 3) // 4), bool)
    for a in range(4):
        for b in range(4):
            for c in range(4):
                p = v[a::4, b::4, c::4] > 0
                cheio[: p.shape[0], : p.shape[1], : p.shape[2]] |= p
    return np.maximum(0, ndimage.distance_transform_edt(~cheio) * 4 - 7.5).astype(np.float32)


def limpa(ruidosa, pistas, peso, raio):
    """Tira o chuvisco: em volta de cada ponto, a luz sorteada é ajustada a uma soma das pistas, que não têm ruído.
    O detalhe da imagem fica sendo o da forma da nuvem; do sorteio só sobra quanto cada pista vale ali."""
    X = np.stack([np.ones_like(peso), *pistas], -1)
    media = lambda a: ndimage.gaussian_filter(a, raio, mode="nearest", truncate=2.5)
    n = X.shape[-1]
    A = np.empty(peso.shape + (n, n), np.float64)
    for a in range(n):
        for b in range(a, n):
            A[..., a, b] = A[..., b, a] = media(peso * X[..., a] * X[..., b])
    A += np.eye(n) * (1e-5 + 3e-3 * A[..., :1, :1]) * np.r_[0.0, np.ones(n - 1)][:, None]
    A[..., 0, 0] += 1e-5
    fora = np.empty_like(ruidosa)
    for c in range(ruidosa.shape[-1]):
        B = np.stack([media(peso * X[..., a] * ruidosa[..., c]) for a in range(n)], -1)
        coef = np.linalg.solve(A, B[..., None])[..., 0]
        # O ajuste de cada vizinho também vale aqui: a média deles não deixa emenda.
        coef = np.stack([media(peso * coef[..., a]) for a in range(n)], -1) / (media(peso)[..., None] + 1e-6)
        fora[..., c] = (coef * X).sum(-1)
    return np.maximum(fora, 0)


def olho(lado, alto):
    """Eixos da câmera que vê a nuvem de `lado` graus (positivo: à direita dela) e de `alto` graus acima: direita, cima e frente."""
    a, e = np.deg2rad(lado), np.deg2rad(alto)
    direita = np.array([np.cos(a), 0, -np.sin(a)])
    frente = np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)])
    return np.stack([direita, np.cross(frente, direita), frente])


def ilumina(v, sigma=0.25, albedo=0.998, g=0.5, olhar=(0, 0), ceu=None, chao=0.5, amostras=32, desvios=150, semente=1, raio=5):
    """Fotografa um volume com o sol do jogo, visto de `olhar` (graus, como em `olho`). Devolve sol, ceu, chao, cobre e fundo (0 a 1,
    1 é o mais perto da câmera), cada um com a linha 0 embaixo."""
    base = olho(*olhar)
    de, cima = base @ SOL_FOLHA, base @ np.array([0, 1.0, 0])
    ceu = np.ones((8, 16), np.float32) if ceu is None else np.asarray(ceu, np.float32)
    s = _sombra(v, de, sigma, False)
    luz, certo = _retrato(v, _livre(v), s, de, cima, sigma, albedo, g, ceu, chao, amostras, desvios, semente, PISTAS)
    cobre, fundo = certo[..., 0], certo[..., 1] / v.shape[0]
    luz = limpa(luz, [*np.moveaxis(certo[..., 3:], -1, 0), fundo], cobre, raio)
    return dict(sol=luz[..., 0], ceu=luz[..., 1], chao=luz[..., 2], cobre=cobre, fundo=fundo)


# ---------------------------------------------------------------- mar

@njit(parallel=True, fastmath=True, cache=True)
def _enche(altura, gomo, mole, vento, ny, grao, semente):
    """Volume do topo do mar: nuvem cheia até `altura`, com gomos que saltam `gomo` pontos e a superfície desfeita onde `mole`.
    `vento` é de onde veio a nuvem de cada coluna, (z, x) em pontos: os gomos são arrastados por ele e seguem os redemoinhos."""
    nz, nx = altura.shape
    fora = np.zeros((nz, ny, nx), np.uint8)
    pz, px = int(nz / grao + 0.5), int(nx / grao + 0.5)
    for k in prange(nz):
        for i in range(nx):
            h, g, m = altura[k, i], gomo[k, i], mole[k, i]
            z, x = vento[k, i, 0] / grao, vento[k, i, 1] / grao
            for j in range(ny):
                a = h - j
                if a > g * 1.5 + 6:
                    fora[k, j, i] = 255
                    continue
                if a < -g * 1.5 - 6:
                    break
                y = j / grao
                wx = _liso(z * 0.5, y * 0.5, x * 0.5, semente + 5, pz // 2, px // 2) * 0.5
                wz = _liso(z * 0.5, y * 0.5, x * 0.5, semente + 6, pz // 2, px // 2) * 0.5
                b = _bolhas(z + wz, y, x + wx, semente, pz, px)
                c = _bolhas(z * 2 + wz, y * 2, x * 2 + wx, semente + 3, pz * 2, px * 2)
                d = _bolhas(z * 4, y * 4, x * 4 + wx, semente + 4, pz * 4, px * 4)
                a += g * ((b - 0.6) * 1.7 + (c - 0.5) * 0.8 + (d - 0.5) * 0.4)
                fora[k, j, i] = np.uint8(min(max(a / (1.2 + 5 * m) + 0.3, 0.0), 1.0) * 255 * (1 - 0.5 * m))
    return fora


@njit(parallel=True, fastmath=True, cache=True)
def _tapete(v, vazio, sol_v, sol, cima, olhar, sigma, albedo, g, ceu, chao, amostras, desvios, semente, pistas, k0, k1):
    """Como `_retrato`, mas olhando o mar de cima: a imagem é o próprio mapa, (z, x). `olhar` é a direção da câmera do jogo."""
    nz, ny, nx = v.shape
    np_ = len(pistas)
    luz = np.zeros((k1 - k0, nx, 3), np.float32)
    certo = np.zeros((k1 - k0, nx, 2 + np_), np.float32)
    for k in prange(k0, k1):
        fila = np.zeros(ny, np.float32)
        for i in range(nx):
            t, ja, alto = 0.0, 1.0, 0.0
            for m in range(ny):
                j = ny - 1 - m
                d = v[k, j, i]
                if d and ja > 1e-4:
                    t += d * (sigma / 255)
                    a = np.exp(-t)
                    w = ja - a
                    ja = a
                    alto += w * j
                    s = _le_roda(sol_v, k * 0.5 - 0.25, j * 0.5 - 0.25, i * 0.5 - 0.25)
                    for q in range(np_):
                        certo[k - k0, i, 2 + q] += w * np.exp(-s * pistas[q])
                fila[m] = 1 - ja
            cobre = 1 - ja
            certo[k - k0, i, 0] = cobre
            certo[k - k0, i, 1] = alto / max(cobre, 1e-3)
            for q in range(np_):
                certo[k - k0, i, 2 + q] /= max(cobre, 1e-3)
            e = _semente(k, i, semente)
            m = 0
            for n in range(amostras):
                e, r = _dado(e)
                alvo = (n + r) / amostras * cobre
                while m < ny - 1 and fila[m] < alvo:
                    m += 1
                antes = fila[m - 1] if m > 0 else 0.0
                y = ny - m - (alvo - antes) / max(fila[m] - antes, 1e-6)
                e, r1 = _dado(e)
                e, r2 = _dado(e)
                a, b, c, e = _passeia(v, vazio, sol_v, sol, cima, sigma, albedo, g, ceu, chao, desvios, True, k + r1, min(max(y, 0.0), ny - 1.01), i + r2, olhar[2], olhar[1], olhar[0], e)
                luz[k - k0, i, 0] += a; luz[k - k0, i, 1] += b; luz[k - k0, i, 2] += c
            luz[k - k0, i] /= amostras
    return luz, certo


def mar(altura, gomo, mole, vento, ny, grao=8, sigma=0.6, albedo=0.998, g=0.5, ceu=None, amostras=8, desvios=120, semente=1, raio=5):
    """Luz no topo de um mar de nuvens que se repete em z e em x. Tudo em pontos do volume; `altura`, `gomo`, `mole` e `vento` são os
    de `_enche`. Devolve sol, ceu e altura, com a forma (z, x)."""
    v = _enche(altura.astype(np.float32), gomo.astype(np.float32), mole.astype(np.float32), vento.astype(np.float32), ny, grao, semente)
    ceu = np.ones((8, 16), np.float32) if ceu is None else np.asarray(ceu, np.float32)
    s = _sombra(v, SOL, sigma, True)
    vazio = _livre(v)
    # A câmera do jogo olha para a frente e um pouco para baixo.
    olhar = np.array([0, -np.sin(0.3), -np.cos(0.3)])
    nz, nx = altura.shape
    fora = np.zeros((nz, nx, 3), np.float32)
    certo = np.zeros((nz, nx, 2 + len(PISTAS)), np.float32)
    for k in range(0, nz, 256):
        fora[k:k + 256], certo[k:k + 256] = _tapete(v, vazio, s, SOL, np.array([0, 1.0, 0]), olhar, sigma, albedo, g, ceu, 0.0, amostras, desvios, semente, PISTAS, k, min(nz, k + 256))
    # A limpeza é feita em pedaços, com folga e dando a volta nas beiradas, para não gastar memória nem deixar emenda.
    limpo = np.zeros((nz, nx, 2), np.float32)
    B, F = 256, raio * 6
    jx = np.arange(-F, nx + F) % nx
    for k in range(0, nz, B):
        jz = np.arange(k - F, min(nz, k + B) + F) % nz
        c = certo[jz][:, jx]
        r = limpa(fora[jz][:, jx, :2], [*np.moveaxis(c[..., 2:], -1, 0), c[..., 1] / ny], c[..., 0], raio)
        limpo[k:k + B] = r[F:-F, F:-F]
    return dict(sol=limpo[..., 0], ceu=limpo[..., 1], altura=certo[..., 1])


# ---------------------------------------------------------------- faixas e redemoinhos

def fluido(forma, passo, jatos, giros, turbulencia, tempo, quadros, semente=1, freio=0.0, prende=0.02):
    """Simula um fluido plano que se repete nos dois sentidos (método espectral, sem emenda) e devolve a velocidade em cada quadro.

    `forma` é (linhas, colunas) e `passo` o lado de cada ponto em metros. `jatos(x)` é a velocidade das correntes ao longo de z em
    função de x. `giros` são redemoinhos já formados: (x, z, raio, força). `turbulencia` é (força, tamanho) da agitação do começo.
    """
    nz, nx = forma
    acaso = np.random.default_rng(semente)
    x = (np.arange(nx) + 0.5) * passo - nx * passo / 2
    z = (np.arange(nz) + 0.5) * passo - nz * passo / 2
    kx = 2 * np.pi * fft.rfftfreq(nx, passo)[None, :]
    kz = 2 * np.pi * fft.fftfreq(nz, passo)[:, None]
    k2 = kx ** 2 + kz ** 2
    inv = np.divide(1, k2, out=np.zeros_like(k2), where=k2 > 0)
    # Corta as ondas que a grade não representa direito e apaga devagar as menores.
    corta = (np.abs(kx) < kx.max() * 2 / 3) & (np.abs(kz) < np.abs(kz).max() * 2 / 3)
    ida = lambda a: fft.rfft2(a, workers=2)
    volta = lambda a: fft.irfft2(a, s=forma, workers=2)
    # u é a velocidade em x e w em z; o rodopio é dw/dx - du/dz.
    w0 = jatos(x)
    faixa = ida(np.broadcast_to(w0, forma)) * 1j * kx
    o = faixa.copy()
    rodas = np.zeros(forma)
    for gx, gz, r, f in giros:
        dx = (x[None, :] - gx + nx * passo / 2) % (nx * passo) - nx * passo / 2
        dz = (z[:, None] - gz + nz * passo / 2) % (nz * passo) - nz * passo / 2
        rodas += f * 2 / r * np.exp(-(dx ** 2 + dz ** 2) / r ** 2)
    o += ida(rodas - rodas.mean())
    forca, tamanho = turbulencia
    k0 = 2 * np.pi / tamanho
    ruido = ida(acaso.normal(size=forma)) * np.exp(-(np.sqrt(k2) / k0 - 1) ** 2 / 0.18)
    ruido[0, 0] = 0
    vel = volta(ruido * inv * 1j * kx)
    o += ruido * forca / vel.std()
    o *= corta
    visc = 6.0 * (k2 / k2[corta].max()) ** 4

    def taxa(o):
        u, w = volta(-1j * kz * -inv * o), volta(1j * kx * -inv * o)
        return u, w, -ida(u * volta(1j * kx * o) + w * volta(1j * kz * o)) * corta - freio * o + prende * (faixa - o) * (np.abs(kz) == 0)

    historia, t, dtq = [], 0.0, tempo / quadros
    for q in range(quadros):
        ate = (q + 1) * dtq
        primeiro = True
        while t < ate - 1e-9:
            u, w, a = taxa(o)
            if primeiro:
                historia.append(np.stack([u, w], -1).astype(np.float16))
                primeiro = False
            pressa = max(np.abs(u).max(), np.abs(w).max()) / passo
            dt = min(0.55 / pressa, ate - t)
            e = np.exp(-visc * pressa * dt)
            _, _, b = taxa((o + dt * a) * e)
            o = (o + 0.5 * dt * a) * e + 0.5 * dt * b
            t += dt
    u, w, _ = taxa(o)
    historia.append(np.stack([u, w], -1).astype(np.float16))
    return np.stack(historia), dtq


@njit(parallel=True, fastmath=True, cache=True)
def _volta_no_tempo(v, dt, passo, forma, quadros, sub):
    """De onde veio cada ponto do quadro final: segue a velocidade gravada de trás para a frente. Sem borrar nada, por mais fino o fio."""
    nq, nz, nx, _ = v.shape
    mz, mx = forma
    fora = np.zeros((mz, mx, 2), np.float32)
    ez, ex = nz / mz, nx / mx
    k = np.float32(dt / passo / sub)
    for j in prange(mz):
        for i in range(mx):
            z, x = np.float32((j + 0.5) * ez), np.float32((i + 0.5) * ex)
            for q in range(nq - 1, nq - 1 - quadros, -1):
                for s in range(sub):
                    a = (s + 0.5) / sub
                    u, w = _vel(v, q, a, z, x, nz, nx)
                    u, w = _vel(v, q, a, z - 0.5 * k * w, x - 0.5 * k * u, nz, nx)
                    z -= k * w
                    x -= k * u
            fora[j, i, 0], fora[j, i, 1] = z * passo - nz * passo / 2, x * passo - nx * passo / 2
    return fora


@njit(inline="always", fastmath=True, cache=True)
def _vel(v, q, a, z, x, nz, nx):
    z, x = z - 0.5, x - 0.5
    j, i = int(np.floor(z)), int(np.floor(x))
    t, s = z - j, x - i
    j, j2, i, i2 = j % nz, (j + 1) % nz, i % nx, (i + 1) % nx
    u = w = np.float32(0)
    for m, p in ((q, 1 - a), (q - 1, a)):
        c = (1 - t) * (1 - s) * p; d = (1 - t) * s * p; e = t * (1 - s) * p; f = t * s * p
        u += v[m, j, i, 0] * c + v[m, j, i2, 0] * d + v[m, j2, i, 0] * e + v[m, j2, i2, 0] * f
        w += v[m, j, i, 1] * c + v[m, j, i2, 1] * d + v[m, j2, i, 1] * e + v[m, j2, i2, 1] * f
    return u, w


def ondas(forma, lados, comprimentos, semente):
    """Ruído que se repete, com média 0 e desvio 1: soma de ondas (comprimento em x, comprimento em z, força), em metros."""
    (nz, nx), (lx, lz) = forma, lados
    kx, kz = fft.rfftfreq(nx, lx / nx)[None], fft.fftfreq(nz, lz / nz)[:, None]
    peso = sum(f * np.exp(-(np.sqrt((kx * cx) ** 2 + (kz * cz) ** 2) - 1) ** 2 / 0.25) * np.sqrt(cx * cz) for cx, cz, f in comprimentos)
    a = fft.irfft2(fft.rfft2(np.random.default_rng(semente).normal(size=forma)) * peso, s=forma)
    return ((a - a.mean()) / a.std()).astype(np.float32)


def sobre(campo, onde, lados):
    """Lê um campo que se repete nos pontos `onde`, (z, x) em metros a partir do meio."""
    (nz, nx), (lx, lz) = campo.shape, lados
    return ndimage.map_coordinates(campo, [(onde[..., 0] / lz + 0.5) * nz - 0.5, (onde[..., 1] / lx + 0.5) * nx - 0.5], order=1, mode="grid-wrap")


def origem(historia, dt, passo, forma, quadros, sub=2):
    """Onde estava, `quadros` atrás, a nuvem que hoje está em cada ponto: (z, x) em metros. É com isto que se pinta o corante."""
    return _volta_no_tempo(historia.astype(np.float32), dt, passo, forma, quadros, sub)


# ---------------------------------------------------------------- folhas

def claridade(r):
    """Luz guardada na folha, de 0 a 1: o mar liso ao sol fica no meio, a face virada para o sol perto de 1, a sombra funda perto de 0."""
    return 1 - np.exp(-1.7 * (0.25 * r["sol"] + 0.12 * r["ceu"] + 0.10 * r.get("chao", 0)))


def _recorte(r):
    """Quanto o céu ilumina cada face: ele é mais claro à direita e no alto. Sem isto a sombra de uma nuvem seria lisa, sem volume."""
    w = r["cobre"].shape[1]
    lento = w / 320
    peso = ndimage.gaussian_filter(r["cobre"], lento) + 1e-3
    frente = ndimage.gaussian_filter(r["fundo"] * r["cobre"], lento) / peso * r["grosso"] * w
    dy, dx = np.gradient(frente)
    face = (-0.62 * dx - 0.5 * dy + 0.6) / np.sqrt(1 + dx * dx + dy * dy)
    return 0.45 + 1.15 * np.clip(0.25 + 0.75 * face, 0, 1)


def _realca(luz, peso):
    """Devolve aos gomos o contraste que a luz espalhada lá dentro lavou: de longe, é ele que diz couve-flor e não algodão."""
    s = luz.shape[1] / 60
    lento = ndimage.gaussian_filter(luz * peso, s) / (ndimage.gaussian_filter(peso, s) + 1e-3)
    return luz + 0.7 * (luz - lento) * peso


def _espalha(a, peso):
    """Continua a imagem para fora da nuvem. Sem isto, as miniaturas da textura misturariam a beirada com preto."""
    saida = np.where(peso > 0.25, a, 0)
    feito = peso > 0.25
    for raio in (2, 6, 18, 50, 150):
        b, c = ndimage.gaussian_filter(a * peso, raio), ndimage.gaussian_filter(peso, raio)
        novo = ~feito & (c > 0.02)
        saida[novo] = (b / (c + 1e-9))[novo]
        feito |= novo
    saida[~feito] = (a * peso).sum() / (peso.sum() + 1e-9)
    return saida


def folha(nuvens, largura, pasta, colunas=12, folga=12):
    """Junta as nuvens numa imagem só, em três tamanhos, e escreve `nuvens.json` com o lugar de cada uma.

    `nuvens` é {nome: resultado de `ilumina` mais `grosso`, o fundo do volume em fração da largura, e `giro`, os graus que o
    olhar girou em volta dela}. As imagens têm um canal só:
    uma para a luz, outra para a forma e uma pequena para a profundidade; a cor é de cada mundo e fica no jogo."""
    import json
    from PIL import Image
    nomes = sorted(nuvens, key=lambda n: -nuvens[n]["cobre"].shape[0])
    lugar, x, y, alto = {}, 0, 0, 0
    for n in nomes:
        h, w = nuvens[n]["cobre"].shape
        if x + w + 2 * folga > largura:
            x, y, alto = 0, y + alto, 0
        lugar[n] = (x + folga, y + folga)
        x, alto = x + w + 2 * folga, max(alto, h + 2 * folga)
    # Os três tamanhos são 1/3, 2/3 e inteiro: a altura também tem que dividir por 3.
    altura = (y + alto + 47) // 48 * 48
    luz, forma, fundo = np.full((altura, largura), 0.4, np.float32), np.zeros((altura, largura), np.float32), np.full((altura, largura), 0.5, np.float32)
    dados = {}
    for n in nomes:
        r = nuvens[n]
        h, w = r["cobre"].shape
        i, j = lugar[n]
        # No volume a linha 0 é a de baixo; na imagem, a de cima.
        cobre = r["cobre"][::-1]
        q = np.s_[j - folga:j + h + folga, i - folga:i + w + folga]
        borda = ((folga, folga), (folga, folga))
        peso = np.pad(cobre, borda)
        clara = _realca(claridade({**r, "ceu": r["ceu"] * _recorte(r)})[::-1], cobre)
        luz[q] = _espalha(np.pad(clara, borda, mode="edge"), peso)
        fundo[q] = _espalha(np.pad(r["fundo"][::-1], borda, mode="edge"), peso)
        forma[j:j + h, i:i + w] = cobre
        nx, ny = colunas, max(2, round(h / w * colunas))
        cheio = ["1" if cobre[h * b // ny:-(-h * (b + 1) // ny), w * a // nx:-(-w * (a + 1) // nx)].max() > 0.012 else "0" for b in range(ny) for a in range(nx)]
        dados[n] = dict(at=[round(v, 6) for v in (i / largura, j / altura, (i + w) / largura, (j + h) / altura)], shape=[round(h / w, 4), round(float(r["grosso"]), 4)], turn=r["giro"], grid=[nx, ny], cells="".join(cheio))
    imagem = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    for nivel, q in enumerate((82, 82, 84)):
        tamanho = (largura * (nivel + 1) // 3, altura * (nivel + 1) // 3)
        imagem(luz).resize(tamanho, Image.LANCZOS).save(f"{pasta}/nuvens-luz-{nivel}.webp", quality=q, method=6)
        imagem(forma).resize(tamanho, Image.LANCZOS).save(f"{pasta}/nuvens-forma-{nivel}.webp", quality=q, method=6)
    imagem(ndimage.gaussian_filter(fundo, 6)).resize((largura // 8, altura // 8), Image.BOX).save(f"{pasta}/nuvens-fundo.webp", quality=90, method=6)
    with open(f"{pasta}/nuvens.json", "w") as f:
        json.dump(dados, f, separators=(",", ":"))
    return largura, altura
