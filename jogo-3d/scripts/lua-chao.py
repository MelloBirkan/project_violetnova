"""
Assa as texturas do chão da Lua. As ferramentas, e o que é preciso instalar, estão em terreno.py.

  python scripts/lua-chao.py <pasta com os originais> miudos relevo pedras montanhas

Originais:
  <pasta>/tex: moon_01 a 04, moon_macro_01 e moon_dusted_05
  <pasta>/rock: moon_rock_01 a 07
  <pasta>/../nasa/dtm.npy: alturas de NAC_DTM_APOLLO17, um ponto a cada 5 m (NASA/GSFC/ASU, domínio público)
`relevo` chama o bun para tirar as alturas de src/worlds/lua/heightfield.ts: se ele mudar, é preciso assar de novo.
"""
import json, math, subprocess, sys
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates, zoom
from terreno import PUBLIC, ROOT, SRC, SUN, crater, even, light, patch, quilt, save, scan, seams, sizes, slopes, smooth, stamps, stone, stones_atlas, warps, waves


def moonlight(h, cell, tone, *bounces):
    """
    A luz de terreno.py vezes a claridade do chão, com um resto na sombra: para cada (`back`, `reach`), a parede ao sol a até
    `reach` metros devolve `back` dela. Sem isso cada buraco do tamanho de um passo vira um borrão de tinta.
    """
    e = light(h, cell) * tone
    return e + sum(back * gaussian_filter(np.minimum(e, 1.5), reach / cell, mode='wrap') for back, reach in bounces)


