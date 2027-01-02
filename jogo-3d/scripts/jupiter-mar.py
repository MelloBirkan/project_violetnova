"""O mar de nuvens de Júpiter: faixas e redemoinhos, luz, relevo e a folha de nuvens.

  NUMBA_NUM_THREADS=2 python jupiter-mar.py <pasta de trabalho> [fluxo] [desenho] [mar] [miudo] [imagens] [nuvens] [folha]

Sem etapas, refaz tudo. Cada etapa guarda o que fez na pasta de trabalho e escreve os arquivos em public/mundos/jupiter.
Nada vem de fora: o desenho é uma simulação de fluido, e a luz, um traçador de volume (nuvens.py).
"""
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
import nuvens as N  # noqa: E402

TRABALHO = Path(sys.argv[1])
ETAPAS = sys.argv[2:] or ["fluxo", "desenho", "mar", "miudo", "imagens", "nuvens", "folha"]
PASTA = AQUI.parent / "public/mundos/jupiter"

# Metros que o desenho cobre antes de se repetir: de través e ao longo do voo. O voo passa por x = 0.
LADOS = (256, 512)
# Altura do preto e do branco do relevo, em metros. Os mesmos números de src/worlds/jupiter/index.ts.
RELEVO = (-2.0, 4.0)
# Lado de cada ponto do volume do mar, em metros, e nível médio do topo, em pontos.
PONTO, NIVEL = 0.25, 9
# Redemoinhos no começo da simulação (x, z, raio, força). Os da direita ficam perto do voo, onde a câmera os vê girar.
GIROS = [(26, -214, 11, 3.2), (17, -150, 7, -2.8), (40, -92, 14, -3.6), (21, -36, 9, 3.0), (48, 26, 14, 3.4), (18, 84, 8, -2.8), (34, 138, 12, 3.2),
         (16, 192, 7, 2.7), (-34, -180, 12, -3.0), (-20, -110, 8, 2.6), (-52, -40, 15, 3.0), (-24, 44, 9, -2.8), (-46, 112, 13, 3.2), (-22, 210, 9, -2.6),
         (98, -150, 16, 3.0), (106, -10, 17, -3.0), (96, 130, 17, 3.0), (-100, -110, 17, -3.0), (-108, 70, 16, 2.8), (-96, 200, 15, -2.8)]


def grava(a, nome, qualidade=84):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(PASTA / nome, quality=qualidade, method=6)


