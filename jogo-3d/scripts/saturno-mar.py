"""O mar de nuvens de Saturno: faixas largas e macias, filetes de vento, lentes escuras, luz, relevo e a folha de nuvens.

  NUMBA_NUM_THREADS=2 python saturno-mar.py <pasta de trabalho> [fluxo] [desenho] [mar] [miudo] [imagens] [nuvens] [folha]

Sem etapas, refaz tudo. Cada etapa guarda o que fez na pasta de trabalho e escreve os arquivos em public/mundos/saturno.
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
PASTA = AQUI.parent / "public/mundos/saturno"

# Metros que o desenho cobre antes de se repetir: de través e ao longo do voo. O voo passa por x = 0.
LADOS = (256, 512)
# Altura do preto e do branco do relevo, em metros. Os mesmos números de src/worlds/saturno/index.ts.
RELEVO = (-2.0, 3.0)
# Lado de cada ponto do volume do mar, em metros, e nível médio do topo, em pontos.
PONTO, NIVEL = 0.25, 12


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
    # do lado das linhas dela, então aqui os dois lados entram trocados. Quase não há turbulência: o vento só ondula as beiradas.
    k = 2 * np.pi / LADOS[1]
    jatos = lambda z: 0.55 * np.sin(5 * k * z + 0.6) + 0.45 * np.sin(9 * k * z + 2) + 0.3 * np.sin(14 * k * z + 4)
    h, dt = N.fluido((256, 512), 1.0, jatos, [], (0.075, 30), 36, 18, semente=5, prende=0.05)
    h = np.ascontiguousarray(h.transpose(0, 2, 1, 3)[..., ::-1])
    # De onde veio cada ponto, há muito, há pouco e há quase nada: os fios finos só existem porque são novos.
    onde = {f"o{q}": N.origem(h, dt, 1.0, (2048, 1024), q, 1) for q in (17, 9, 4)}
    np.savez(TRABALHO / "fluxo.npz", v=h[-1].astype(np.float32), **onde)


def dobro(onde):
    """De onde veio cada ponto, com o dobro da resolução: o que se interpola é o desvio, que dá a volta na beirada."""
    nz, nx = onde.shape[:2]
    z = (np.arange(nz) + 0.5) / nz * LADOS[1] - LADOS[1] / 2
    x = (np.arange(nx) + 0.5) / nx * LADOS[0] - LADOS[0] / 2
    desvio = onde - np.dstack(np.meshgrid(z, x, indexing="ij"))
    desvio = np.stack([ndimage.zoom(desvio[..., c].astype(np.float32), 2, order=1, mode="grid-wrap", grid_mode=True) for c in (0, 1)], -1)
    z = (np.arange(2 * nz) + 0.5) / (2 * nz) * LADOS[1] - LADOS[1] / 2
    x = (np.arange(2 * nx) + 0.5) / (2 * nx) * LADOS[0] - LADOS[0] / 2
    desvio[..., 0] += z[:, None]
    desvio[..., 1] += x[None]
    return desvio.astype(np.float32)


def desenho():
    f = np.load(TRABALHO / "fluxo.npz")
    velho, meio, novo = (dobro(f[q]) for q in ("o17", "o9", "o4"))
    n = (1024, 512)
    le = lambda semente, comprimentos, onde, n=n: N.sobre(N.ondas(n, LADOS, comprimentos, semente), onde, LADOS)
    # As faixas: um perfil só ao longo do voo, de larguras bem diferentes, com a beirada ondulada de leve pelo vento.
    perfil = le(11, [(900, 120, 1.0), (700, 58, 0.9), (500, 30, 0.5)], velho)
    torto = le(12, [(190, 40, 1.0), (90, 22, 0.5)], velho)
    faixa = degrau(-1.5, 1.5, perfil + 0.2 * torto)
    # Filetes: fios compridos puxados pelo vento, claros sobre o pardo e quase sumidos no ouro.
    fios = le(2, [(150, 9, 1.0), (100, 5, 0.7)], meio)
    fino = le(3, [(60, 2.6, 1.0), (40, 1.5, 0.7)], novo, (2048, 1024))
    onde_ha = degrau(0.2, 1.6, le(4, [(120, 34, 1.0)], meio))
    filete = degrau(0.9, 2.4, fios + 0.35 * fino) * (0.35 + 0.65 * onde_ha)
    # De vez em quando uma lente escura, comprida, de pontas finas: só onde a faixa é clara.
    lente = degrau(1.9, 2.9, le(5, [(74, 11, 1.0), (130, 20, 0.5)], meio) + 0.08 * fino)
    lente = lente * degrau(0.4, 0.7, faixa)
    po = le(6, [(9, 3.2, 1.0), (4, 1.6, 0.7)], novo, (2048, 1024))
    cor = 0.24 + 0.48 * faixa + 0.04 * fios + 0.02 * fino + 0.01 * po
    cor += (0.66 - cor) * filete * 0.3 * (1 - faixa) + (0.95 - cor) * filete * 0.3 * faixa
    cor -= (cor - 0.12) * 0.75 * lente
    # Uma faixa creme, rara, no meio do ouro mais largo.
    cor += (0.95 - cor) * 0.55 * degrau(1.0, 1.9, perfil + 0.15 * fios)
    cor = np.clip(cor, 0.03, 0.99)
    print("tom", np.percentile(cor, [1, 10, 50, 90, 99]).round(2))
    np.savez(TRABALHO / "desenho.npz", cor=cor.astype(np.float32), faixa=encolhe(faixa, 2).astype(np.float32), lente=encolhe(lente, 2).astype(np.float32), novo=encolhe(novo, 2), meio=encolhe(meio, 2))
    grava(borra(cor, 0.8), "mar-desenho-2.webp", 84)
    grava(encolhe(cor, 2), "mar-desenho-1.webp", 84)
    grava(encolhe(cor, 4), "mar-desenho-0.webp", 84)
    # Para onde o vento leva cada faixa: R em x, G em z, 128 parado. B: onde a névoa rala se abre, sobre as lentes.
    giro = encolhe(f["v"], 2)
    giro = giro / np.abs(giro).max() * 0.5 + 0.5
    limpo = encolhe(borra(lente, 14), 16)
    limpo = np.clip(limpo / max(limpo.max(), 1e-3), 0, 1)
    limpo = ndimage.zoom(limpo, (giro.shape[0] / limpo.shape[0], giro.shape[1] / limpo.shape[1]), order=1, mode="grid-wrap", grid_mode=True)
    Image.fromarray((np.dstack([giro, limpo]) * 255 + 0.5).astype(np.uint8)).save(PASTA / "mar-giro.webp", lossless=True, method=6)


def solto(onde, lados, quanto):
    """O vento de `N.mar`, com só `quanto` do arrasto: o gomo inteiro arrastado vira fio, e o mar, pano escovado."""
    nz, nx = onde.shape[:2]
    z, x = ((np.arange(n) + 0.5) * l / n - l / 2 for n, l in ((nz, lados[1]), (nx, lados[0])))
    parado = np.dstack(np.meshgrid(z, x, indexing="ij"))
    return ((parado + quanto * (onde - parado) + np.array([lados[1] / 2, lados[0] / 2])) / PONTO).astype(np.float32)


def mar():
    f = np.load(TRABALHO / "desenho.npz")
    faixa, lente = f["faixa"], f["lente"]
    n = faixa.shape
    # Ondas baixas e compridas, deitadas de través, cobertas de novelos redondos de 4 a 10 m, de barriga escura: é o volume
    # deles que diz que isto é nuvem. Nos vales entre os rolos ela é mais lisa, para o olho descansar.
    onda = N.ondas(n, LADOS, [(90, 30, 1.0), (44, 16, 0.7)], 22)
    cordao = degrau(-1.1, 1.0, N.ondas(n, LADOS, [(46, 20, 1.0), (22, 12, 0.8)], 21)) * (0.7 + 0.3 * faixa)
    novelo = N.ondas(n, LADOS, [(11, 8, 1.0), (6.5, 5, 0.6)], 25)
    altura = NIVEL + 1.7 * onda + 3.6 * borra(cordao, 2) + 1.5 * novelo * borra(cordao, 3) + 1.4 * (borra(faixa, 8) - 0.5) - 2.4 * borra(lente, 6)
    gomo = 1.6 + 4.6 * borra(cordao, 3) + 0.4 * N.ondas(n, LADOS, [(50, 30, 1.0)], 23)
    mole = np.clip(0.34 - 0.3 * cordao + 0.14 * N.ondas(n, LADOS, [(50, 24, 1.0)], 24), 0.03, 0.8)
    r = N.mar(altura, np.clip(gomo, 0.8, 7), mole, solto(f["novo"], LADOS, 0.3), 32, grao=32, sigma=0.5, amostras=4, raio=5)
    np.savez(TRABALHO / "mar.npz", **r)


def miudo():
    """Ladrilho de perto: nuvem fofa de 24 m, em gomos redondos de um palmo a dois metros. O jogo o estica até 30 m (`detail`, em src/worlds/saturno/index.ts)."""
    n, l = (512, 512), (24, 24)
    altura = 14 + 3.0 * N.ondas(n, l, [(8, 5.5, 1.0), (4.5, 3, 0.7)], 31)
    gomo = np.clip(9 + 2.5 * N.ondas(n, l, [(12, 7, 1.0)], 32), 4, 14)
    mole = np.clip(0.2 + 0.2 * N.ondas(n, l, [(9, 5, 1.0)], 33), 0.03, 0.8)
    z, x = np.mgrid[0:n[0], 0:n[1]].astype(np.float32)
    torto = [5 * N.ondas(n, l, [(10, 7, 1.0)], 34 + e) for e in (0, 1)]
    r = N.mar(altura, gomo, mole, np.stack([z + torto[0], x + torto[1]], -1), 48, grao=51.2, sigma=0.35, amostras=12, raio=3)
    np.savez(TRABALHO / "miudo.npz", **r)


def imagens():
    """Do que `mar` e `miudo` calcularam para o que o jogo lê."""
    r = np.load(TRABALHO / "mar.npz")
    luz = N.claridade(r)
    # A luz que já desviou muitas vezes é quase igual em todo lugar; o olho, de dentro dela, vê mais contraste que o filme.
    luz = 0.42 + 1.7 * (luz - np.median(luz))
    print("luz do mar", np.percentile(luz, [1, 10, 50, 90, 99]).round(2))
    for nivel, k in enumerate((4, 2, 1)):
        grava(encolhe(luz, k), f"mar-luz-{nivel}.webp")
    metros = borra(encolhe((r["altura"] - NIVEL) * PONTO, 4), 3)
    # Perto do voo o topo do mar fica quase liso e logo abaixo de zero, que é onde a nave encosta.
    x = np.abs(np.arange(metros.shape[1]) + 0.5 - metros.shape[1] / 2)
    metros = metros * (0.45 + 0.55 * degrau(6, 20, x)) - 0.35
    print("relevo", metros.min().round(2), metros.max().round(2), "no caminho", metros[:, x < 3].max().round(2))
    grava((metros - RELEVO[0]) / (RELEVO[1] - RELEVO[0]), "mar-relevo.webp", 95)

    r = np.load(TRABALHO / "miudo.npz")
    luz = N.claridade(r)
    # Só o que varia dentro do ladrilho: o claro e o escuro grandes são do mar. O meio, 0,5, não muda nada.
    # Um gomo tapa o de trás com uma beirada viva, que de perto pareceria papel rasgado: um palmo de borrão a desfaz.
    a = 0.5 + 1.35 * (borra(luz, 2.2) / borra(luz, 50) - 1)
    print("miudo", np.percentile(a, [1, 10, 50, 90, 99]).round(2))
    grava(a, "mar-miudo-1.webp", 84)
    grava(encolhe(a, 2), "mar-miudo-0.webp", 82)


# Cada forma: largura em pontos na folha grande, fundo e altura em fração dela, e a receita. Cada uma é fotografada duas vezes:
# -d do lado direito do voo, com o sol na cara; -e do esquerdo, espelhada e com a sombra virada para a câmera.
FORMAS = {
    # Bancos baixos e compridos, de topo fofo.
    "banco-1": (640, 0.24, 0.21, "cumulo", dict(troncos=(14, 7, .15, .40, .10), semente=3, grao=.040, gomo=.011, fiapo=.018, moleza=.44)),
    "banco-2": (640, 0.24, 0.17, "cumulo", dict(troncos=(29, 9, .115, .42, .10), semente=15, grao=.036, gomo=.010, fiapo=.020, moleza=.50)),
    "banco-3": (640, 0.24, 0.25, "cumulo", dict(troncos=(41, 4, .18, .30, .11), semente=27, grao=.046, gomo=.012, fiapo=.018, moleza=.40)),
    "nevoa-1": (512, 0.22, 0.13, "cumulo", dict(troncos=(51, 8, .085, .42, .10), semente=43, grao=.045, gomo=.010, fiapo=.034, moleza=.78)),
    "nevoa-2": (512, 0.22, 0.10, "cumulo", dict(troncos=(67, 11, .060, .43, .10), semente=53, grao=.040, gomo=.009, fiapo=.034, moleza=.86)),
    # Véus: fios longos e finos no alto.
    "veu-1": (704, 0.10, 0.15, "farrapo", dict(semente=5, corte=.60)),
    "veu-2": (704, 0.10, 0.12, "farrapo", dict(semente=15, corte=.58)),
    "veu-3": (704, 0.10, 0.17, "farrapo", dict(semente=33, corte=.62)),
    "tufo-1": (160, 0.7, 1.0, "cumulo", dict(troncos=[(0, .42, 0, .2), (-.14, .36, .04, .13), (.15, .44, 0, .14), (.02, .6, 0, .13)], semente=61, grao=.17, gomo=.045, fiapo=.13, moleza=1.1)),
    "tufo-2": (160, 0.7, 1.0, "cumulo", dict(troncos=[(.04, .46, 0, .18), (-.15, .5, .04, .14), (.1, .3, 0, .13), (-.05, .28, 0, .12)], semente=71, grao=.15, gomo=.045, fiapo=.14, moleza=1.15)),
}
GIRO = {"d": -25, "e": 25}
# O céu de Saturno visto de dentro de uma nuvem: claro e dourado perto do horizonte, pardo no alto.
CEU = np.repeat(np.linspace(1.35, 0.5, 8)[:, None], 16, 1)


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
            rala = nome.split("-")[0] in ("nevoa", "veu", "tufo")
            # Quantos pontos a luz anda, em média, antes de desviar: a nuvem é a mesma em qualquer resolução.
            sigma = (0.05 if tipo == "farrapo" else 0.11 if rala else 0.24) / escala * 512 / largura * (1 if largura > 300 else 0.5)
            foto = N.ilumina(v if lado == "d" else v[:, :, ::-1].copy(), sigma=sigma, olhar=(giro, 6), ceu=CEU, chao=0.7, amostras=7, raio=max(3, int(6 * escala)))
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
        pe = {"banco": 0.3, "nevoa": 0.36}.get(nome.split("-")[0], 0.02)
        # Nas pontas um banco comprido se afina em névoa, sem acabar de repente.
        ponta = 0.22 if pe > 0.1 else 0.06
        r["cobre"] = r["cobre"] * degrau(0, 1, y / pe + 0.3 * ruido * (y < pe * 2)) * degrau(0, ponta, 1 - x + 0.05 * ruido * (x < 0.97)) * degrau(0, 0.04, 1 - y)
        prontas[nome] = r
    print("folha", N.folha(prontas, LARGURA_FOLHA, PASTA))


LARGURA_FOLHA = 2112

if __name__ == "__main__":
    for etapa in ETAPAS:
        t = time.time()
        globals()[etapa]()
        print(f"{etapa}: {time.time() - t:.0f} s", flush=True)
