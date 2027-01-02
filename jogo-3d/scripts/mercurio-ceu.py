"""
Recorta a Via Láctea que fica rente ao horizonte de Mercúrio.

  python scripts/mercurio-ceu.py <milkyway_2020_4k_gal.exr>

O mapa é o "Deep Star Maps 2020" da NASA/Goddard Space Flight Center Scientific Visualization Studio (domínio público), só com as
estrelas que não se separam a olho nu: https://svs.gsfc.nasa.gov/4851. Precisa de numpy, opencv e OpenEXR.
"""
import sys
from pathlib import Path
import cv2
import numpy as np
import OpenEXR

# O pedaço de céu na tela, em graus. Os mesmos números de src/worlds/mercurio/sky.ts.
SIDE, LOW, HIGH = 62, -4, 26
# Longitude galáctica no meio da tela, altura do centro da faixa acima do horizonte e quanto ela pende.
MIDDLE, LIFT, LEAN = 8, 5.5, np.radians(-7)

sky = OpenEXR.File(sys.argv[1]).channels()['RGB'].pixels.astype('f4')
h, w = sky.shape[:2]
W, H = 1024, 256
az = np.radians(np.linspace(-SIDE, SIDE, W))
el = np.arctan(np.linspace(np.tan(np.radians(HIGH)), np.tan(np.radians(LOW)), H)) - np.radians(LIFT)
a, e = np.meshgrid(az, el)
# Do que se vê na tela para as coordenadas da galáxia: gira em torno do centro da tela.
x, y, z = np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)
y, z = y * np.cos(LEAN) - z * np.sin(LEAN), y * np.sin(LEAN) + z * np.cos(LEAN)
lon, lat = np.degrees(np.arctan2(y, x)) + MIDDLE, np.degrees(np.arcsin(z))
# No mapa o centro da galáxia fica no meio e a longitude cresce para a esquerda.
out = cv2.remap(sky, (((0.5 - lon / 360) % 1) * w).astype('f4'), ((0.5 - lat / 180) * h).astype('f4'), cv2.INTER_LINEAR, borderMode=cv2.BORDER_WRAP)
out = cv2.GaussianBlur(out, (0, 0), 0.8)
gray = out @ np.array([0.3, 0.59, 0.11])
print('luz', [round(float(v), 4) for v in np.percentile(gray, (5, 50, 95, 99.9))])
# Mais azul que de verdade, como no céu do jogo original, e mais forte perto do horizonte. Some antes das beiradas da tira.
out = (0.45 * out + 0.55 * gray[..., None]) * [0.5, 0.86, 1.5] / np.percentile(gray, 99)
fade = np.clip((HIGH - LIFT - np.degrees(el)) / 9, 0, 1)
out = out * (fade * fade * (3 - 2 * fade))[:, None, None] * 0.32
srgb = np.where(out < 0.0031308, out * 12.92, 1.055 * np.maximum(out, 1e-6) ** (1 / 2.4) - 0.055)
# Um chuvisco menor que um degrau de 8 bits: o escuro não vira faixas.
srgb = np.clip(srgb * 255 + np.random.default_rng(1).uniform(0, 1, srgb.shape), 0, 255).astype('u1')
file = Path(__file__).resolve().parent.parent / 'public/mundos/mercurio/via-lactea.webp'
cv2.imwrite(str(file), srgb[..., ::-1], [cv2.IMWRITE_WEBP_QUALITY, 82])
print(srgb.shape, file.stat().st_size // 1024, 'KB')
