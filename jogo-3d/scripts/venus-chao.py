"""
Assa as texturas do chão de Vênus: as lajes de basalto que as sondas Venera fotografaram, rachadas em polígonos, o pó ocre
entre elas e a lava em algumas rachaduras. As ferramentas, e o que é preciso instalar, estão em terreno.py; aqui, também numba.

  python scripts/venus-chao.py <pasta com os originais> po basalto lajes relevo pedras

Originais:
  <pasta>/tex: rock_boulder_cracked, seaside_rock, rock_face_03, dry_riverbed_rock, sand_03, dense_sand e dry_ground_rocks
  <pasta>/rock: boulder_01, coast_rocks_05, namaqualand_boulder_02 a 04, rock_07 e rock_09
`relevo` chama o bun para tirar as alturas de src/worlds/venus/relief.ts: se ele mudar, é preciso assar de novo.
"""
import math, subprocess, sys
import numba as nb
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from terreno import PUBLIC, ROOT, SRC, TOP, even, light, quilt, save, scan, sizes, slopes, smooth, stamps, stone, stones_atlas, waves

# A luz do céu de nuvens, em relação à do sol no chão liso: a sombra de Vênus é macia e alaranjada, nunca preta.
SKY = 0.5
# Quanto a câmera olha para baixo no chão logo adiante da nave: metros de altura por metro de chão.
DOWN = 0.5


def drift(rng, n, rows, cols):
    """Ruído suave que se repete, com um número de ondulações em cada direção."""
    g = np.pad(rng.uniform(-1, 1, (rows, cols)).astype('f4'), 3, mode='wrap')
    return map_coordinates(g, np.meshgrid(np.arange(n) * rows / n + 3, np.arange(n) * cols / n + 3, indexing='ij'), order=3, mode='nearest')


def fbm(rng, n, cells, octaves=4):
    return sum(waves(rng, n, cells * 2 ** k) * 0.55 ** k for k in range(octaves))


def tiles(rng, n):
    """Leitor de relevo escaneado: `count` ladrilhos lado a lado, reduzidos pela média, sem as ondas maiores que `sigma`."""
    def read(name, count, sigma=0.0):
        k = n // count
        a = np.asarray(Image.fromarray(scan(name, 4096)).resize((k, k), Image.BOX))
        a = a - gaussian_filter(a, sigma * k, mode='wrap') if sigma else a
        return np.tile(np.roll(a / a.std(), rng.integers(0, k, 2), (0, 1)), (count, count))
    return read


@nb.njit(parallel=True, fastmath=True)
def voronoi(u, v, spots):
    """Polígonos que se repetem: distância até a beirada, em lados de célula, número do polígono e para onde fica o centro."""
    n, c = u.shape[0], spots.shape[0]
    edge, name, du, dv = np.empty((n, n), np.float32), np.empty((n, n), np.int32), np.empty((n, n), np.float32), np.empty((n, n), np.float32)
    for y in nb.prange(n):
        for x in range(n):
            a, b = u[y, x], v[y, x]
            i, j = int(np.floor(a)), int(np.floor(b))
            best, bi, bj, bu, bv = 1e9, 0, 0, 0.0, 0.0
            for p in range(i - 2, i + 3):
                for q in range(j - 2, j + 3):
                    s, t = p + spots[q % c, p % c, 0] - a, q + spots[q % c, p % c, 1] - b
                    d = s * s + t * t
                    if d < best:
                        best, bi, bj, bu, bv = d, p, q, s, t
            near = 1e9
            for p in range(bi - 2, bi + 3):
                for q in range(bj - 2, bj + 3):
                    if p == bi and q == bj:
                        continue
                    s, t = p + spots[q % c, p % c, 0] - a - bu, q + spots[q % c, p % c, 1] - b - bv
                    near = min(near, ((bu + s / 2) * s + (bv + t / 2) * t) / np.sqrt(s * s + t * t + 1e-9))
            edge[y, x], name[y, x], du[y, x], dv[y, x] = near, (bj % c) * c + bi % c, bu, bv
    return edge, name, du, dv


