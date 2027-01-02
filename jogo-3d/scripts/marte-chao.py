"""
Assa as texturas do chão de Marte. As ferramentas, e o que é preciso instalar, estão em terreno.py.

  python scripts/marte-chao.py <pasta com os originais> graos lajes relevo pedras

Originais, da Poly Haven (CC0):
  <pasta>/tex: rock_boulder_cracked, rock_pitted_mossy, worn_rock_natural_01, cliff_side, gravelly_sand, sandy_gravel_02,
    red_laterite_soil_stones e sand_03
  <pasta>/rock: namaqualand_boulder_03, 04, 05 e 06, rock_07, rock_09 e boulder_01
`lajes` usa os grãos já assados, e precisa do que formacoes.py precisa. `relevo` chama o bun para tirar as alturas de
src/worlds/marte/relief.ts: se ele mudar, é preciso assar de novo.
"""
import subprocess, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from scipy.spatial import cKDTree
from terreno import PUBLIC, ROOT, SRC, TOP, even, light, quilt, save, scan, sizes, slopes, smooth, stamps, stone, stones_atlas, waves

# Luz do céu em relação à do sol no chão liso: é ela que clareia a sombra.
SKY = 0.2
# Lado do ladrilho de areia e lajes, em metros, e a altura das lajes que vale 1 no arquivo. Os mesmos de src/worlds/marte/terrain.ts.
TILE, TALL = 32.0, 0.8


def fit(a, n):
    return np.asarray(Image.fromarray(a.astype('f4')).resize((n, n), Image.BOX))


