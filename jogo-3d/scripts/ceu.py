#!/usr/bin/env python3
"""
Prepara a foto da Terra que o céu usa: public/mundos/lua/terra.webp.

A foto é da câmera EPIC, do satélite DSCOVR, tirada em 20/09/2021 às 15h19 UTC, com o Brasil no meio.
Crédito: NASA EPIC Team. Uso livre, também comercial: https://epic.gsfc.nasa.gov/about

  curl -O https://epic.gsfc.nasa.gov/archive/natural/2021/09/20/png/epic_1b_20210920151938.png
  python3 scripts/ceu.py epic_1b_20210920151938.png

Precisa de numpy e Pillow.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# Centro e raio do disco na foto, em pixels, medidos pela borda.
CX, CY, R = 1021.2, 1023.1, 834.9
SIZE = 512

photo = np.asarray(Image.open(sys.argv[1]).convert("RGB")) / 255.0
light = np.where(photo <= 0.04045, photo / 12.92, ((photo + 0.055) / 1.055) ** 2.4)

# Quadrado que cabe exatamente no disco. Fora dele, repete a cor da borda, para não sobrar contorno preto.
n = SIZE * 3
y, x = (np.mgrid[:n, :n] + 0.5) / n * 2 - 1
r = np.hypot(x, y)
inside = np.minimum(1, 0.985 / np.maximum(r, 1e-6))
px, py = CX + x * inside * R - 0.5, CY + y * inside * R - 0.5
i, j = px.astype(int), py.astype(int)
a, b = (px - i)[..., None], (py - j)[..., None]
disc = (light[j, i] * (1 - a) + light[j, i + 1] * a) * (1 - b) + (light[j + 1, i] * (1 - a) + light[j + 1, i + 1] * a) * b

# Na foto o sol bate de frente e a borda escurece. Aqui essa luz sai: quem ilumina é o sol do jogo.
facing = np.sqrt(np.maximum(0, 1 - np.minimum(r, 0.985) ** 2))
disc /= (np.maximum(facing, 0.17) ** 0.55)[..., None]

disc = disc.reshape(SIZE, 3, SIZE, 3, 3).mean((1, 3))
disc *= 1.55
# A câmera do satélite vê o azul do ar por cima de tudo, e a Terra fica lavada quando é pequena na tela.
# Tira essa névoa e devolve a cor: mar fundo, mata e nuvem branca, como nas fotos da Apollo.
disc = np.maximum(0, disc - [0.014, 0.034, 0.052])
grey = disc @ [0.3, 0.59, 0.11]
disc = np.clip(grey[..., None] + (disc - grey[..., None]) * 1.35, 0, 1) ** 1.12
out = np.where(disc <= 0.0031308, disc * 12.92, 1.055 * disc ** (1 / 2.4) - 0.055)
target = Path(__file__).parent.parent / "public/mundos/lua/terra.webp"
target.parent.mkdir(exist_ok=True)
Image.fromarray((out * 255 + 0.5).astype(np.uint8)).save(target, quality=86, method=6)
print(target, target.stat().st_size, "bytes; claro", np.percentile(disc, [1, 50, 99]).round(3))