def encolhe(a, k):
    return a.reshape(a.shape[0] // k, k, a.shape[1] // k, k, *a.shape[2:]).mean((1, 3))


def degrau(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def borra(a, s):
    return ndimage.gaussian_filter(a, s, mode="wrap")


def fluxo():
    # As correntes atravessam o voo: vistas da nave, as faixas ficam deitadas, como no planeta. A simulação as faz correr ao longo
    # do lado comprido dela, então aqui os dois lados entram trocados.
    k = 2 * np.pi / LADOS[1]
    jatos = lambda z: 0.6 * np.sin(4 * k * z + 0.6) + 0.35 * np.sin(7 * k * z + 2)
    h, dt = N.fluido((512, 1024), 0.5, jatos, [(z, x, r, f) for x, z, r, f in GIROS], (0.3, 40), 30, 40, semente=9)
    h = np.ascontiguousarray(h.transpose(0, 2, 1, 3)[..., ::-1])
    # De onde veio cada ponto, há muito, há pouco e há quase nada: os fios finos só existem porque são novos.
    onde = {f"o{q}": N.origem(h, dt, 0.5, (4096, 2048), q, 1) for q in (38, 20, 8)}
    np.savez(TRABALHO / "fluxo.npz", v=h[-1].astype(np.float32), **onde)


def desenho():
    f = np.load(TRABALHO / "fluxo.npz")
    velho, meio, novo = f["o38"], f["o20"], f["o8"]
    n = (1024, 512)
    le = lambda semente, comprimentos, onde: N.sobre(N.ondas(n, LADOS, comprimentos, semente), onde, LADOS)
    base = le(1, [(150, 64, 1.0), (80, 34, 0.7)], velho)
    fios = le(2, [(60, 20, 1.0), (36, 10, 0.6)], velho)
    fino = le(3, [(22, 7, 1.0), (11, 4, 0.7)], meio)
    po = le(4, [(4, 2.4, 1.0), (1.8, 1.2, 0.8)], novo)
    # Onde o vento esticou demais, o fio ficaria mais fino que um ponto da imagem e sairia tracejado: ali ele se dissolve.
    passo = LADOS[0] / velho.shape[1]
    volta = lambda d, lado: (d + lado / 2) % lado - lado / 2
    puxa = np.sqrt(sum(volta(np.roll(velho[..., c], -1, e) - velho[..., c], LADOS[1 - c]) ** 2 for c in (0, 1) for e in (0, 1))) / passo
    inteiro = 1 - degrau(8, 24, borra(puxa, 3))
    # Para onde gira: R em x, G em z, 128 parado. B: onde há um redemoinho, que a névoa deixa à mostra.
    v = f["v"]
    roda = np.abs(np.roll(v[..., 1], -1, 1) - np.roll(v[..., 1], 1, 1) - np.roll(v[..., 0], -1, 0) + np.roll(v[..., 0], 1, 0))
    roda = borra(roda, 7)
    limpo = encolhe(borra(degrau(0.12, 0.45, borra(roda, 8) / np.percentile(roda, 99)), 8), 4)
    giro = encolhe(v, 4)
    giro = giro / np.abs(giro).max() * 0.5 + 0.5
    Image.fromarray((np.dstack([giro, limpo]) * 255 + 0.5).astype(np.uint8)).save(PASTA / "mar-giro.webp", lossless=True, method=6)
    # As beiradas do creme e do vinho são largas: nuvem não tem contorno.
    # O creme é raro no tapete laranja e se junta em volta dos redemoinhos: é ele que os desenha.
    perto = ndimage.zoom(borra(limpo, 9), 16, order=1, mode="grid-wrap", grid_mode=True)
    # Cada redemoinho nasceu com um miolo vermelho e uma gola creme, e a corrente os enrolou.
    miolo, gola = np.zeros(velho.shape[:2], np.float32), np.zeros(velho.shape[:2], np.float32)
    for x, z, r, _ in GIROS:
        d = np.hypot(volta(velho[..., 1] - x, LADOS[0]), volta(velho[..., 0] - z, LADOS[1])) / r
        miolo += np.exp(-(d / 0.6) ** 2)
        gola += np.exp(-((d - 1.1) / 0.2) ** 2)
    creme = degrau(0.5, 2.6, fios * inteiro + 0.45 * fino * inteiro + 0.22 * po + 0.3 * base - 0.9 + 1.2 * perto + 1.3 * gola - 1.5 * miolo)
    vinho = degrau(0.6, 2.4, -fios * inteiro - 0.35 * base + 0.3 * fino + 0.15 * po)
    cor = 0.37 + 0.07 * base + 0.04 * fino + 0.025 * po
    cor += (0.97 - cor) * creme * 0.92 - cor * np.maximum(vinho * 0.6, miolo * 0.35)
    # Dentro do redemoinho os anéis ficam mais marcados. O vinho tem um limite: abaixo dele o miolo parece um buraco.
    cor += ndimage.zoom(limpo, 16, order=1, mode="grid-wrap", grid_mode=True) * inteiro * (0.1 * fios + 0.07 * fino)
    cor = np.maximum(cor, 0.1)
    np.savez(TRABALHO / "desenho.npz", cor=cor.astype(np.float32), creme=encolhe(creme, 2).astype(np.float32), vinho=encolhe(vinho, 2).astype(np.float32), novo=encolhe(novo, 2))
    grava(borra(cor, 0.7), "mar-desenho-2.webp", 82)
    grava(encolhe(cor, 2), "mar-desenho-1.webp", 82)
    grava(encolhe(cor, 4), "mar-desenho-0.webp", 82)


def mar():
    f = np.load(TRABALHO / "desenho.npz")
    creme, vinho = f["creme"], f["vinho"]
    n = creme.shape
    # Onde a couve-flor brota: no creme e em grupos soltos no laranja.
    grupos = degrau(0.9, 2.0, N.ondas(n, LADOS, [(26, 26, 1.0), (14, 14, 0.8)], 21))
    fofo = np.clip(borra(creme, 4) * 1.1 + grupos, 0, 1)
    altura = NIVEL + 2.0 * borra(creme, 5) - 1.4 * borra(vinho, 5) + 1.5 * N.ondas(n, LADOS, [(60, 60, 1.0), (30, 30, 0.6)], 22) + 2.5 * grupos
    gomo = 1.6 + 3.6 * fofo + 0.5 * N.ondas(n, LADOS, [(40, 40, 1.0)], 23)
    mole = np.clip(0.3 - fofo + 0.2 * N.ondas(n, LADOS, [(36, 36, 1.0)], 24), 0, 0.6)
    vento = (f["novo"] + np.array([LADOS[1] / 2, LADOS[0] / 2])) / PONTO
    r = N.mar(altura, np.clip(gomo, 0.8, 7), mole, vento, 30, grao=16, sigma=0.55, amostras=4, raio=4)
    np.savez(TRABALHO / "mar.npz", **r)


def miudo():
    """Ladrilho de perto: couve-flor de 24 m, de um palmo a dois metros."""
    n, l = (512, 512), (24, 24)
    altura = 14 + 2.6 * N.ondas(n, l, [(6, 6, 1.0), (3, 3, 0.7)], 31)
    gomo = np.clip(8 + 2.5 * N.ondas(n, l, [(8, 8, 1.0)], 32), 3, 12)
    mole = np.clip(0.06 + 0.22 * N.ondas(n, l, [(5, 5, 1.0)], 33), 0, 0.6)
    z, x = np.mgrid[0:n[0], 0:n[1]].astype(np.float32)
    torto = [4 * N.ondas(n, l, [(7, 7, 1.0)], 34 + e) for e in (0, 1)]
    r = N.mar(altura, gomo, mole, np.stack([z + torto[0], x + torto[1]], -1), 40, grao=25.6, sigma=0.4, amostras=12, raio=3)
    np.savez(TRABALHO / "miudo.npz", **r)


def imagens():
    """Do que `mar` e `miudo` calcularam para o que o jogo lê."""
    r = np.load(TRABALHO / "mar.npz")
    luz = N.claridade(r)
    # A luz que já desviou muitas vezes é quase igual em todo lugar; o olho, de dentro dela, vê mais contraste que o filme.
    luz = 0.45 + 1.5 * (luz - np.median(luz))
    print("luz do mar", np.percentile(luz, [1, 10, 50, 90, 99]).round(2))
    for nivel, k in enumerate((4, 2, 1)):
        grava(encolhe(luz, k), f"mar-luz-{nivel}.webp")
    # Só o relevo grande vira malha: uma crista de verdade teria beirada de duna, e a de uma nuvem é macia.
    metros = borra(encolhe((r["altura"] - NIVEL) * PONTO, 4), 4)
    # Perto do voo o topo do mar fica quase liso e logo abaixo de zero, que é onde a nave encosta.
    x = np.abs(np.arange(metros.shape[1]) + 0.5 - metros.shape[1] / 2)
    metros = metros * (0.4 + 0.6 * degrau(6, 20, x)) - 0.35
    print("relevo", metros.min().round(2), metros.max().round(2), "no caminho", metros[:, x < 3].max().round(2))
    grava((metros - RELEVO[0]) / (RELEVO[1] - RELEVO[0]), "mar-relevo.webp", 95)

    r = np.load(TRABALHO / "miudo.npz")
    luz = N.claridade(r)
    # Só o que varia dentro do ladrilho: o claro e o escuro grandes são do mar. O meio, 0,5, não muda nada.
    a = 0.5 + 1.2 * (luz / borra(luz, 50) - 1)
    print("miudo", np.percentile(a, [1, 10, 50, 90, 99]).round(2))
    grava(a, "mar-miudo-1.webp", 84)
    grava(encolhe(a, 2), "mar-miudo-0.webp", 82)


# Cada forma: largura em pontos na folha grande, fundo e altura em fração dela, e a receita. Cada uma é fotografada duas vezes:
# -d do lado direito do voo, com o sol na cara; -e do esquerdo, espelhada e com a sombra virada para a câmera.
FORMAS = {
    "torre-1": (672, 0.66, 1.11, "cumulo", dict(troncos=[(-.20, .05, 0, .17), (.02, .06, .05, .19), (.22, .04, -.02, .15), (-.06, .26, 0, .17), (.10, .34, -.02, .17),
                (-.02, .50, 0, .15), (.13, .56, -.02, .13), (-.10, .64, .02, .12), (.04, .74, 0, .14), (.10, .86, .01, .10), (-.30, 0, 0, .10), (.34, 0, 0, .10)],
                semente=6, grao=.078, gomo=.018, fiapo=.02)),
    "torre-2": (720, 0.62, 0.98, "cumulo", dict(troncos=[(-.24, .04, 0, .16), (-.04, .03, .03, .17), (.18, .05, -.02, .18), (.33, .02, 0, .11), (-.20, .22, .01, .14),
                (-.14, .36, 0, .11), (.10, .26, 0, .17), (.20, .40, -.02, .15), (.12, .54, .01, .14), (.22, .64, 0, .11), (.14, .74, 0, .10), (-.36, 0, 0, .08)],
                semente=8, grao=.07, gomo=.018, fiapo=.02)),
    "monte-1": (768, 0.30, 0.38, "cumulo", dict(troncos=(11, 4, .30), semente=3, grao=.05, gomo=.014, fiapo=.016)),
    "monte-2": (768, 0.30, 0.42, "cumulo", dict(troncos=(27, 3, .34), semente=15, grao=.056, gomo=.015, fiapo=.018)),
    "monte-3": (768, 0.30, 0.28, "cumulo", dict(troncos=(35, 6, .20), semente=23, grao=.042, gomo=.012, fiapo=.016, moleza=.42)),
    "monte-4": (768, 0.30, 0.46, "cumulo", dict(troncos=(52, 2, .38), semente=33, grao=.06, gomo=.016, fiapo=.018)),
    "nevoa-1": (768, 0.22, 0.16, "cumulo", dict(troncos=(51, 8, .11, .40, .10), semente=43, grao=.045, gomo=.013, fiapo=.032, moleza=.66)),
    "nevoa-2": (768, 0.22, 0.13, "cumulo", dict(troncos=(67, 10, .085, .42, .10), semente=53, grao=.04, gomo=.011, fiapo=.032, moleza=.74)),
    "farrapo-1": (448, 0.17, 0.38, "farrapo", dict(semente=5)),
    "farrapo-2": (448, 0.17, 0.38, "farrapo", dict(semente=15)),
    "farrapo-3": (448, 0.17, 0.38, "farrapo", dict(semente=33)),
    "tufo-1": (192, 0.7, 1.0, "cumulo", dict(troncos=[(0, .42, 0, .2), (-.14, .36, .04, .13), (.15, .44, 0, .14), (.02, .6, 0, .13)], semente=61, grao=.17, gomo=.05, fiapo=.12, moleza=1.05)),
    "tufo-2": (192, 0.7, 1.0, "cumulo", dict(troncos=[(.04, .46, 0, .18), (-.15, .5, .04, .14), (.1, .3, 0, .13), (-.05, .28, 0, .12)], semente=71, grao=.15, gomo=.05, fiapo=.13, moleza=1.1)),
}
GIRO = {"d": -25, "e": 25}
# O céu de Júpiter visto de dentro de uma nuvem: mais claro perto do horizonte, quase nada no alto.
CEU = np.repeat(np.linspace(1.25, 0.45, 8)[:, None], 16, 1)


def nuvens(escala=1.0):
    for nome, (largura, fundo, alto, tipo, receita) in FORMAS.items():
        v = None
        for lado, giro in GIRO.items():
            if tipo == "farrapo" or nome.startswith("tufo"):
                if lado == "e":
                    continue
                giro, saida = 0, TRABALHO / f"nuvem-{nome}.npz"
            else:
                saida = TRABALHO / f"nuvem-{nome}-{lado}.npz"
            if saida.exists():
                continue
            t = time.time()
            if v is None:
                n = int(largura * escala)
                forma = tuple(int(n * q) // 8 * 8 for q in (fundo, alto)) + (n,)
                r = dict(receita)
                if isinstance(r.get("troncos"), tuple):
                    r["troncos"] = N.montes(*r["troncos"])
                v = getattr(N, tipo)(forma, **r)
            rala = nome.split("-")[0] in ("nevoa", "farrapo", "tufo")
            # Quantos pontos a luz anda, em média, antes de desviar: a nuvem é a mesma em qualquer resolução.
            sigma = (0.05 if tipo == "farrapo" else 0.12 if rala else 0.3) / escala * 512 / largura * (1 if largura > 300 else 0.5)
            foto = N.ilumina(v if lado == "d" else v[:, :, ::-1].copy(), sigma=sigma, olhar=(giro, 0 if nome.startswith("torre") else 8), ceu=CEU, chao=0.55, amostras=10, raio=max(3, int(6 * escala)))
            np.savez(saida, grosso=fundo, **{k: a.astype(np.float32) for k, a in foto.items()})
            print(f"  {saida.stem}: {time.time() - t:.0f} s", flush=True)


def folha():
    """Recorta a base e as pontas de cada nuvem em névoa e junta tudo."""
    prontas = {}
    for f in sorted(TRABALHO.glob("nuvem-*.npz")):
        nome = f.stem[6:]
        r = dict(np.load(f), giro=GIRO.get(nome[-1], 0))
        h, w = r["cobre"].shape
        ruido = N.ondas((h, w), (w, h), [(w / 5, h / 3, 1.0), (w / 12, h / 7, 0.6)], 7)
        y, x = (np.arange(h)[:, None] + 0.5) / h, np.abs(2 * (np.arange(w)[None] + 0.5) / w - 1)
        pe = {"torre": 0.10, "monte": 0.2, "nevoa": 0.3}.get(nome.split("-")[0], 0.02)
        r["cobre"] = r["cobre"] * degrau(0, 1, y / pe + 0.3 * ruido * (y < pe * 2)) * degrau(0, 0.05, 1 - x) * degrau(0, 0.03, 1 - y)
        prontas[nome] = r
    print("folha", N.folha(prontas, LARGURA_FOLHA, PASTA))


LARGURA_FOLHA = 3168

if __name__ == "__main__":
    for etapa in ETAPAS:
        t = time.time()
        globals()[etapa]()
        print(f"{etapa}: {time.time() - t:.0f} s", flush=True)
