"""O mar de névoa de Urano: faixas suaves, filetes claros e sinuosos, quase nenhum relevo.

  NUMBA_NUM_THREADS=2 python urano-mar.py <pasta de trabalho> [fluxo] [desenho] [miudo] [nuvens]

Sem etapas, refaz tudo. Cada etapa guarda o que fez na pasta de trabalho e escreve os arquivos em public/mundos/urano.
Nada vem de fora: o desenho é uma simulação de fluido (nuvens.py).
"""
import shutil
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
ETAPAS = sys.argv[2:] or ["fluxo", "desenho", "miudo", "nuvens"]
PASTA = AQUI.parent / "public/mundos/urano"

# Metros que o desenho cobre antes de se repetir: de través e ao longo do voo. O voo passa por x = 0.
LADOS = (256, 512)
# Altura do preto e do branco do relevo, em metros. Os mesmos números de src/worlds/urano/index.ts.
RELEVO = (-1.2, 1.2)
# Redemoinhos no começo da simulação (x, z, raio, força). Poucos, largos e fracos: o filete ondula, mas não se fecha em anel.
GIROS = [(38, -190, 24, 0.7), (-44, -120, 26, -0.8), (30, -40, 20, 0.6), (-40, 40, 22, 0.7), (56, 90, 26, -0.8), (-34, 160, 20, -0.6), (100, -60, 26, 0.8), (-98, 210, 26, 0.8)]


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
    # As correntes atravessam o voo, e a simulação as faz correr ao longo do lado comprido dela: os dois lados entram trocados.
    k = 2 * np.pi / LADOS[1]
    jatos = lambda z: 0.42 * np.sin(3 * k * z + 0.6) + 0.3 * np.sin(5 * k * z + 2)
    h, dt = N.fluido((512, 1024), 0.5, jatos, [(z, x, r, f) for x, z, r, f in GIROS], (0.09, 70), 30, 40, semente=5)
    h = np.ascontiguousarray(h.transpose(0, 2, 1, 3)[..., ::-1])
    np.savez(TRABALHO / "fluxo.npz", v=h[-1].astype(np.float32), **{f"o{q}": N.origem(h, dt, 0.5, (4096, 2048), q, 1) for q in (38, 16)})