def tiled(rng, name, n, k):
    """Um escaneamento repetido `k` vezes em cada sentido, a partir de um ponto qualquer, com desvio 1."""
    a = fit(scan(name, 4096), n // k)
    return np.tile(np.roll(a / a.std(), rng.integers(0, n // k, 2), (0, 1)), (k, k))


def ripples(rng, n, side):
    """Ondinhas de vento: sobem devagar do lado do vento, caem depressa do outro, e se bifurcam. Alturas em metros."""
    c = np.arange(n) / n
    x, z = np.meshgrid(c, c)
    h = np.zeros((n, n), 'f4')
    # Três tamanhos, cada um com as suas manchas; entre elas a areia é lisa. O vento sopra para a frente e para a direita, como nas dunas.
    for length, tall, cells in ((1.15, 0.038, 4), (0.56, 0.022, 5), (0.36, 0.014, 7)):
        k = side / length
        bend = 1.5 * waves(rng, n, 4) + 0.5 * waves(rng, n, 11) + 0.16 * waves(rng, n, 31)
        p = (round(0.5 * k) * x - round(0.87 * k) * z + bend) % 1
        crest = np.where(p < 0.68, smooth(-0.25, 0.68, p), 1 - smooth(0.68, 1.08, p)) - 0.4
        here = smooth(0.0, 0.55, waves(rng, n, cells) + 0.35 * waves(rng, n, cells * 3))
        h += tall * here * (0.75 + 0.35 * waves(rng, n, 9)) * crest
    return h


def cracks(rng, n, side, count, most, deep, wide):
    """Rachaduras: as beiradas de placas irregulares, `count` por lado. Uma fração `most` delas se abre, umas bem, outras quase nada."""
    at = ((np.stack(np.meshgrid(*[np.arange(count)] * 2), -1) + rng.uniform(0.02, 0.98, (count, count, 2))) / count).reshape(-1, 2)
    c = (np.arange(n) + 0.5) / n
    x, z = np.meshgrid(c, c)
    bend = [0.013 * waves(rng, n, 9) + 0.005 * waves(rng, n, 34) + 0.0016 * waves(rng, n, 120) for _ in range(2)]
    tree, d, i = cKDTree(at, boxsize=1), np.empty((n, n, 3), 'f4'), np.empty((n, n, 3), 'i4')
    for j in range(n):
        d[j], i[j] = tree.query(np.stack([(x[j] + bend[0][j]) % 1, (z[j] + bend[1][j]) % 1], -1), k=3)
    luck, out = rng.uniform(size=4096).astype('f4'), np.zeros((n, n), 'f4')
    for k in (1, 2):
        apart = ((at[i[..., k]] - at[i[..., 0]] + 0.5) % 1 - 0.5).astype('f4')
        edge = (d[..., k] ** 2 - d[..., 0] ** 2) / (2 * np.hypot(apart[..., 0], apart[..., 1])) * side
        pair = (np.minimum(i[..., 0], i[..., k]) * 7919 + np.maximum(i[..., 0], i[..., k]) * 104729) % 4096
        out = np.maximum(out, np.clip(1.25 - 1.1 * luck[pair] / most, 0, 1) * np.exp(-((np.maximum(edge, 0) / wide) ** 1.2)))
    return deep * out


def slabs(rng, n, side):
    """
    Afloramentos: lajes ovais de um a oito metros, em bandos, umas por cima das outras, de ombro redondo, com camadas à mostra
    na beirada e partidas por rachaduras finas. Alturas em metros; a areia cobre o que fica baixo.
    """
    cell = side / n
    h, tone = np.zeros((n, n), 'f4'), np.ones((n, n), 'f4')
    warp = [0.75 * waves(rng, n, 13) + 0.24 * waves(rng, n, 41) + 0.05 * waves(rng, n, 130) for _ in range(2)]
    flocks = rng.uniform(0, side, (9, 2))
    for r in sizes(rng, 210, 0.5, 4.2, 1.2):
        x, z = flocks[rng.integers(9)] + rng.normal(0, 3.4, 2) if rng.uniform() < 0.75 else rng.uniform(0, side, 2)
        turn, thin, lean = rng.normal(0.5, 0.4), rng.uniform(0.35, 0.8), rng.uniform(-0.2, 0.2, 2)
        k = int((r + 1.3) / cell)
        j, i = [int(v / cell) + np.arange(-k, k) for v in (x, z)]
        at = np.ix_(i % n, j % n)
        dx, dz = (j * cell - x)[None] + warp[0][at], (i * cell - z)[:, None] + warp[1][at]
        u, v = (dx * np.cos(turn) + dz * np.sin(turn)) / r, (dz * np.cos(turn) - dx * np.sin(turn)) / (r * thin)
        edge = (1 - (abs(u) ** 2.4 + abs(v) ** 2.4) ** (1 / 2.4)) * r * thin
        one = min(0.7, 0.2 + 0.15 * r) * rng.uniform(0.6, 1.05) * (1 + lean[0] * u + lean[1] * v) * (1 - np.exp(-(np.maximum(edge, 0) / 0.42) ** 1.3))
        over = one > h[at]
        h[at], tone[at] = np.where(over, one, h[at]), np.where(over, rng.uniform(0.92, 1.08), tone[at])
    there = smooth(0, 0.15, h)
    h += there * (0.06 * waves(rng, n, 17) + 0.03 * waves(rng, n, 36))
    bed = 0.15
    t = (h + 0.05 * waves(rng, n, 20) + 0.02 * waves(rng, n, 60)) / bed
    h += there * (np.floor(t) + smooth(0.5, 1, t % 1) - t) * bed * 0.55 * smooth(-0.3, 0.35, waves(rng, n, 9))
    h -= cracks(rng, n, side, 10, 0.5, 0.1, 0.03) + cracks(rng, n, side, 21, 0.3, 0.05, 0.022)
    h += there * 0.013 * quilt(rng, n, [tiled(rng, t, n, 8) for t in ('rock_boulder_cracked', 'rock_pitted_mossy', 'worn_rock_natural_01')])
    h += there * 0.003 * tiled(rng, 'worn_rock_natural_01', n, 16)
    return np.clip(h, 0, TALL), tone * (1 + 0.06 * waves(rng, n, 30) + 0.04 * waves(rng, n, 90))


def grains():
    """Grãos de areia, cascalho e pedrinhas: 8 m de chão."""
    n, side = 4096, 8.0
    cell = side / n
    rng = np.random.default_rng(41)
    scans = stamps(rng)
    parts = [tiled(rng, t, n, 4) for t in ('gravelly_sand', 'sandy_gravel_02', 'red_laterite_soil_stones')]
    h = 0.0019 * np.clip(quilt(rng, n, parts, 7), -3, 4)
    h += 0.0022 * tiled(rng, 'sand_03', n, 2)
    tone = np.ones((n, n), 'f4')
    # O cascalho vem em manchas: quem enche o ladrilho por igual é a areia.
    thick = waves(rng, n, 5) + 0.5 * waves(rng, n, 13)
    for r in np.sort(sizes(rng, 9000, 0.006, 0.035, 1.9)):
        x, z = rng.uniform(0, n, 2)
        if thick[int(z), int(x)] > rng.uniform(0, 1.6):
            stone(h, tone, rng, x, z, r / cell, cell, scans)
    # Com a sombra funda do resto do chão, cada pedrinha viraria um pingo de tinta.
    e = light(h, cell, sky=0.55) * np.where(tone > 1, 0.85, 1)
    e = even(e, 0.06)
    for q, size, quality in ((2, 1536, 48), (1, 1024, 58)):
        save(f'marte/graos-{q}', e / e.mean(), size, quality)


def floor():
    """O ladrilho de 32 m: a luz da areia com ondinhas, a das lajes e a altura das lajes, um em cada canal. Precisa dos grãos prontos."""
    from formacoes import jpeg, planes
    n = 3072
    cell = TILE / n
    rng = np.random.default_rng(2012)
    sand = ripples(rng, n, TILE) + 0.002 * tiled(rng, 'sand_03', n, 8) + 0.016 * waves(rng, n, 40) + 0.006 * waves(rng, n, 110)
    sand = light(sand, cell, sky=SKY)
    rock, tone = slabs(rng, n, TILE)
    lit = light(rock, cell, sky=SKY) * tone
    sheet = np.stack([sand / TOP, lit / TOP, rock / TALL], -1)
    for q, size, loss in ((2, 1536, 6), (1, 1024, 6), (0, 768, 8)):
        s = np.dstack([fit(sheet[..., k], size) for k in range(3)])
        if not q:
            # O aparelho fraco lê uma textura só: os grãos já vêm multiplicados.
            fine = np.asarray(Image.open(PUBLIC / 'marte/graos-1.webp').convert('L')).astype('f4')
            fine = np.tile(fit(fine / fine.mean(), size // 4), (4, 4))
            s[..., :2] *= fine[..., None]
        out = PUBLIC / f'marte/chao-{q}.jpg'
        jpeg(out, planes(np.clip(s, 0, 1) * 255), loss)
        print(out.name, size, s.mean((0, 1)).round(3), s.std((0, 1)).round(3), out.stat().st_size // 1024, 'KB', flush=True)


def ground():
    """O chão inteiro, 512 m, com as alturas que o próprio jogo calcula: a luz do relevo e o mapa do que cobre cada lugar."""
    n, side = 4096, 512.0
    cell = side / n
    tmp = SRC / 'relevo'
    tmp.mkdir(exist_ok=True)
    code = f"""import {{ relief }} from '{ROOT}/src/worlds/marte/relief.ts';
      await Bun.write('{tmp}/fino.f32', relief(2048, 1.6).h); await Bun.write('{tmp}/malha.f32', relief(1024).h);"""
    subprocess.run(['bun', '-e', code], check=True)
    rng = np.random.default_rng(19)
    h = np.fromfile(tmp / 'fino.f32', 'f4').reshape(2048, 2048)
    c = np.arange(n) / 2
    # Entorta as bordas dos degraus: o que o jogo desenha com conta fica com cara de coisa quebrada.
    warp = [sum(a * waves(rng, n, k) for k, a in ((40, 1.3), (110, 0.8), (290, 0.35), (700, 0.14))) / (2 * cell) for _ in range(2)]
    h = map_coordinates(h, [c[:, None] + warp[0], c[None, :] + warp[1]], order=1, mode='grid-wrap').astype('f4')
    steep = smooth(0.1, 0.45, np.hypot(*slopes(gaussian_filter(h, 4, mode='wrap'), cell)))
    # Camada fina na encosta, com 25 cm por ponto, viraria um pente de sombras borradas: quem as desenha é o ladrilho das lajes.
    h += (0.012 + 0.02 * steep) * quilt(rng, n, [tiled(rng, t, n, 32) for t in ('rock_boulder_cracked', 'cliff_side', 'rock_pitted_mossy')], 29) + 0.02 * waves(rng, n, 500)
    m = np.fromfile(tmp / 'malha.f32', 'f4').reshape(1024, 1024)
    base = [zoom((np.roll(m, -8, k) - np.roll(m, 8, k)) / 8.0, 4, order=1, mode='grid-wrap', grid_mode=False) for k in (1, 0)]
    e = light(h, cell, base, SKY)
    # Mais que isto não aparece: de perto quem manda são os ladrilhos.
    for q, size in ((2, 2048), (1, 1536), (0, 1024)):
        save(f'marte/relevo-{q}', e, size, 64)
    # R: quanta laje aparece. G: quanta ondinha. B: claridade do que cobre o chão, com 0,5 no meio.
    s = 1024
    w = lambda k: waves(rng, s, k)
    bare = 0.5 + 0.36 * w(9) + 0.3 * w(23) + 0.12 * w(60)
    bare = np.maximum(bare, smooth(0.15, 0.6, fit(steep, s)) * 1.1)
    wavy = smooth(-0.6, 0.1, w(12) + 0.4 * w(31)) * (1 - 0.6 * smooth(0.6, 0.95, bare))
    shade = 0.5 + 0.22 * w(7) + 0.16 * w(19) + 0.1 * w(52)
    mix = Image.fromarray((np.clip(np.dstack([bare, wavy, shade]), 0, 1) * 255).astype('u1'))
    for q, size in ((1, 512), (0, 256)):
        out = PUBLIC / f'marte/manchas-{q}.webp'
        mix.resize((size, size), Image.BOX).save(out, quality=88, method=6)
        print(out.name, out.stat().st_size // 1024, 'KB', flush=True)


if __name__ == '__main__':
    for job in sys.argv[2:]:
        {'graos': grains, 'lajes': floor, 'relevo': ground, 'pedras': lambda: stones_atlas('marte', air=0.8)}[job]()