@nb.njit(parallel=True)
def facing(h, cell):
    """
    Em que linha do relevo bate o olhar de quem vem de +z, para cada ponto do chão liso, e quanto de parede há ali: 0 no
    alto da laje, de 1 (pé) a 2 (quina) na face que ela mostra. A câmera nunca vira: a espessura pode vir pintada.
    """
    n, drop = h.shape[0], DOWN * cell
    near, far = int(h.max() / drop) + 2, int(h.min() / drop) - 2
    row, wall = np.zeros((n, n), np.int32), np.zeros((n, n), np.float32)
    for x in nb.prange(n):
        for z in range(n):
            for s in range(near, far, -1):
                top = h[(z + s) % n, x]
                if top >= s * drop:
                    row[z, x] = (z + s) % n
                    foot = h[(z + s + 3) % n, x]
                    if top - foot > 4 * cell:
                        wall[z, x] = 1 + min(1.0, max(0.0, (s * drop - foot) / (top - foot)))
                    break
    return row, wall


def plates(n, side):
    """
    Um pedaço do pavimento: a luz, a altura da rocha acima do pó e o calor das rachaduras. Derrames de lava esfriam e racham
    em placas grandes, que o vento e o calor partem em outras menores; cada uma tem o seu nível e a sua inclinação.
    """
    cell, rng = side / n, np.random.default_rng(1982)
    metres = lambda m: max(2, round(side / m))
    y, x = np.meshgrid(np.arange(n, dtype='f4') * cell, np.arange(n, dtype='f4') * cell, indexing='ij')
    # Fratura de pedra serpenteia em várias escalas: o polígono perde a cara de régua.
    bend = [sum(a * waves(rng, n, metres(m)) for m, a in ((5, 0.55), (1.7, 0.2), (0.6, 0.075), (0.2, 0.028))) for _ in range(2)]
    x, y = x + bend[0], y + bend[1]

    def cut(size, loose):
        c = metres(size)
        spots = (0.5 + loose * rng.uniform(-0.5, 0.5, (c, c, 2))).astype('f4')
        e, i, du, dv = voronoi((x / side * c).astype('f4'), (y / side * c).astype('f4'), spots)
        luck = rng.uniform(size=(4, c * c)).astype('f4')
        k = side / c
        return e * k, [l[i] for l in luck], du * k, dv * k

    big, a, ax, ay = cut(8.5, 0.95)
    mid, b, bx, by = cut(3.1, 0.95)
    small, c, *_ = cut(1.05, 0.9)
    wide = lambda m, low, high: low + (high - low) * (0.5 + 0.5 * np.clip(1.4 * waves(rng, n, metres(m)), -1, 1))
    w1, w2, w3 = wide(4, 0.05, 0.17), wide(2.5, -0.035, 0.075), wide(3.5, -0.15, 0.02)

    # Placas altas, placas rentes ao pó e, aqui e ali, uma que afundou ou se desfez.
    level = np.where(a[0] < 0.2, 0.03 + 0.05 * a[1], 0.2 + 0.4 * a[1] ** 1.3) + 0.12 * (b[1] - 0.5)
    level -= 0.30 * (b[0] < 0.10)
    tilt = 0.11 * ((a[2] - 0.5) * ax + (a[3] - 0.5) * ay) + 0.15 * ((b[2] - 0.5) * bx + (b[3] - 0.5) * by)
    # O basalto sai em lâminas: a beirada desce em degraus.
    d = np.minimum(big - w1, np.where(w2 > 0, mid - w2, 9))
    step = 0.09 * (1 - smooth(0, 0.035, d - wide(1.3, 0.0, 0.3))) + 0.08 * (1 - smooth(0, 0.04, d - wide(2.2, -0.1, 0.9))) * (a[2] > 0.35)
    tex = tiles(rng, n)
    t = max(1, round(side / 16)) * 4
    rough = quilt(rng, n, [tex('rock_boulder_cracked', t, 0.12), tex('dry_riverbed_rock', t, 0.08), tex('seaside_rock', t // 2, 0.12), tex('rock_boulder_cracked', t // 2, 0.08).T], metres(7))
    fine = quilt(rng, n, [tex('seaside_rock', t, 0.1), tex('seaside_rock', t * 2, 0.15).T], metres(5))
    # Umas placas são lisas e outras, encordoadas.
    rope = 0.013 * np.sin((x * np.cos(a[3] * 6.3) + y * np.sin(a[3] * 6.3)) * (16 + 10 * a[2]) + 5 * bend[0] + 3 * waves(rng, n, metres(1.6))) * smooth(0.86, 0.95, b[2])
    rock = level + tilt - step * smooth(0.06, 0.2, level) + (0.016 + 0.018 * b[3]) * np.clip(rough, -3, 2.5) + 0.006 * fine + rope
    gap = lambda e, w: smooth(-0.01, 0.045, e - w)
    solid = gap(big, w1) * gap(mid, w2) * (0.5 + 0.5 * gap(small, w3))
    rock = rock * solid - 0.16 * (1 - gap(big, w1)) - 0.10 * (1 - gap(mid, w2))
    # O pó enche o que é baixo e se encosta no que é alto.
    dust = 0.035 * waves(rng, n, metres(6)) + 0.012 * waves(rng, n, metres(1.4)) + 0.16 * gaussian_filter(np.clip(rock, -0.05, 0.5), 0.9 / cell, mode='wrap')
    above = rock - dust

    # Calor: 0 a 0,5 é o clarão na pedra, 0,5 a 1 é a lava. Só parte das rachaduras grandes, e em poucas a lava abre um leito.
    live = smooth(-0.15, 0.25, waves(rng, n, metres(12)) + 0.35 * waves(rng, n, metres(4)))
    bed = smooth(0.35, 0.8, waves(rng, n, metres(11)))
    half = w1 * (0.55 + 0.45 * live) + 0.42 * bed * live
    ragged = 0.30 * waves(rng, n, metres(0.9)) + 0.2 * waves(rng, n, metres(0.35)) + 0.06 * np.clip(rough, -2, 2)
    melt = (1 - smooth(0.45, 1.05, big / half + ragged)) * live
    thin = (1 - smooth(0.3, 1.0, mid / np.maximum(w2, 0.03) + ragged)) * smooth(0.3, 0.6, live * (1 - smooth(1.2, 3.2, big)))
    melt = np.maximum(melt, 0.6 * thin)
    glow = live * np.maximum(1 / (1 + (np.maximum(big - half, 0) / 0.30) ** 2), 0.45 * smooth(0.3, 0.6, live) / (1 + (mid / 0.16) ** 2) * (1 - smooth(1.2, 3.2, big)))
    heat = np.where(melt > 0.1, 0.5 + 0.5 * melt, 0.5 * np.clip(glow, 0, 1))

    h = np.maximum(rock, dust)
    # A lava enche a rachadura quase até a beirada: mais funda, sumiria atrás da laje da frente.
    h = np.where(melt > 0.1, np.maximum(h, 0.9 * gaussian_filter(h, 0.5 / cell, mode='wrap')), h)
    tone = np.where(above > 0, 1 + 0.34 * (b[0] - 0.5) + 0.2 * (a[2] - 0.5) + 0.13 * (c[1] - 0.5) + 0.07 * np.clip(rough, -2, 2), 1).astype('f4')
    scans = stamps(rng)
    # Lascas soltas, quase todas junto das beiradas.
    area = (side / 64) ** 2
    spots = rng.uniform(0, n, (int(26000 * area), 2))
    r = sizes(rng, len(spots), 0.035, 0.34, 1.9)
    near = d[spots[:, 1].astype(int), spots[:, 0].astype(int)]
    stones_ = np.ones((n, n), 'f4')
    for (px, pz), s in sorted(zip(spots[near < 0.25 + 1.2 * rng.uniform(size=len(near)) ** 5], r), key=lambda q: -q[1]):
        stone(h, stones_, rng, px, pz, s / cell, cell, scans)
    above = np.where(stones_ > 1.01, np.maximum(above, 0.3), above)
    e = light(h.astype('f4'), cell, sky=SKY) * tone * np.where(stones_ > 1.01, 1.05, 1)
    print('lajes: sombra', float((e < 0.45).mean()), 'rocha', float((above > 0).mean()), flush=True)

    # A face que a laje mostra é pedra recém-partida, sem pó em cima: mais escura que o alto, e mais ainda no pé.
    row, wall = facing(h.astype('f4'), cell)
    column, edge, up = np.arange(n)[None], wall > 0, np.clip(wall - 1, 0, 1)
    e, above, foot, heat = e[row, column], above[row, column], heat[(row + 3) % n, column], heat[row, column]
    e = np.where(edge, np.minimum(e, 1.1) * (0.14 + 0.42 * up) * (1 + 0.2 * np.clip(rough, -2, 2)), e)
    above = np.where(edge, above * up, above)
    heat = np.where(edge, np.minimum(foot, 0.5) * (1 - 0.7 * up), heat)
    return even(e, 0.25), np.clip((above + 0.12) / 0.6, 0, 1), heat


def write(name, a, size, quality):
    """Dados de 0 a 1, um canal só."""
    save(f'venus/{name}', a * TOP, size, quality)


def slabs():
    e, above, heat = plates(3072, 64.0)
    for q, size, loss in ((2, 2048, 52), (1, 1536, 50)):
        save(f'venus/lajes-{q}', e, size, loss)
    for q, size, soft in ((2, 1536, 1024), (1, 1024, 768)):
        write(f'altura-{q}', above, size, 70)
        write(f'lava-{q}', heat, soft, 76)
    # O aparelho fraco lê o grão já multiplicado nas lajes, num ladrilho menor.
    e, above, heat = plates(1536, 32.0)
    fine = [np.tile(np.asarray(Image.open(PUBLIC / f'venus/{k}-1.webp').convert('L').resize((384, 384), Image.BOX)).astype('f4') / 255 * TOP, (4, 4)) for k in ('po', 'basalto')]
    rock = smooth(0.15, 0.25, above)
    save('venus/lajes-0', e * (fine[0] * (1 - rock) + fine[1] * rock), 1024, 54)
    write('altura-0', above, 512, 70)
    write('lava-0', heat, 512, 76)


def micro(seed):
    """Oito metros de miúdo: pontos, metros por ponto, sorteio e leitor de pedra escaneada."""
    n, rng = 4096, np.random.default_rng(seed)
    return n, 8.0 / n, rng, tiles(rng, n)


def sand():
    """O pó ocre, com areia grossa e pedrinhas."""
    n, cell, rng, tex = micro(13)
    scans = stamps(rng)
    h = 0.006 * quilt(rng, n, [tex('sand_03', 2), tex('dense_sand', 2), tex('sand_03', 2)[::-1]])
    h += 0.0016 * np.clip(quilt(rng, n, [tex('dry_ground_rocks', 4, 0.1), tex('dense_sand', 4, 0.1), tex('dry_ground_rocks', 4, 0.1).T], 11), -2, 3)
    tone = np.ones((n, n), 'f4')
    for r in np.sort(sizes(rng, 1500, 0.006, 0.055, 2.0)):
        stone(h, tone, rng, *rng.uniform(0, n, 2), r / cell, cell, scans)
    e = light(h, cell, sky=SKY) * np.where(tone > 1, 0.55, 1) * (1 + 0.04 * waves(rng, n, 40))
    e = even(e, 0.05)
    save('venus/po-2', e / e.mean(), 1024, 52)
    save('venus/po-1', e / e.mean(), 768, 62)


def crust():
    """A casca do basalto."""
    n, cell, rng, tex = micro(14)
    h = 0.012 * quilt(rng, n, [tex('rock_boulder_cracked', 2, 0.1), tex('seaside_rock', 2, 0.1), tex('rock_boulder_cracked', 2, 0.1).T[::-1]], 5)
    h += 0.004 * np.clip(quilt(rng, n, [tex('seaside_rock', 4, 0.15), tex('seaside_rock', 8, 0.15).T, tex('seaside_rock', 4, 0.15)[::-1]], 9), -3, 2.5)
    # Bolhas de gás presas na lava.
    for r in np.sort(sizes(rng, 2600, 0.005, 0.03, 2.4)):
        x, z = rng.uniform(0, n, 2).astype(int)
        R = int(r / cell) + 2
        i, j = np.arange(x - R, x + R + 1), np.arange(z - R, z + R + 1)
        q = np.hypot(i[None, :] - x, (j[:, None] - z) * rng.uniform(0.7, 1.4)) * cell / r
        h[np.ix_(j % n, i % n)] -= 0.55 * r * (1 - smooth(0.35, 1, q))
    e = light(h, cell, sky=SKY)
    e = even(e * (1 + 0.09 * np.clip(h / h.std(), -2, 2) * 0.5), 0.06)
    save('venus/basalto-2', e / e.mean(), 1024, 56)
    save('venus/basalto-1', e / e.mean(), 768, 62)


# A conta de src/worlds/venus/ground.ts: onde o ladrilho das lajes troca de começo.
def zone(x, z, side=512.0):
    w = 2 * math.pi / side
    return z * 7 / side + 0.5 * np.sin(2 * w * x + 1.1 * np.sin(3 * w * z)) + 0.28 * np.sin(5 * w * x + 1.7 * np.sin(2 * w * z))


def ground():
    """O chão inteiro, 512 m: a luz do relevo e o mapa do que há em cada lugar."""
    n, side = 3072, 512.0
    cell, tmp = side / n, SRC / 'relevo'
    tmp.mkdir(exist_ok=True)
    code = f"import {{ relief }} from '{ROOT}/src/worlds/venus/relief.ts'; for (const n of [1024, 2048]) await Bun.write(`{tmp}/${{n}}.f32`, relief(n).h);"
    subprocess.run(['bun', '-e', code], check=True)
    h, mesh = (np.fromfile(tmp / f'{k}.f32', 'f4').reshape(k, k) for k in (2048, 1024))
    h = zoom(h, n / 2048, order=1, mode='grid-wrap', grid_mode=True)
    rng = np.random.default_rng(17)
    g = (np.arange(n, dtype='f4') + 0.5) * cell - side / 2
    x, z = np.meshgrid(g, g)
    # Morro de lava velha: blocos e cristas que o pó não cobre.
    steep = gaussian_filter(np.hypot(*slopes(h, cell)), 1.0 / cell, mode='wrap')
    hill = smooth(0.10, 0.34, steep + 0.10 * fbm(rng, n, 40, 3))

    # Quanto pó há em cada lugar. As emendas do ladrilho das lajes ficam sempre debaixo de uma faixa dele.
    k = zone(x, z)
    seam = np.abs(k - np.round(k)) / np.hypot(*np.gradient(k, cell))
    bands = 0.62 * drift(rng, n, 11, 5) + 0.42 * drift(rng, n, 19, 11) + 0.24 * waves(rng, n, 37) + 0.12 * waves(rng, n, 90)
    dust = 0.33 + 0.66 * bands
    dust = dust * (1 - hill) + 0.16 * hill
    dust = np.clip(np.maximum(dust, 1.3 - 1.1 * smooth(1.5, 5.5, seam + 1.5 * waves(rng, n, 60))), 0, 1)
    lava = smooth(0.0, 0.5, 1.15 * waves(rng, n, 9) + 0.5 * waves(rng, n, 21) + 0.32) * (1 - smooth(0.55, 0.8, dust))
    stain = 0.5 + 0.28 * fbm(rng, n, 7, 5)
    small = lambda a, size: np.asarray(Image.fromarray(a.astype('f4')).resize((size, size), Image.BOX))
    rgb = np.dstack([small(c, 256) for c in (dust, lava, stain)])
    Image.fromarray((np.clip(rgb, 0, 1) * 255 + 0.5).astype('u1')).save(PUBLIC / 'venus/manchas.webp', quality=92, method=6)
    print('pó', float((dust > 0.6).mean()), 'lava', float((lava > 0.4).mean()), flush=True)
    del g, k, seam, bands, lava, stain, steep

    # Aspereza dos morros e, no pó, as ondas que o vento deixou.
    tex = tiles(rng, n)
    rough = quilt(rng, n, [tex(t, 16) for t in ('rock_boulder_cracked', 'rock_face_03', 'dry_riverbed_rock')], 29)
    blocks = np.abs(waves(rng, n, 190)) + 0.6 * np.abs(waves(rng, n, 410))
    h = h + hill * (0.30 * rough - 0.9 * (blocks - blocks.mean()))
    wind = 2 * np.pi * (0.94 * z + 0.34 * x + 1.6 * waves(rng, n, 24) * 2.2) / 2.4
    sand = (1 - hill) * smooth(0.35, 0.8, dust)
    h += sand * (0.030 * (0.5 + 0.5 * np.sin(wind)) ** 2 * (0.4 + 0.6 * smooth(-0.2, 0.5, waves(rng, n, 31))) + 0.05 * waves(rng, n, 150) + 0.018 * waves(rng, n, 420))
    base = [zoom((np.roll(mesh, -8, a) - np.roll(mesh, 8, a)) / 8.0, n // 1024, order=1, mode='grid-wrap', grid_mode=False) for a in (1, 0)]
    del x, z, wind, sand, dust, blocks
    e = light(h.astype('f4'), cell, base, sky=SKY) * (1 + hill * 0.10 * np.clip(rough, -2, 2))
    for q, size, loss in ((2, 2048, 58), (1, 1280, 60), (0, 1024, 62)):
        save(f'venus/relevo-{q}', e, size, loss)


if __name__ == '__main__':
    for job in sys.argv[2:]:
        {'po': sand, 'basalto': crust, 'lajes': slabs, 'relevo': ground, 'pedras': lambda: stones_atlas('venus', air=True)}[job]()
