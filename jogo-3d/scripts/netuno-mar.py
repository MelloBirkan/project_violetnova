"""O mar de Netuno: correntes de luz presas na nuvem, fiapos de metano com a sombra deles, a Grande Mancha Escura e as nuvens de pé.

  NUMBA_NUM_THREADS=2 python netuno-mar.py <pasta de trabalho> [corrente] [desenho] [mar] [imagens] [folha]

Sem etapas, refaz tudo. Cada etapa guarda o que fez na pasta de trabalho e escreve os arquivos em public/mundos/netuno.
Os volumes das nuvens de pé são os de Júpiter: antes de `folha`, rode `jupiter-mar.py <a mesma pasta> nuvens`. Aqui só a luz muda.
Nada vem de fora.
"""
import sys
import time
from pathlib import Path

import numba as nb
import numpy as np
from PIL import Image
from scipy import ndimage

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import nuvens as N  # noqa: E402

TRABALHO = Path(sys.argv[1])
ETAPAS = sys.argv[2:] or ["corrente", "desenho", "mar", "imagens", "folha"]
PASTA = AQUI.parent / "public/mundos/netuno"

# Metros que o desenho cobre antes de se repetir: de través e ao longo do voo. O voo passa por x = 0.
LADOS = (256, 512)
# Altura do preto e do branco do relevo, em metros. Os mesmos números de src/worlds/netuno/index.ts.
RELEVO = (-2.0, 4.0)
# Lado de cada ponto do volume do mar, em metros, e nível médio do topo, em pontos.
PONTO, NIVEL = 0.25, 9
# As correntes de luz, poucas e grandes: o escuro em volta é que faz a luz valer. De onde saem (x, z), para que lado (graus, 0 é para a
# direita e 90 para a câmera), quantos metros correm, de quantos em quantos serpenteiam, quanto, em radianos, quantas voltas dão ao se
# enrolar no fim, e a meia largura do feixe. As cinco primeiras cruzam o caminho da nave, uma depois da outra: na tela em pé só se vê o mar
# que está embaixo dela. Serpenteiam como um rio de planície: o rumo, e não o lugar, é que vai e volta.
CORRENTES = [(-20, -250, 70, 150, 76, 1.35, 0.6, 3.6), (24, -140, 112, 150, 80, 1.4, -0.6, 3.2), (-26, -40, 62, 160, 84, 1.4, 0.6, 3.6),
             (28, 60, 118, 150, 78, 1.35, -0.65, 3.2), (-22, 150, 68, 150, 80, 1.4, 0.6, 3.4),
             (72, -226, 70, 140, 80, 1.2, 0.7, 4.8), (116, -40, 100, 150, 86, 1.25, -0.6, 5.2), (-106, 30, 50, 140, 76, 1.3, -0.65, 4.8), (82, 120, 60, 120, 72, 1.2, 0.7, 4.6)]
# A Grande Mancha Escura: centro e meias medidas. Deitada no sentido das faixas, como no planeta.
MANCHA = (-82, -130, 42, 25)
# Fiapos de metano: centro (x, z), meio comprimento, e altura em metros, que diz onde a sombra cai.
FIAPOS = [(48, -226, 46, 5), (40, -217, 30, 5), (-62, -18, 52, 6), (-70, -9, 38, 6), (-52, 0, 26, 5), (66, 96, 44, 5), (58, 105, 50, 6), (-66, 150, 48, 6), (-58, 158, 30, 5),
          (-96, 236, 26, 5), (104, 140, 24, 5)]
# Por metro de altura, quanto a sombra anda para a direita e para a frente: o mesmo sol do jogo.
SOMBRA = (1.72, -1.44)


def grava(a, nome, qualidade=84):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(PASTA / nome, quality=qualidade, method=6)


def encolhe(a, k):
    return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k, *a.shape[2:]).mean((1, 3))