def grains():
    """Poeira, torrões e pedrinhas: 8 m de chão."""
    n, side = 4096, 8.0
    cell = side / n
    rng = np.random.default_rng(11)
    scans = stamps(rng)
    big = [np.roll(scan(t, n // 2), rng.integers(0, n // 2, 2), (0, 1)) for t in ('moon_01', 'moon_02', 'moon_03', 'moon_04')]
    h = 0.009 * quilt(rng, n, [np.tile(t, (2, 2)) for t in big])
    # O grão dos torrões vem dos escaneamentos de perto, ampliados: a Lua tem a mesma cara em várias escalas.
    lumps = [scan('moon_macro_01', n // 4, 60), scan('moon_dusted_05', n // 4, 60), scan('moon_macro_01', n // 4, 60).T[::-1]]
    lumps = quilt(rng, n, [np.tile(np.roll(t, rng.integers(0, n // 4, 2), (0, 1)), (4, 4)) for t in lumps], 11)
    # Poeira lisa na maior parte; em manchas, torrões revirados.
    h += 0.0017 * np.clip(lumps, -2, 3) * (0.35 + 0.65 * smooth(0.05, 0.6, waves(rng, n, 7)))
    warp = warps(rng, n, 12, 28, 60, 120)
    for r in sizes(rng, 260, 0.05, 0.3, 2.1):
        age = rng.uniform()
        crater(h, *rng.uniform(0, n, 2), r / cell, 0.7 * age ** 5, 0.25 + 0.5 * age, cell, warp)
    tone = np.ones((n, n), 'f4')
    for r in np.sort(sizes(rng, 5200, 0.007, 0.06, 2.2)):
        stone(h, tone, rng, *rng.uniform(0, n, 2), r / cell, cell, scans)
    e = moonlight(h, cell, tone, (0.1, 0.03))
    # Variação de claridade da própria poeira.
    e = even(e * (1 + 0.04 * waves(rng, n, 40)), 0.05)
    e /= e.mean()
    save('lua/graos-2', e, 1536, 42)
    save('lua/graos-1', e, 1024, 60)
    return e


def craters(n, side, largest):
    """Centenas de crateras pequenas e blocos espalhados. Devolve a luz e onde estão as maiores, em metros."""
    cell, area = side / n, (side / 64) ** 2
    rng = np.random.default_rng(1972)
    scans = stamps(rng)
    big = [np.roll(scan(t, n // 2), rng.integers(0, n // 2, 2), (0, 1)) for t in ('moon_02', 'moon_01')]
    rough, h = 0.034 * quilt(rng, n, [np.tile(t, (2, 2)) for t in big]), np.zeros((n, n), 'f4')
    warp = warps(rng, n, *(int(side / m) for m in (2.7, 1.3, 0.65, 0.33)))
    fresh, spots = [], []
    for r in np.sort(sizes(rng, int(1500 * area), 0.2, largest, 1.8))[::-1]:
        x, z, age = rng.uniform(0, n), rng.uniform(0, n), rng.uniform()
        new = smooth(0.55, 0.95, age)
        # Mais funda do que isso, metade dela fica na sombra e se lê como um disco preto, e não como um buraco.
        crater(h, x, z, r / cell, new, 0.2 + 0.5 * age ** 1.5 + 0.08 * new, cell, warp)
        # O choque refaz o chão: com as ondas antigas por baixo, a sombra da tigela sairia em farrapos.
        at, dx, dz = patch(h, x, z, r * 1.5 / cell)
        d = np.hypot(dx, dz) * cell / r
        rough[at] *= 1 - (0.5 + 0.1 * new) * (1 - smooth(0.9, 1.45, d))
        # A parede desmorona em línguas: lisa, a beira da sombra seria uma elipse perfeita.
        slump = min(warp, key=lambda w: abs(math.log(w[0] * cell / (0.6 * r))))[1][0]
        h[at] += 0.055 * r * new * slump[at] * smooth(0.15, 0.6, d) * (1 - smooth(0.9, 1.4, d))
        if new > 0.4 and r > 0.3:
            fresh.append((x, z, r))
        spots.append((x * cell, z * cell, r))
    h += rough
    tone = 1 + 0.07 * waves(rng, n, 5) + 0.05 * waves(rng, n, 17)
    for x, z, r in fresh:
        at, dx, dz = patch(h, x, z, r * 3 / cell)
        d = np.hypot(dx, dz) * cell / r
        tone[at] += 0.16 * (1 - smooth(0.9, 3, d)) * (0.5 + 0.8 * smooth(0.3, 0.85, d))
    for x, z, r in fresh:
        for s in sizes(rng, int(3 + 9 * r), 0.06, 0.12 + 0.08 * r, 1.9):
            a, d = rng.uniform(0, 6.3), r * (0.9 + 2.0 * rng.uniform() ** 1.3) / cell
            stone(h, tone, rng, x + math.cos(a) * d, z + math.sin(a) * d, s / cell, cell, scans)
    for s in sizes(rng, int(1000 * area), 0.06, 0.24, 1.9):
        stone(h, tone, rng, *rng.uniform(0, n, 2), s / cell, cell, scans)
    e = moonlight(h, cell, tone, (0.06, 0.1), (0.12, 0.6))
    return e / e.mean(), spots


def small():
    """As texturas de perto: grãos, crateras e a costura que troca o começo do ladrilho sem cortar nenhuma cratera."""
    grain = grains()
    e, spots = craters(4096, 64.0, 2.1)
    save('lua/crateras-2', e, 2048, 60)
    save('lua/crateras-1', e, 1536, 56)
    seams('lua', spots)
    # O aparelho fraco lê uma textura só: crateras e grãos já multiplicados.
    e, _ = craters(2048, 32.0, 1.1)
    fine = np.asarray(Image.fromarray(grain.astype('f4')).resize((512, 512), Image.BOX))
    save('lua/crateras-0', even(e, 0.1) * np.tile(fine, (4, 4)), 1024, 50)


def ground():
    """O chão inteiro, 512 m, com as alturas que o próprio jogo calcula."""
    n, side = 4096, 512.0
    cell = side / n
    tmp = SRC / 'relevo'
    tmp.mkdir(exist_ok=True)
    code = f"""import {{ relief }} from '{ROOT}/src/worlds/lua/heightfield.ts';
      const f = relief({n}, 2.2); await Bun.write('{tmp}/fino.f32', f.h); await Bun.write('{tmp}/crateras.json', JSON.stringify(f.craters));
      await Bun.write('{tmp}/malha.f32', relief(1024).h);"""
    subprocess.run(['bun', '-e', code], check=True)
    h = np.fromfile(tmp / 'fino.f32', 'f4').reshape(n, n)
    rng = np.random.default_rng(17)
    # Entorta as bordas: o que o jogo desenha com conta fica com cara de coisa gasta.
    c = np.arange(n)
    warp = [sum(a * waves(rng, n, k) for k, a in ((22, 1.1), (60, 0.55), (170, 0.22), (420, 0.1))) / cell for _ in range(2)]
    h = map_coordinates(h, [c[:, None] + warp[0], c[None, :] + warp[1]], order=1, mode='grid-wrap').astype('f4')
    h += 0.05 * waves(rng, n, 230) + 0.03 * waves(rng, n, 600)
    # Parede íngreme é mais áspera: nela a beira da sombra se parte, em vez de sair borrada.
    parts = [np.roll(Image.fromarray(scan(t, n // 2)).resize((n // 16, n // 16), Image.BOX), rng.integers(0, n // 16, 2), (0, 1)) for t in ('moon_01', 'moon_02', 'moon_03', 'moon_04')]
    rough = quilt(rng, n, [np.tile(t / t.std(), (16, 16)) for t in parts], 29)
    h += (0.012 + 0.03 * smooth(0.12, 0.42, np.hypot(*slopes(gaussian_filter(h, 5, mode='wrap'), cell)))) * rough
    tone = 1 + 0.1 * waves(rng, n, 5) + 0.07 * waves(rng, n, 13) + 0.05 * waves(rng, n, 37)
    for k in json.loads((tmp / 'crateras.json').read_text()):
        x, z, r, fresh = (k['x'] + side / 2) / cell, (k['z'] + side / 2) / cell, k['r'] / cell, k['fresh']
        if fresh < 0.4 or r * 4 > n / 2 - 2:
            continue
        # Material claro, jogado em raios.
        at, dx, dz = patch(h, x, z, r * 4)
        a, d = np.arctan2(dz, dx), np.hypot(dx, dz) / r
        rays = sum(rng.uniform(0.2, 1) * np.sin(f * a + rng.uniform(0, 6.3)) for f in range(1, 12)) / 4
        tone[at] += 0.2 * fresh * np.where(d < 1, 0.5, (1 - smooth(1, 4, d)) * np.clip(0.55 + 0.5 * rays, 0, 1))
    m = np.fromfile(tmp / 'malha.f32', 'f4').reshape(1024, 1024)
    base = [zoom((np.roll(m, -8, k) - np.roll(m, 8, k)) / 8.0, 4, order=1, mode='grid-wrap', grid_mode=False) for k in (1, 0)]
    e = light(h, cell, base) * tone
    save('lua/relevo-2', e, 4096, 60)
    save('lua/relevo-1', e, 2048, 66)
    save('lua/relevo-0', e, 1024, 66)


# De onde se vê o vale de Taurus-Littrow: coluna e linha no mapa da NASA (de 5 m), rumo em graus a partir do norte,
# altura acima do chão em metros e quanto da altura real das serras usar.
SPOT = {'at': (7300, 7800), 'rumo': 290, 'alto': 250, 'serra': 0.85}
# A faixa do horizonte que vira textura, em graus, e a luz que vale 255 nela.
PAN = {'lados': 62, 'base': -3.2, 'topo': 7.0, 'claro': 1.1}


def mountains(wide=4096):
    """Fotografa o relevo medido pela NASA com o sol do jogo."""
    step = 10.0
    dem = np.load(SRC.parent / 'nasa/dtm.npy', mmap_mode='r')[::2, ::2].astype('f4')
    hole = np.isnan(dem)
    # Onde a sonda não mediu, o relevo mais próximo continua, cada vez mais liso.
    dem = dem[tuple(distance_transform_edt(hole, return_distances=False, return_indices=True))]
    dem = np.where(hole, gaussian_filter(dem, 60), dem)
    cx, cy = (v / 2 for v in SPOT['at'])
    W, D = 9000, 4600  # colunas (para a direita) e linhas (para a frente), de 10 m
    X, Y = (np.arange(W) - W / 2), np.arange(D)
    t = math.radians(SPOT['rumo'])
    col = cx + X[None, :] * math.cos(t) + Y[:, None] * math.sin(t)
    row = cy + X[None, :] * math.sin(t) - Y[:, None] * math.cos(t)
    world = map_coordinates(dem, [row, col], order=1, mode='nearest').astype('f4')
    here = float(np.median(dem[int(cy) - 50:int(cy) + 50, int(cx) - 50:int(cx) + 50]))
    world = (world - here) * SPOT['serra']
    X, Y = X * step, Y * step
    rng = np.random.default_rng(7)
    noise = lambda s: (lambda a: a / a.std())(gaussian_filter(rng.standard_normal((D, W)).astype('f4'), s))
    # A medida da sonda chia nos flancos: alisa 25 m, menos do que se distingue daqui.
    gy, gx = np.gradient(gaussian_filter(world, 2.5), step)
    # Encosta íngreme solta a poeira velha e fica clara; o vale é mar de lava, mais escuro.
    bright = 0.85 + 0.35 * smooth(0.08, 0.45, np.hypot(gx, gy)) + 0.03 * noise(25) + 0.025 * noise(5)
    s = np.array([SUN[0], -SUN[2], SUN[1]])
    k = 1 / np.sqrt(1 + gx * gx + gy * gy)
    nl = (-gx * s[0] - gy * s[1] + s[2]) * k
    far = np.hypot(X[None, :], Y[:, None]) + 1
    vx, vy = -X[None, :] / far, -Y[:, None] / far
    nv = (-gx * vx - gy * vy + 0.02) * k
    # Sombra própria: varre de oeste para leste, na direção da luz.
    drop, side = s[2] / abs(s[0]) * step, -s[1] / abs(s[0])
    y = np.arange(D) - side
    lit, ray = np.empty_like(world), np.full(D, -1e9)
    for c in range(W):
        ray = np.interp(y, np.arange(D), ray) - drop
        lit[:, c] = np.clip((world[:, c] - ray) / 12 + 0.5, 0, 1)
        ray = np.maximum(ray, world[:, c])
    x = np.sqrt(np.maximum(0, 2 - 2 * (vx * s[0] + vy * s[1])))
    L = np.clip(1 - x * (1.13 - x * (0.86 - 0.33 * x)), 0, 1)
    nl, nv = np.clip(nl, 0, 1), np.maximum(nv, 0.05)
    e = lit * ((1 - L) * nl + L * np.minimum(2 * nl / (nl + nv), 1.5)) * bright
    e *= 0.30 + 0.70 * np.exp(-1.1 * x) + 0.10 * np.exp(-9 * x)
    e += 0.012

    ss = 2
    high = int(round(wide * (PAN['topo'] - PAN['base']) / (2 * PAN['lados'])))
    az = np.radians((np.arange(wide * ss) + 0.5) / (wide * ss) * 2 * PAN['lados'] - PAN['lados'])
    rows = np.radians(PAN['base'] + (np.arange(high * ss) + 0.5) / (high * ss) * (PAN['topo'] - PAN['base']))
    r = np.arange(1200, 46000, 8.0)
    drop = r * r / 2 / 1737400 + SPOT['alto']
    img = np.zeros((high * ss, wide * ss), 'f4')
    sky = np.zeros(wide * ss)
    for c, a in enumerate(az):
        px, py = r * math.sin(a) / step + W / 2, r * math.cos(a) / step
        ok = (px >= 0) & (px < W - 1) & (py < D - 1)
        h = np.where(ok, map_coordinates(world, [py, px], order=1, mode='nearest'), 0)
        el = np.maximum.accumulate(np.arctan2(h - drop, r))
        sky[c] = el[-1]
        hit = np.minimum(np.searchsorted(el, rows), len(r) - 1)
        prev = np.maximum(hit - 1, 0)
        t = np.clip((rows - el[prev]) / np.maximum(el[hit] - el[prev], 1e-9), 0, 1)
        q = prev + t
        q[rows > el[-1]] = np.argmax(el >= el[-1])
        img[:, c] = map_coordinates(e, [np.interp(q, np.arange(len(r)), py), np.interp(q, np.arange(len(r)), px)], order=1, mode='nearest')
    img = img.reshape(high, ss, wide, ss).mean((1, 3))[::-1]
    sky = np.degrees(sky.reshape(wide, ss).max(1))
    return img, sky


def panorama():
    img, sky = mountains()
    high, wide = img.shape
    print('alturas', [round(float(sky[int((a / PAN['lados'] + 1) / 2 * wide)]), 2) for a in range(-50, 51, 5)], 'maior', round(float(img.max()), 2))
    at = np.linspace(0, wide - 1, 513)
    line = [round(float(sky[int(i)]), 3) for i in at]
    for q, w in ((2, 4096), (1, 2048), (0, 1024)):
        out = Image.fromarray(np.clip(img / PAN['claro'] * 255 + 0.5, 0, 255).astype('u1')).resize((w, high * w // wide), Image.BOX)
        out.save(PUBLIC / f'lua/montanhas-{q}.webp', quality=78, method=6)
        print(out.size, (PUBLIC / f'lua/montanhas-{q}.webp').stat().st_size // 1024, 'KB')
    (PUBLIC / 'lua/montanhas.json').write_text(json.dumps({**PAN, 'linha': line}, separators=(',', ':')))


if __name__ == '__main__':
    for job in sys.argv[2:]:
        {'miudos': small, 'relevo': ground, 'pedras': lambda: stones_atlas('lua'), 'montanhas': panorama}[job]()