def desenho():
    f = np.load(TRABALHO / "fluxo.npz")
    velho, novo = f["o38"], f["o16"]
    z = ((np.arange(velho.shape[0], dtype=np.float32) + 0.5) / velho.shape[0] - 0.5)[:, None] * LADOS[1]
    for onde in (velho, novo):
        # A corrente puxa muito mais de través do que ao longo: o filete ondula e não chega a se fechar em anel.
        onde[..., 0] = z + 0.38 * (onde[..., 0] - z)
        # Urano gira deitado: as faixas sobem e descem devagar em relação ao horizonte.
        onde[..., 0] += 11 * np.sin(2 * np.pi * onde[..., 1] / LADOS[0] + 0.8)
    n = (1024, 512)
    le = lambda semente, comprimentos, onde: N.sobre(N.ondas(n, LADOS, comprimentos, semente), onde, LADOS)
    faixa = le(1, [(256, 74, 1.0), (200, 34, 0.8), (150, 18, 0.35)], velho)
    nevoa = le(2, [(90, 30, 1.0), (44, 14, 0.7), (22, 7, 0.4)], novo)
    risco = le(3, [(60, 4.5, 1.0), (36, 2.4, 0.8), (22, 1.3, 0.5)], novo)
    passo = LADOS[0] / velho.shape[1]

    def filete(semente, largo):
        """Linhas de nível de um ruído deitado: finas, compridas, que nunca se cruzam, com a largura certa em metros."""
        campo = borra(le(semente, [(190, 42, 1.0), (90, 18, 0.22)], velho), 2)
        gz, gx = (np.roll(campo, -1, e) - np.roll(campo, 1, e) for e in (0, 1))
        longe = np.abs(campo) / np.maximum(np.hypot(gz, gx) / (2 * passo), 0.02)
        # Ela engrossa, afina e some: nenhum filete atravessa o mundo inteiro.
        forca = degrau(-0.1, 1.1, le(semente + 20, [(150, 60, 1.0), (60, 30, 0.6)], velho))
        largo = largo * (0.45 + 0.9 * forca)
        return forca * (0.75 * np.exp(-(longe / largo) ** 2) * (0.75 + 0.25 * risco) + 0.3 * np.exp(-(longe / (5 * largo)) ** 2) * (0.8 + 0.35 * nevoa))

    fios = np.clip(filete(11, 0.8) + 0.9 * filete(12, 0.6) + 0.8 * filete(13, 0.45) + 0.8 * filete(14, 0.35), 0, 1.2)
    claro = degrau(0.7, 2.4, nevoa + 0.7 * faixa)
    fundo = degrau(0.3, 2.2, -faixa - 0.25 * nevoa)
    cor = 0.37 + 0.06 * faixa + 0.03 * nevoa + 0.012 * risco
    cor += 0.13 * claro - 0.22 * fundo * cor / 0.37
    cor += (0.92 - cor) * np.clip(fios, 0, 1) * 0.9
    cor = np.clip(cor, 0.06, 0.95)
    print("desenho", np.percentile(cor, [1, 10, 50, 90, 99]).round(2))
    for nivel, k in enumerate((4, 2, 1)):
        grava(encolhe(borra(cor, 0.6), k), f"mar-desenho-{nivel}.webp", 84)
    v = encolhe(f["v"], 4)
    giro = v / np.abs(v).max() * 0.5 + 0.5
    Image.fromarray((np.dstack([giro, np.zeros(giro.shape[:2])]) * 255 + 0.5).astype(np.uint8)).save(PASTA / "mar-giro.webp", lossless=True, method=6)

    # Um tapete: as faixas claras ficam um pouco acima das fundas, e o filete é uma dobra de névoa que pega sol.
    alto = borra(encolhe(0.55 * faixa + 0.35 * nevoa, 4), 5) + 0.25 * borra(encolhe(fios, 4), 1.5)
    metro = LADOS[0] / alto.shape[1]
    gz, gx = ((np.roll(alto, -1, e) - np.roll(alto, 1, e)) / (2 * metro) for e in (0, 1))
    sol = N.SOL
    luz = 0.47 - 1.1 * (sol[0] * gx + sol[2] * gz) + 0.05 * encolhe(np.clip(fios, 0, 1), 4) + 0.02 * encolhe(nevoa, 4)
    print("luz", np.percentile(luz, [1, 10, 50, 90, 99]).round(2))
    for nivel, k in enumerate((2, 1)):
        grava(encolhe(luz, k), f"mar-luz-{nivel}.webp", 88)
    grava(luz, "mar-luz-2.webp", 92)
    relevo = borra(encolhe(alto, 4), 1.5)
    relevo = 0.55 * relevo / np.abs(relevo).max() - 0.3
    # Perto do voo ele fica quase liso e logo abaixo de zero, que é onde a nave encosta.
    x = np.abs(np.arange(relevo.shape[1]) + 0.5 - relevo.shape[1] / 2) * LADOS[0] / relevo.shape[1]
    relevo = -0.3 + (relevo + 0.3) * (0.3 + 0.7 * degrau(6, 24, x))
    relevo = ndimage.zoom(relevo, 2, order=1, mode="grid-wrap", grid_mode=True)
    print("relevo", relevo.shape, relevo.min().round(2), relevo.max().round(2))
    grava((relevo - RELEVO[0]) / (RELEVO[1] - RELEVO[0]), "mar-relevo.webp", 96)


def miudo():
    """Ladrilho de perto, de 48 m: fiapos que o vento penteia de través e, em manchas, os gomos miúdos que dizem que aquilo é nuvem."""
    n, l = (512, 512), (48, 48)
    z, x = np.mgrid[0:n[0], 0:n[1]].astype(np.float32) * (l[0] / n[0]) - l[0] / 2
    torto = [N.ondas(n, l, [(24, 16, 1.0), (12, 8, 0.5)], 40 + e) for e in (0, 1)]
    onde = np.stack([z + 1.0 * torto[0], x + 2.5 * torto[1]], -1).astype(np.float32)
    a = N.sobre(N.ondas(n, l, [(24, 8, 1.0), (16, 4.5, 0.75), (10, 2.4, 0.5), (6, 1.2, 0.32), (3, 0.6, 0.2)], 43), onde, l)
    normal = lambda a: (a - a.mean()) / a.std()
    gomos = sum(f * np.abs(normal(N.ondas(n, l, [(1.5 * c, c, 1.0)], 47 + k))) for k, (c, f) in enumerate([(5, 1.0), (2.6, 0.7), (1.3, 0.45), (0.65, 0.3)]))
    manchas = degrau(-0.6, 1.2, normal(N.ondas(n, l, [(24, 16, 1.0), (12, 8, 0.6)], 48)))
    a = 0.5 + 0.135 * normal(normal(a) + 1.1 * manchas * normal(gomos))
    print("miudo", np.percentile(a, [1, 10, 50, 90, 99]).round(2))
    grava(a, "mar-miudo-1.webp", 84)
    grava(encolhe(a, 2), "mar-miudo-0.webp", 82)


def nuvens():
    """Os cúmulos são os de Júpiter (jupiter-mar.py): a folha guarda só forma e luz, e o branco do gelo é dado no jogo."""
    for f in (PASTA.parent / "jupiter").glob("nuvens*"):
        shutil.copy(f, PASTA)


if __name__ == "__main__":
    for etapa in ETAPAS:
        t = time.time()
        globals()[etapa]()
        print(f"{etapa}: {time.time() - t:.0f} s", flush=True)