def degrau(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def borra(a, s):
    return ndimage.gaussian_filter(a, s, mode="wrap")


def volta(d, lado):
    """A menor distância num mundo que se repete."""
    return (d + lado / 2) % lado - lado / 2


def lugares(nz, nx):
    """x e z, em metros, do meio de cada ponto de uma imagem do mar."""
    return (np.arange(nx)[None] + 0.5) / nx * LADOS[0] - LADOS[0] / 2, (np.arange(nz)[:, None] + 0.5) / nz * LADOS[1] - LADOS[1] / 2


def caminho(x, z, rumo, comprido, onda, ginga, enrola, _):
    """A linha do meio de uma corrente: pontos a cada 10 cm, (z, x), e o rumo em cada um."""
    s = np.arange(0, comprido, 0.1)
    t = s / comprido
    # Começa quase reta, ginga cada vez mais e termina num caracol.
    a = np.radians(rumo) + ginga * np.sin(2 * np.pi * s / onda) * degrau(0, 0.3, t) * (1 - 0.6 * degrau(0.7, 1, t)) + 2 * np.pi * enrola * np.clip((t - 0.5) / 0.5, 0, 1) ** 2
    return np.column_stack([z + np.cumsum(np.sin(a)) * 0.1, x + np.cumsum(np.cos(a)) * 0.1]), a


def corrente():
    """Para onde o mar corre em cada ponto: as faixas do planeta, que atravessam o voo, as correntes de luz e o giro da Mancha."""
    nz, nx = 1024, 512
    x, z = lugares(nz, nx)
    k = 2 * np.pi / LADOS[1]
    v = np.zeros((nz, nx, 2), np.float32)
    v[..., 1] = 0.5 * np.sin(3 * k * z + 0.5) + 0.3 * np.sin(5 * k * z + 2)
    # Turbulência larga, que entorta as faixas.
    p = 3 * N.ondas((nz, nx), LADOS, [(70, 70, 1.0), (34, 34, 0.35)], 5)
    v[..., 0] += (np.roll(p, -1, 1) - np.roll(p, 1, 1)) * 0.35
    v[..., 1] -= (np.roll(p, -1, 0) - np.roll(p, 1, 0)) * 0.35
    # Perto de uma corrente, tudo corre com ela.
    rumo, peso = np.zeros((nz, nx, 2)), np.zeros((nz, nx))
    for c in CORRENTES:
        pontos, a = caminho(*c)
        j, i = [((pontos[:, e] / LADOS[1 - e] + 0.5) * n).astype(int) % n for e, n in ((0, nz), (1, nx))]
        np.add.at(peso, (j, i), 1)
        np.add.at(rumo, (j, i), np.column_stack([np.sin(a), np.cos(a)]))
    rumo, peso = borra(rumo, (7, 7, 0)), borra(peso, 7)
    rumo /= np.linalg.norm(rumo, axis=-1, keepdims=True) + 1e-9
    v += (rumo - v) * degrau(0.002, 0.03, peso)[..., None]
    mx, mz = volta(x - MANCHA[0], LADOS[0]) / MANCHA[2], volta(z - MANCHA[1], LADOS[1]) / MANCHA[3]
    d = np.hypot(mx, mz) + 1e-6
    gira = 1.4 * np.stack(np.broadcast_arrays(mx * MANCHA[3] / MANCHA[2], -mz), -1) * np.exp(0.5 * (1 - d * d))[..., None]
    v += (gira - v) * degrau(1.7, 1.1, d)[..., None]
    np.save(TRABALHO / "corrente.npy", v.astype(np.float32))


@nb.njit(fastmath=True, cache=True)
def _fio(tela, pontos, brilho, grosso, lado_z, lado_x):
    """Risca uma linha de luz: em cada ponto (z, x), em metros, pinga um brilho redondo."""
    nz, nx = tela.shape
    por = nz / lado_z
    r = int(np.ceil(grosso * por * 2.5))
    k = 1 / (2 * (grosso * por) ** 2)
    for m in range(len(pontos)):
        cz, cx = (pontos[m, 0] / lado_z + 0.5) * nz - 0.5, (pontos[m, 1] / lado_x + 0.5) * nx - 0.5
        j0, i0 = int(np.round(cz)), int(np.round(cx))
        for j in range(j0 - r, j0 + r + 1):
            for i in range(i0 - r, i0 + r + 1):
                tela[j % nz, i % nx] += brilho[m] * np.exp(-((j - cz) ** 2 + (i - cx) ** 2) * k)


def falha(r, s, curto, longo):
    """O brilho ao longo de um fio: some e volta, e de vez em quando solta uma faísca."""
    onda = lambda m: np.sin(2 * np.pi * (s / (m * r.uniform(0.7, 1.4)) + r.random()))
    b = np.clip(0.6 + 0.4 * onda(longo) + 0.35 * onda(curto) * onda(curto * 2.3), 0.04, None)
    return b * (1 + 2.5 * (onda(curto * 0.6) * onda(curto * 0.37) > 0.9))


def feixe(tela, r, pontos, rumo, largura, brilho):
    """Mechas de fios que correm juntas em volta de uma linha, com escuro entre elas: na curva se abrem, na reta se apertam."""
    s = np.arange(len(pontos)) * 0.1
    t = s / s[-1]
    normal = np.column_stack([np.cos(rumo), -np.sin(rumo)])
    curva = ndimage.gaussian_filter1d(np.abs(np.gradient(rumo, 0.1)), 50)
    curva /= curva.max()
    # Nas duas pontas os fios se soltam, cada um para o seu lado.
    abre = largura * (0.5 + 1.1 * curva + 0.9 * degrau(0.75, 1, t) + 0.6 * degrau(0.25, 0, t))
    forte = (0.35 + 0.9 * curva) * degrau(0, 0.2, t) * degrau(1, 0.75, t)
    for mecha in np.linspace(-1.6, 1.6, 9) + r.normal(0, 0.1, 9):
        a, b = r.uniform(-0.25, 0.35), r.uniform(0.6, 1.25)
        for _ in range(9):
            o = mecha + r.normal(0, 0.08)
            mexe = sum(q * np.sin(2 * np.pi * (s / (m * r.uniform(0.7, 1.3)) + r.random())) for q, m in ((0.09, 30), (0.03, 9)))
            i, f = a + r.normal(0, 0.08), b + r.normal(0, 0.08)
            forca = brilho * np.exp(-mecha * mecha / 3) * r.lognormal(-0.3, 0.9) * forte * degrau(i, i + 0.2, t) * degrau(f, f - 0.2, t) * falha(r, s, 4, 22)
            viva = forca > 1e-3
            if viva.any():
                _fio(tela, (pontos + normal * ((o + mexe) * abre)[:, None])[viva], forca[viva], r.choice([0.085, 0.12, 0.3], p=[0.6, 0.3, 0.1]), *LADOS[::-1])
    # Riscos soltos em volta: um grão aceso que a corrente arrastou.
    for _ in range(int(s[-1] * 2.5)):
        n = r.integers(5, 26)
        i = r.integers(len(s) - n)
        risco = slice(i, i + n)
        _fio(tela, pontos[risco] + normal[risco] * (r.normal(0, 1.1) * abre[i]), r.uniform(0.1, 0.55) * np.sin(np.linspace(0.1, 3.1, n)), r.choice([0.085, 0.12]), *LADOS[::-1])


def desenho():
    v = np.load(TRABALHO / "corrente.npy")
    passo = LADOS[1] / v.shape[0]
    nz, nx = 4096, 2048
    x, z = lugares(nz, nx)
    r = np.random.default_rng(3)
    luz = np.zeros((nz, nx), np.float32)

    for c in CORRENTES:
        feixe(luz, r, *caminho(*c), c[-1], 0.2)
    np.save(TRABALHO / "luz.npy", luz)

    # De onde veio cada ponto: é a corrente que penteia as faixas e os fiapos.
    onde = N.origem(np.stack([v, v])[..., ::-1], 26.0, passo, (nz, nx), 1, 52)
    le = lambda semente, comprimentos: N.sobre(N.ondas((1024, 512), LADOS, comprimentos, semente), onde, LADOS)
    faixas = le(1, [(190, 60, 1.0), (90, 26, 0.7)])
    fino = le(2, [(50, 9, 1.0), (26, 5, 0.7)])
    po = le(3, [(9, 3, 1.0), (4, 1.6, 0.7)])
    # 0,20 é o azul mais claro das faixas e 0,30 a meia-noite.
    cor = np.clip(0.245 - 0.030 * faixas - 0.014 * fino - 0.006 * po, 0.13, 0.3)
    claro = degrau(-1.6, 1.8, faixas + 0.5 * fino + 0.25 * po)

    # A Mancha: um oval de meia-noite. Como nas fotos da Voyager 2, o metano branco só a acompanha de um lado, penteado pela mesma corrente.
    mx, mz = volta(x - MANCHA[0], LADOS[0]) / MANCHA[2], volta(z - MANCHA[1], LADOS[1]) / MANCHA[3]
    d = np.hypot(mx, mz) + 0.05 * fino + 0.03 * po
    dentro = degrau(1.02, 0.8, d)
    cor += (0.295 - cor) * dentro
    anel = np.exp(-((d - 1.1) / 0.075) ** 2) * degrau(0.2, 2.6, 0.7 * fino + 0.5 * po + 2.6 * mz)

    # Fiapos: fios compridos e paralelos, quase retos. A sombra é o mesmo fiapo, arrastado e borrado.
    branco, sombra = np.zeros((nz // 2, nx // 2), np.float32), np.zeros((nz // 2, nx // 2), np.float32)
    for cx, cz, meio, alto in FIAPOS:
        um = np.zeros_like(branco)
        for _ in range(int(meio * 2.4)):
            o, m, l = r.normal(0, 2.4), r.normal(0, meio * 0.35), meio * r.uniform(0.2, 0.9)
            q = np.arange(-l, l, 0.2)
            risca = np.column_stack([cz + o * (1 + 0.006 * (q + m)) + 0.05 * (q + m) + 0.25 * np.sin(q / 9 + o), cx + m + q])
            _fio(um, risca, 0.06 * np.exp(-abs(o) / 1.8) * r.lognormal(0, 0.6) * (1 - (q / l) ** 2) * falha(r, q, 6, 30), r.choice([0.14, 0.2, 0.5]), *LADOS[::-1])
        branco += um
        sombra += np.roll(borra(um, 3.5), (int(alto * SOMBRA[1] * 4), int(alto * SOMBRA[0] * 4)), (0, 1))
    amplia = lambda a: ndimage.zoom(a, 2, order=1, mode="grid-wrap", grid_mode=True)
    metano = np.maximum(1 - np.exp(-0.8 * amplia(branco) * np.exp(0.5 * fino + 0.3 * po)), anel * 0.85)
    sombra = 1 - np.exp(-1.6 * amplia(sombra))
    cor += (0.03 - cor) * metano * degrau(-0.1, 0.5, metano + 0.12 * po)

    # A luz dos fios: o miolo claro, um corpo azul em volta e um clarão largo que se apaga na nuvem. Onde eles se amontoam cada um vale
    # menos: somados, virariam uma chapa branca.
    acesa = 1 - np.exp(-1.5 * (luz + 0.3 * borra(luz, 3)) / (1 + 2.5 * borra(luz, 12)))
    corpo = 1 - np.exp(-0.9 * borra(luz, 10))
    clarao = 1 - np.exp(-1.1 * borra(luz, 34))
    alvo = 0.3 + 0.06 * clarao + 0.08 * corpo + 0.2 * acesa
    peso = np.clip(1.6 * clarao + 0.8 * corpo + acesa, 0, 1)
    cor += (alvo - cor) * peso
    partes = dict(claro=claro, metano=metano, sombra=sombra, mancha=dentro, anel=anel, luz=corpo, onde=onde)
    np.savez(TRABALHO / "desenho.npz", **{k: encolhe(a, 2).astype(np.float32) for k, a in partes.items()})
    print("tom", np.percentile(cor, [0.5, 5, 25, 50, 75, 95, 99.5]).round(3), "média", cor.mean().round(3))
    for nivel, k in enumerate((4, 2, 1)):
        grava(encolhe(cor, k), f"mar-desenho-{nivel}.webp", 84)

    # Para onde corre: R em x, G em z, 128 parado. B: onde há luz ou a Mancha, que a névoa deixa à mostra.
    calma = encolhe(borra(np.maximum(degrau(0.05, 0.5, encolhe(clarao, 8)), encolhe(dentro, 8)), 5), 2)
    giro = encolhe(v, 4)[..., ::-1]
    giro = giro / np.abs(giro).max() * 0.5 + 0.5
    Image.fromarray((np.dstack([giro, calma]) * 255 + 0.5).astype(np.uint8)).save(PASTA / "mar-giro.webp", lossless=True, method=6)


def mar():
    """A luz do topo do mar: liso nas correntes e na Mancha, encaroçado entre elas."""
    f = dict(np.load(TRABALHO / "desenho.npz"))
    n = f["metano"].shape
    grupos = degrau(0.3, 1.9, N.ondas(n, LADOS, [(70, 30, 1.0), (30, 16, 0.7)], 21)) * (1 - degrau(0.05, 0.5, borra(f["luz"], 10))) * (1 - f["mancha"])
    altura = NIVEL + 0.8 * N.ondas(n, LADOS, [(110, 34, 1.0), (50, 18, 0.7)], 22) + 2.6 * grupos - 3 * borra(f["mancha"], 12) + 3.2 * borra(f["anel"], 4) + 1.2 * borra(f["metano"], 3) - 0.8 * borra(f["luz"], 6)
    gomo = 0.9 + 4.2 * np.clip(grupos + 0.8 * f["anel"] + 0.3 * f["metano"], 0, 1)
    mole = np.clip(0.55 - 0.6 * grupos, 0, 0.6)
    vento = (f["onde"] + np.array([LADOS[1] / 2, LADOS[0] / 2])) / PONTO
    r = N.mar(altura.astype(np.float32), gomo.astype(np.float32), mole.astype(np.float32), vento.astype(np.float32), 26, grao=16, sigma=0.55, amostras=4, raio=4)
    np.savez(TRABALHO / "mar.npz", **r)


def imagens():
    """Do que `mar` calculou para o que o jogo lê."""
    r, f = np.load(TRABALHO / "mar.npz"), np.load(TRABALHO / "desenho.npz")
    luz = N.claridade(r)
    # As faixas e a Mancha são escuras na luz, e não no tom: assim o tom só clareia do mar até as correntes, sem contorno preto em volta delas.
    luz = (0.45 + 1.5 * (luz - np.median(luz))) * (1 - 0.72 * f["sombra"] * (1 - f["metano"])) * (0.62 + 0.76 * f["claro"]) * (1 - 0.72 * f["mancha"])
    luz += (0.88 - luz) * 0.7 * f["metano"]
    print("luz do mar", np.percentile(luz, [1, 10, 50, 90, 99]).round(2))
    for nivel, k in enumerate((4, 2, 1)):
        grava(encolhe(luz, k), f"mar-luz-{nivel}.webp")
    metros = borra(encolhe((r["altura"] - NIVEL) * PONTO, 4), 3) * 1.5
    # Perto do voo o topo do mar fica quase liso e logo abaixo de zero, que é onde a nave encosta.
    x = np.abs(np.arange(metros.shape[1]) + 0.5 - metros.shape[1] / 2)
    metros = metros * (0.3 + 0.7 * degrau(6, 22, x)) - 0.35
    print("relevo", metros.min().round(2), metros.max().round(2), "no caminho", metros[:, x < 3].max().round(2))
    grava((metros - RELEVO[0]) / (RELEVO[1] - RELEVO[0]), "mar-relevo.webp", 95)


# Os volumes de Júpiter que servem aqui. A letra é o lado do voo.
VOLUMES = [*(f"{n}-{lado}" for n in ("torre-2", "monte-1", "monte-2", "monte-4", "nevoa-1", "nevoa-2") for lado in "de"), "tufo-1", "tufo-2"]
LARGURA_FOLHA = 3168


def acende(r, cobre):
    """A luz de Netuno nas mesmas nuvens: o sol fraco, e o clarão do horizonte, que vem de trás e acende o que se vira para ele."""
    w = cobre.shape[1]
    lento = w / 130
    peso = ndimage.gaussian_filter(cobre, lento) + 1e-3
    frente = ndimage.gaussian_filter(r["fundo"] * cobre, lento) / peso * r["grosso"] * w
    dy, dx = np.gradient(frente)
    # A face some para trás no alto e nos lados de cada gomo: ali ela olha para o horizonte.
    vira = np.clip(-0.9 * dy + 0.45 * np.abs(dx) - 0.25, 0, None) / np.sqrt(1 + dx * dx + dy * dy)
    fina = cobre * np.exp(-3.2 * np.clip(ndimage.gaussian_filter(cobre, w / 50) - 0.42, 0, None) / 0.5)
    sol = 1 - np.exp(-0.42 * r["sol"])
    return np.clip(0.05 + 0.46 * sol + 0.14 * r["ceu"] + 0.2 * vira + 0.5 * fina, 0, 0.97)


def fiapo(semente, n=(144, 1008)):
    """Metano congelado bem alto: fios compridos, quase paralelos, que se abrem numa ponta e se juntam na outra."""
    r = np.random.default_rng(semente)
    tela = np.zeros(n, np.float32)
    for _ in range(190):
        o, m, l = r.normal(0, 1.25), r.normal(0, 19), r.uniform(5, 22)
        q = np.arange(-l, l, 0.05)
        x = m + q
        risca = np.column_stack([o * (1 + 0.012 * x) + 1.1 * np.sin(x / 31 + semente) + 0.3 * np.sin(x / 13 + 2 * semente) + 0.12 * np.sin(q / 5 + o), x])
        dentro = np.abs(x) < 41
        _fio(tela, risca[dentro], (0.05 * np.exp(-o * o / 3) * r.lognormal(0, 0.7) * (1 - (q / l) ** 2) * falha(r, q, 5, 24))[dentro], r.choice([0.05, 0.1, 0.25]), 12, 84)
    y, x = (np.arange(n[0])[:, None] + 0.5) / n[0] * 2 - 1, (np.arange(n[1])[None] + 0.5) / n[1] * 2 - 1
    cobre = (1 - np.exp(-0.7 * (tela + 0.4 * ndimage.gaussian_filter(tela, (3, 12))))) * degrau(1, 0.6, np.abs(y)) * degrau(1, 0.7, np.abs(x))
    return dict(cobre=cobre.astype(np.float32), luz=np.clip(0.62 + 0.35 * cobre, 0, 0.97), fundo=np.full(n, 0.5, np.float32), grosso=0.05)


def folha():
    """Junta as nuvens, com a base e as pontas desmanchadas em névoa."""
    prontas = {}
    for nome in VOLUMES:
        r = dict(np.load(TRABALHO / f"nuvem-{nome}.npz"))
        h, w = r["cobre"].shape
        luz = acende(r, r["cobre"])
        ruido = N.ondas((h, w), (w, h), [(w / 5, h / 3, 1.0), (w / 12, h / 7, 0.6)], 7)
        y, x = (np.arange(h)[:, None] + 0.5) / h, np.abs(2 * (np.arange(w)[None] + 0.5) / w - 1)
        pe = {"torre": 0.10, "monte": 0.2, "nevoa": 0.3}.get(nome.split("-")[0], 0.02)
        r["cobre"] = r["cobre"] * degrau(0, 1, y / pe + 0.3 * ruido * (y < pe * 2)) * degrau(0, 0.05, 1 - x) * degrau(0, 0.03, 1 - y)
        if nome.startswith("tufo"):
            # O que salta do mar e do gelo partido é pó: sem gomos, claro em cima e ralo, para não esconder o próximo vão.
            mole = ndimage.gaussian_filter(r["cobre"], w / 11)
            luz = np.clip(0.5 * ndimage.gaussian_filter(luz * r["cobre"], w / 16) / (mole + 0.1) + 0.2 + 0.4 * y, 0, 0.9)
            r["cobre"] = 0.3 * mole ** 1.4 * np.clip(1 + 0.35 * ruido, 0.3, 1.5)
        prontas[nome] = dict(r, luz=luz, giro={"d": -25, "e": 25}.get(nome[-1], 0))
    for k in (1, 2, 3):
        prontas[f"fiapo-{k}"] = dict(fiapo(k), giro=0)
    # `N.folha` faz a própria conta de luz a partir do sol: aqui ela recebe o sol que dá a luz já calculada.
    for r in prontas.values():
        r.update(sol=-np.log(1 - r["luz"]) / (1.7 * 0.25), ceu=np.zeros_like(r["cobre"]), chao=np.zeros_like(r["cobre"]))
    print("folha", N.folha(prontas, LARGURA_FOLHA, PASTA))


if __name__ == "__main__":
    for etapa in ETAPAS:
        t = time.time()
        globals()[etapa]()
        print(f"{etapa}: {time.time() - t:.0f} s", flush=True)
