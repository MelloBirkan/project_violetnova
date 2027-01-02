"""Prepara os céus pintados para o jogo: deixa o horizonte reto, estende o alto para a tela em pé e grava em três tamanhos.

Cada céu cobre 120 graus de largura. Na altura, a imagem é cilíndrica: a linha v guarda a tangente do ângulo,
de TAN[0], abaixo do horizonte, até TAN[1]. O jogo usa os mesmos números em src/worlds/kit/sky.ts.
"""
import sys
import numpy as np
from PIL import Image

LARGURA = np.deg2rad(120)
TAN = (-0.20, 0.8472)  # 2:1 com 120 graus de largura
TAMANHOS = {2: 4096, 1: 3072, 0: 2048}
# Pontos do horizonte em cada pintura: x e y em fração da imagem.
HORIZONTE = {
    "terra": [(0, .760), (1, .760)],
    "venus": [(0, .737), (.16, .727), (.28, .7205), (.40, .7178), (.55, .7178), (.68, .721), (.78, .726), (.9, .736), (1, .7445)],
    "marte": [(0, .783), (1, .783)],
    "jupiter": [(0, .7795), (.2, .7785), (.4, .7775), (.55, .7775), (.75, .780), (.9, .7855), (1, .790)],
    "saturno": [(0, .7575), (.25, .7550), (.5, .7540), (.75, .7555), (1, .7600)],
    "urano": [(0, .7145), (.1, .7090), (.2, .7050), (.33, .7030), (.45, .7040), (.55, .7075), (.65, .7125), (.75, .7200), (.85, .7300), (.93, .7395), (1, .7505)],
    "netuno": [(0, .6300), (.2, .6290), (.4, .6285), (.55, .6290), (.7, .6330), (.8, .6370), (1, .6440)],
}

# Quanto da altura da pintura sobra acima do horizonte: achatada, o alto dela desce para dentro da tela deitada.
ACHATA = {"jupiter": .68}


def prepara(nome, origem):
    im = np.asarray(Image.open(f"{origem}/{nome}.png").convert("RGB"), dtype=np.float32) / 255
    h, w = im.shape[:2]
    W = TAMANHOS[2]
    H = W // 2
    por_tan = w / LARGURA  # pontos da pintura por unidade de tangente, a mesma medida da largura
    x = (np.arange(W) + .5) / W
    px, py = zip(*HORIZONTE[nome])
    # Curva suave pelos pontos medidos: linhas retas entre eles deixariam quinas no horizonte.
    fino = np.interp(np.linspace(0, 1, W * 2), px, py)
    k = np.hanning(W // 4 | 1)
    fino = np.convolve(np.pad(fino, len(k) // 2, mode="reflect", reflect_type="odd"), k / k.sum(), "valid")
    hor = np.interp(x, np.linspace(0, 1, W * 2), fino) * h
    t = TAN[1] - (np.arange(H) + .5) / H * (TAN[1] - TAN[0])
    sy = hor[None, :] - (t / np.where(t > 0, ACHATA.get(nome, 1), 1))[:, None] * por_tan
    sx = np.broadcast_to(x[None, :] * w - .5, sy.shape)
    # Acima da pintura não há imagem: as primeiras linhas continuam em espelho por um palmo e se desmancham
    # na cor média da beirada de cima, cada vez mais lisa. Só a tela em pé chega a ver este pedaço.
    fora = np.maximum(0, -sy) / h
    sy = np.clip(np.abs(sy), 0, h - 1.001)
    out = amostra(im, sx, sy)
    if fora.max() > 0:
        faixa = im[: h // 22].mean(0)
        faixa = np.stack([np.interp(x * w, np.arange(w) + .5, faixa[:, c]) for c in range(3)], 1)
        camadas = []
        for largura in (W // 12, W // 5, W // 2):
            k = np.hanning(largura | 1)[:, None]
            cheia = np.pad(faixa, ((largura // 2, largura // 2), (0, 0)), mode="edge")
            camadas.append(np.stack([np.convolve(cheia[:, c], k[:, 0] / k.sum(), "same")[largura // 2: largura // 2 + W] for c in range(3)], 1))
        suave = lambda a, b: (lambda p: p * p * (3 - 2 * p))(np.clip((fora - a) / (b - a), 0, 1))[..., None]
        longe = camadas[0][None] * (1 - suave(.02, .07)) + camadas[1][None] * suave(.02, .07)
        longe = longe * (1 - suave(.06, .2)) + camadas[2][None] * suave(.06, .2)
        grao = np.random.default_rng(7).normal(0, .006, (H, W, 1)).astype(np.float32)
        out = np.where(fora[..., None] > 0, out * (1 - suave(0, .05)) + (longe + grao) * suave(0, .05), out)
    return np.clip(out, 0, 1)


def amostra(im, x, y):
    h, w = im.shape[:2]
    x = np.clip(x, 0, w - 1.001)
    x0, y0 = x.astype(np.int32), y.astype(np.int32)
    fx, fy = (x - x0)[..., None].astype(np.float32), (y - y0)[..., None].astype(np.float32)
    a, b = im[y0, x0], im[y0, x0 + 1]
    c, d = im[y0 + 1, x0], im[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


if __name__ == "__main__":
    origem, destino, *nomes = sys.argv[1:]
    for nome in nomes or HORIZONTE:
        grande = Image.fromarray((prepara(nome, origem) * 255).round().astype(np.uint8))
        for nivel, largura in TAMANHOS.items():
            im = grande if largura == grande.width else grande.resize((largura, largura // 2), Image.LANCZOS)
            im.save(f"{destino}/{nome}-{nivel}.webp", quality=[84, 88, 92][nivel], method=6)
        grande.resize((1600, 800), Image.LANCZOS).save(f"{destino}/_{nome}.jpg", quality=88)
        print(nome, "ok", flush=True)
