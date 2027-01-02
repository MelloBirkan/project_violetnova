"""
Assa as texturas do chão de Mercúrio. As ferramentas, e o que é preciso instalar, estão em terreno.py; este usa também o numba.

  python scripts/mercurio-chao.py <pasta com os originais> miudos relevo pedras seixos horizonte

Originais, todos da Poly Haven (CC0):
  <pasta>/tex: moon_01 a 04, moon_macro_01 e moon_dusted_05
  <pasta>/rock: boulder_01, namaqualand_boulder_03 a 06, moon_rock_02 e moon_rock_06
`relevo` chama o bun para tirar as alturas de src/worlds/mercurio/heightfield.ts: se ele mudar, é preciso assar de novo.
"""
import json, math, subprocess, sys
import numba as nb
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from scipy.spatial import ConvexHull
from formacoes import fbm, free, hit, scene, shards, unit
from terreno import PUBLIC, ROOT, SRC, SUN, crater, even, light, patch, quilt, save, scan, seams, sizes, slopes, smooth, stamps, stone, stones_atlas, warps, waves


def soft(e, metres, cell):
    """Buraco pequeno não fica preto: a parede iluminada clareia a que está na sombra."""
    return 0.84 * e + 0.2 * gaussian_filter(np.minimum(e, 1.3), metres / cell, mode='wrap')


def facing(h, cell, metres):
    """Volume: o pó da Lua achata as ladeiras; aqui a que encara o sol brilha mais, e a que lhe dá as costas escurece antes da sombra."""
    gx, gz = slopes(gaussian_filter(h, metres / cell, mode='wrap'), cell)
    x, y, z = SUN.tolist()
    return 1 + 0.55 * (np.clip((y - gx * x - gz * z) / (y * np.sqrt(1 + gx * gx + gz * gz)), 0, 2.3) - 1)


def grains():
    """Poeira moída pelo calor e pelo frio, com muito cascalho: 8 m de chão."""
    n, side = 4096, 8.0
    cell = side / n
    rng = np.random.default_rng(23)
    scans = stamps(rng)
    big = [np.roll(scan(t, n // 2), rng.integers(0, n // 2, 2), (0, 1)) for t in ('moon_03', 'moon_01', 'moon_04')]
    h = 0.008 * quilt(rng, n, [np.tile(t, (2, 2)) for t in big])
    lumps = [scan('moon_macro_01', n // 4, 60), scan('moon_dusted_05', n // 4, 60)]
    lumps = quilt(rng, n, [np.tile(np.roll(t, rng.integers(0, n // 4, 2), (0, 1)), (4, 4)) for t in lumps], 9)
    h += 0.0021 * np.clip(lumps, -2, 3) * (0.3 + 0.7 * smooth(-0.1, 0.5, waves(rng, n, 6)))
    warp = warps(rng, n, 12, 28, 60, 120)
    for r in sizes(rng, 240, 0.05, 0.36, 2.0):
        age = rng.uniform()
        crater(h, *rng.uniform(0, n, 2), r / cell, 0.8 * age ** 4, 0.3 + 0.5 * age, cell, warp)
    tone = np.ones((n, n), 'f4')
    for r in np.sort(sizes(rng, 5200, 0.007, 0.07, 2.05)):
        stone(h, tone, rng, *rng.uniform(0, n, 2), r / cell, cell, scans)
    e = soft(light(h, cell), 0.12, cell) * tone
    e = even(e * (1 + 0.05 * waves(rng, n, 40)), 0.05)
    e /= e.mean()
    save('mercurio/graos-2', e, 1536, 42)
    save('mercurio/graos-1', e, 1024, 50)
    return e


def craters(n, side, largest):
    """Crateras pequenas, muitas em fila: são as secundárias, abertas pelo que voou das grandes. Devolve a luz e onde estão as maiores."""
    cell, area = side / n, (side / 64) ** 2
    rng = np.random.default_rng(1974)
    scans = stamps(rng)
    big = [np.roll(scan(t, n // 2), rng.integers(0, n // 2, 2), (0, 1)) for t in ('moon_04', 'moon_02')]
    # O chão entre as crateras é pó assentado: o áspero do escaneamento entra fraco, para não virar casca de laranja.
    rough, h = 0.017 * quilt(rng, n, [np.tile(t, (2, 2)) for t in big]), np.zeros((n, n), 'f4')
    warp = warps(rng, n, *(int(side / m) for m in (2.7, 1.3, 0.65, 0.33)))
    fresh, spots = [], []
    wanted = [(rng.uniform(0, n), rng.uniform(0, n), r, rng.uniform()) for r in sizes(rng, int(1100 * area), 0.2, largest, 1.6)]
    for _ in range(int(26 * area)):
        x, z, a, r = rng.uniform(0, n), rng.uniform(0, n), rng.uniform(0, 6.3), rng.uniform(0.3, 0.8)
        for k in range(rng.integers(3, 7)):
            wanted.append((x % n, z % n, r * rng.uniform(0.7, 1.1), 0.72))
            x, z = x + math.cos(a) * 1.7 * r / cell, z + math.sin(a) * 1.7 * r / cell
    for x, z, r, age in sorted(wanted, key=lambda c: -c[2]):
        new = smooth(0.45, 0.95, age)
        # Mais funda do que isso, ela fica quase toda na sombra e se lê como um disco preto, e não como um buraco.
        crater(h, x, z, r / cell, new, (0.25 + 0.43 * age ** 1.5) * (1 - 0.12 * smooth(0.8, 2.3, r)), cell, warp)
        # O choque refaz o chão, e a parede desmorona em línguas: lisa, a beira da sombra seria uma elipse perfeita.
        at, dx, dz = patch(h, x, z, r * 1.5 / cell)
        d = np.hypot(dx, dz) * cell / r
        rough[at] *= 1 - (0.5 + 0.1 * new) * (1 - smooth(0.9, 1.45, d))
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
        tone[at] += 0.3 * (1 - smooth(0.9, 3, d)) * (0.5 + 0.5 * smooth(0.3, 0.85, d))
    for x, z, r in fresh:
        for s in sizes(rng, int(1 + 13 * r), 0.045, 0.12 + 0.09 * r, 1.9):
            a, d = rng.uniform(0, 6.3), r * (0.5 + 2.2 * rng.uniform() ** 1.3) / cell
            stone(h, tone, rng, x + math.cos(a) * d, z + math.sin(a) * d, s / cell, cell, scans)
    for s in sizes(rng, int(1500 * area), 0.045, 0.26, 2.0):
        stone(h, tone, rng, *rng.uniform(0, n, 2), s / cell, cell, scans)
    e = light(h, cell) * facing(h, cell, 0.06) * tone
    # A parede acesa clareia a outra, de perto e de longe.
    e = 0.84 * e + sum(back * gaussian_filter(np.minimum(e, 1.4), reach / cell, mode='wrap') for back, reach in ((0.07, 0.12), (0.16, 0.45), (0.05, 1.3)))
    return e / e.mean(), spots


def small():
    """As texturas de perto: grãos, crateras e a costura que troca o começo do ladrilho sem cortar nenhuma cratera."""
    grain = grains()
    e, spots = craters(4096, 64.0, 2.3)
    save('mercurio/crateras-2', e, 2048, 60)
    save('mercurio/crateras-1', e, 1536, 50)
    seams('mercurio', spots)
    # O aparelho fraco lê uma textura só: crateras e grãos já multiplicados.
    e, _ = craters(2048, 32.0, 1.1)
    fine = np.asarray(Image.fromarray(grain.astype('f4')).resize((512, 512), Image.BOX))
    save('mercurio/crateras-0', even(e, 0.1) * np.tile(fine, (4, 4)), 768, 46)


@nb.njit(parallel=True)
def moved(v, u, w):
    """`v` lido em outro lugar: cada ponto anda (u, w) células, dando a volta na borda."""
    n, o = v.shape[0], np.empty_like(v)
    for j in nb.prange(n):
        for i in range(n):
            x, z = i + u[j, i], j + w[j, i]
            a, b = int(np.floor(x)), int(np.floor(z))
            s, t = x - a, z - b
            a, b, c, d = a % n, b % n, (a + 1) % n, (b + 1) % n
            o[j, i] = (v[b, a] * (1 - s) + v[b, c] * s) * (1 - t) + (v[d, a] * (1 - s) + v[d, c] * s) * t
    return o


@nb.njit(parallel=True)
def spill(bright, u, w, x, z, r, fresh, reach, beams):
    """O que uma cratera nova jogou: o manto claro em volta e riscos compridos, falhados. `beams`: rumo, largura, alcance, força e falhas."""
    n = bright.shape[0]
    R = int(r * reach)
    for dj in nb.prange(-R, R + 1):
        j = int(z + dj) % n
        for di in range(-R, R + 1):
            i = int(x + di) % n
            dx, dz = di + u[j, i], dj + w[j, i]
            d = np.hypot(dx, dz) / r
            if d > reach:
                continue
            a = np.arctan2(dz, dx)
            t = min(1.0, max(0.0, (d * (1 + 0.16 * np.sin(5 * a + r) + 0.12 * np.sin(13 * a + 2 * r)) - 1) / 1.6))
            o = 0.9 * (1 - t * t * (3 - 2 * t))
            for k in range(len(beams)):
                turn, wide, far, force, gap = beams[k]
                off = (a - turn + np.pi) % (2 * np.pi) - np.pi
                wide *= 1 + 1.2 / max(d, 0.5)
                if d > far or abs(off) > 3 * wide:
                    continue
                t = min(1.0, max(0.0, (d / far - 0.45) / 0.55))
                o = max(o, force * np.exp(-((off / wide) ** 2)) * (0.55 + 0.45 * np.sin(d * gap + turn * 7)) * (1 - t * t * (3 - 2 * t)))
            bright[j, i] = max(bright[j, i], fresh * (0.75 if d < 1 else o))


def ground():
    """O chão inteiro, 512 m, com as alturas que o próprio jogo calcula: a luz em `relevo` e a cor em `cor`."""
    n, side = 4096, 512.0
    cell = side / n
    tmp = SRC / 'relevo'
    tmp.mkdir(exist_ok=True)
    code = f"""import {{ relief }} from '{ROOT}/src/worlds/mercurio/heightfield.ts';
      const f = relief({n}, 2.2); await Bun.write('{tmp}/fino.f32', f.h); await Bun.write('{tmp}/cavidades.f32', f.hollow); await Bun.write('{tmp}/crateras.json', JSON.stringify(f.craters));
      await Bun.write('{tmp}/malha.f32', relief(1024).h);"""
    subprocess.run(['bun', '-e', code], check=True)
    h, hollow = (np.fromfile(tmp / f'{k}.f32', 'f4').reshape(n, n) for k in ('fino', 'cavidades'))
    rng = np.random.default_rng(29)
    # Entorta as bordas: o que o jogo desenha com conta fica com cara de coisa gasta.
    u, w = (sum((a / cell) * waves(rng, n, k) for k, a in ((18, 2.0), (41, 1.1), (97, 0.6), (230, 0.26), (520, 0.12))) for _ in range(2))
    h, hollow = moved(h, u, w), moved(hollow, u, w)
    bed = smooth(0, 1, hollow)
    h += (0.05 * waves(rng, n, 230) + 0.03 * waves(rng, n, 600)) * (1 - 0.6 * bed)
    # Parede íngreme é mais áspera: nela a beira da sombra se parte em blocos, em vez de sair borrada.
    parts = [np.roll(Image.fromarray(scan(t, n // 2)).resize((n // 16, n // 16), Image.BOX), rng.integers(0, n // 16, 2), (0, 1)) for t in ('moon_01', 'moon_02', 'moon_03')]
    rough = quilt(rng, n, [np.tile(t / t.std(), (16, 16)) for t in parts], 29).astype('f4')
    steep = smooth(0.14, 0.5, np.hypot(*slopes(gaussian_filter(h, 5, mode='wrap'), cell)))
    h += (0.014 * (1 - 0.7 * bed) + 0.1 * steep) * rough
    bright = np.zeros((n, n), 'f4')
    for k in json.loads((tmp / 'crateras.json').read_text()):
        if k['fresh'] < 0.7:
            continue
        # As postas à mão são as mais novas: só elas têm os raios compridos.
        young = k['fresh'] == 1
        beams = [[rng.uniform(0, 6.3), rng.uniform(0.02, 0.07), rng.uniform(5, 13), rng.uniform(0.7, 1.2), rng.uniform(1.2, 2.6)] for _ in range(rng.integers(13, 20))] if young else []
        spill(bright, u, w, (k['x'] + side / 2) / cell, (k['z'] + side / 2) / cell, k['r'] / cell, k['fresh'], 13.0 if young else 2.7, np.array(beams).reshape(-1, 5))
    del u, w
    # O material claro cai em borrifos: a beirada dos raios se desfaz em grãos.
    spray = 0.5 * waves(rng, n, 160) + 0.35 * waves(rng, n, 410) + 0.12 * rough
    bright = smooth(0.12, 0.62, bright + 0.3 * spray * smooth(0.02, 0.25, bright))
    # Parede nova, que ainda escorrega, também é clara; em volta das cavidades fica um halo fraco.
    bright = np.maximum(bright, 0.5 * steep)
    halo = smooth(-2.2, 0.2, hollow + 0.6 * spray)
    # As cavidades não têm contorno de desenho: a beirada é roída. No fundo, crostas mais claras em cachos.
    crust = 0.55 * waves(rng, n, 190) + 0.5 * waves(rng, n, 430) + 0.16 * rough
    hollow = hollow - 0.25 + 0.6 * crust
    # Cor num canal só: de 0 a 0,5 vai do pardo ao cinza-claro; daí para cima são metros para dentro da cavidade, com a beirada em 0,75.
    dry = np.clip(0.42 + 0.26 * waves(rng, n, 7) + 0.2 * waves(rng, n, 23) + 0.1 * waves(rng, n, 90), 0, 1)
    dry = 0.5 * np.maximum(dry * (1 - bright), 0) + 0.5 * np.maximum(bright, 0.7 * halo)
    c = np.where(hollow > -1, np.maximum(dry, 0.75 + hollow / 4), dry)
    for q, size in ((2, 1024), (1, 768), (0, 512)):
        small = np.asarray(Image.fromarray(c.astype('f4')).resize((size, size), Image.BOX))
        out = PUBLIC / f'mercurio/cor-{q}.webp'
        Image.fromarray((np.clip(small, 0, 1) * 255 + 0.5).astype('u1')).save(out, quality=70, method=6)
        print(out.name, size, out.stat().st_size // 1024, 'KB', flush=True)
    del dry, c
    tone = 1 + 0.12 * waves(rng, n, 5) + 0.09 * waves(rng, n, 13) + 0.06 * waves(rng, n, 37)
    tone *= (1 + 0.8 * bright) * (1 + 0.2 * halo) * (1 + 0.25 * bed * np.clip(crust, -1, 1))
    del bright, halo, spray, crust, rough, steep, hollow
    m = np.fromfile(tmp / 'malha.f32', 'f4').reshape(1024, 1024)
    base = [zoom((np.roll(m, -8, k) - np.roll(m, 8, k)) / 8, 4, order=1, mode='grid-wrap', grid_mode=False).astype('f4') for k in (1, 0)]
    e = light(h, cell, base) * facing(h, cell, 0.4)
    # Dentro de uma cratera, a parede acesa clareia a que está na sombra. O fundo claro da cavidade clareia ainda mais.
    e = (e + (0.13 + 0.25 * bed) * np.maximum(gaussian_filter(np.minimum(e, 1.3), 2.5 / cell, mode='wrap') - e, 0)) * tone
    print('luz', round(float(e.mean()), 3), 'clara', round(float((e > 2.2).mean()), 3), flush=True)
    save('mercurio/relevo-2', e, 4096, 58)
    save('mercurio/relevo-1', e, 2048, 54)
    save('mercurio/relevo-0', e, 1024, 52)


# A faixa do horizonte que vira textura, em graus, e a luz que vale 255 nela.
PAN = {'lados': 62, 'base': -3.2, 'topo': 7.4, 'claro': 1.25}
# A cratera gigante em que a nave voa: centro e raio, com quem olha na origem. Ele fica à frente e à direita: à esquerda a parede
# foge de lado, na sombra; à direita ela encara o sol.
CRATER = (5000.0, 3000.0, 9000.0)


def across(cells, seed, a):
    """Ruído suave ao longo da borda, de -1 a 1, com `cells` ondas por radiano."""
    g = np.random.default_rng(seed).uniform(-1, 1, 4096)
    return map_coordinates(g, [(a + 4) * cells], order=3, mode='wrap')


def bites(count, seed, a):
    """Mordidas ao longo da borda, redondas, de larguras e funduras sorteadas, com uma quina viva entre uma e outra."""
    s = np.random.default_rng(seed).uniform(0, 1, 997)
    i = np.floor(a * count).astype(int)
    best = np.full(np.shape(a), -9.0)
    for o in (-1, 0, 1):
        j = (i + o) % 997
        best = np.maximum(best, s[j] - ((a * count - i - o - 0.25 - 0.5 * s[(j * 7) % 997]) * 1.3) ** 2)
    return best


def rocky(p, size, seed):
    """Rocha que se parte: cada bloco de uns `size` metros avança ou recua, com a face um pouco virada e uma fenda em volta."""
    edge, luck, tilt = shards(p * (2 / size), 2.0, seed).T
    return size * (0.34 * luck + 0.3 * tilt - 0.05 * np.exp(-edge * 7))


def wall():
    """
    A parede, em linhas que descem do planalto ao chão, uma por coluna da imagem. Não é um mapa de alturas: num penhasco ele só
    guarda riscos de alto a baixo. Aqui cada ponto sai para o lado que a rocha olha, com blocos, camadas e saliências.
    """
    cx, cy, R = CRATER
    # Uma coluna por ponto da imagem: perto, à esquerda, elas ficam mais juntas.
    az = np.radians(np.arange(-66, 66, 0.032))
    dx, dy = np.sin(az), np.cos(az)
    b = -(dx * cx + dy * cy)
    far = -b + np.sqrt(b * b - (cx * cx + cy * cy - R * R))
    a = np.unwrap(np.arctan2(far * dx - cx, far * dy - cy))
    # Vista do meio, a crista sobe até um pouco à direita e desce para os lados, como no alvo.
    high = np.interp(a, [-1.67, -1.39, -1.04, -0.59, -0.2, 0.2, 0.63, 1.12], [210, 380, 690, 1120, 1400, 1430, 1160, 760]) * (1 + 0.1 * across(2.2, 7, a) + 0.04 * across(9, 8, a))
    # Trechos da borda que desabaram: a crista cai de repente e volta a subir aos poucos.
    high = high * (1 - 0.13 * smooth(0.25, 0.5, across(11, 9, a)) - 0.05 * smooth(0.1, 0.25, across(37, 10, a)))
    w = high / 1180
    # Onde a borda cedeu: poucas alcovas grandes, outras menores dentro delas. Embaixo o entulho só acompanha parte do desenho.
    s = a + 0.02 * across(9, 41, a) + 0.006 * across(40, 42, a)
    bite = w * (620 * bites(3.1, 3, s) + 430 * bites(8.3, 2, s) + 170 * bites(21, 5, s))
    # Altura do penhasco: aqui a rocha aparece até quase o pé, ali o entulho subiu até perto da borda.
    bare = np.clip(0.4 + 0.13 * across(7, 11, a) + 0.1 * across(26, 12, a), 0.18, 0.66)
    # De 0 a 1 o planalto, de 1 a 2 o penhasco, de 2 a 3 o entulho, de 3 a 4 o chão.
    t = np.concatenate([1 - np.geomspace(1, 0.003, 90), np.linspace(1, 2, 190, endpoint=False), np.linspace(2, 3, 250, endpoint=False), 3 + np.geomspace(0.01, 1, 46)])[:, None]
    cliff, talus, floor = (np.clip(t - k, 0, 1) for k in (1, 2, 3))
    top = high * bare
    # A rampa do entulho é a de toda pedra solta, uns 34 graus, e se deita no pé.
    slope = 1 - (1 - talus) ** 1.35
    z = high - top * cliff - (high - top) * slope
    out = 3200 * (1 - np.clip(t, 0, 1)) - 0.52 * top * cliff - 1.42 * (high - top) * talus - 2600 * floor
    hold = 1 - 0.55 * smooth(0, 0.8, talus) - 0.45 * floor
    # O que escorregou inteiro parou no meio do caminho: um patamar largo, que só existe em alguns trechos.
    shelf = smooth(0.05, 0.5, across(5, 15, a) + 0.3 * across(19, 16, a))
    for at, wide, seed in ((0.34, 210, 17), (0.68, 260, 18)):
        edge = at + 0.07 * across(13, seed, a) + 0.03 * across(50, seed + 9, a)
        out = out - w * wide * shelf * smooth(-0.035, 0.035, talus - edge) * (1 - floor)
    rim = R + bite * hold + out
    p = np.stack([cx + np.sin(a) * rim, cy + np.cos(a) * rim, z + 0 * rim], -1)
    shape = p.shape[:2]
    face = unit(np.cross(np.gradient(p, axis=0), np.gradient(p, axis=1)))
    face *= np.sign(face[..., 2:] + 1e-6)
    q = p.reshape(-1, 3)
    f = lambda size, seed, octaves=3: fbm(q, size, seed, octaves).reshape(shape)
    # A rocha desce em línguas pelo entulho, e o entulho sobe pelas frestas dela.
    line = t - 2 + 0.16 * f(300, 51) + 0.09 * f(90, 52)
    rock = smooth(0.06, -0.05, line) * smooth(0.985, 1.01, t)
    lean = q * [1, 1, 0.72]
    big, mid, tiny = (rocky(lean, size, seed).reshape(shape) for size, seed in ((250, 61), (96, 62), (38, 63)))
    # Camadas de lava, uma sobre a outra: a dura fica saliente, a mole recua. Ondulam devagar ao longo da parede.
    level = (q[:, 2] + 60 * fbm(q * [1, 1, 0], 2600, 64, 2)).reshape(shape)
    layer = map_coordinates(np.random.default_rng(65).uniform(-1, 1, 64), [level / 46 % 63], order=1, mode='wrap') + 0.5 * map_coordinates(np.random.default_rng(66).uniform(-1, 1, 200), [level / 17 % 199], order=1, mode='wrap')
    sharp = np.minimum(1, w * 1.1)
    d = rock * sharp * (big + 0.9 * mid + 0.8 * tiny + 15 * layer * (0.6 + 0.5 * f(500, 67)) + 9 * f(24, 68, 2))
    # O entulho escorre em cones e riscos finos, quase lisos; embaixo sobram os blocos que rolaram até lá.
    loose = (1 - rock) * smooth(1.99, 2.02, t) * (1 - smooth(0.9, 1, talus) * 0.6)
    arc = a * R
    run = np.stack([np.broadcast_to(arc, shape), 0.055 * 1800 * np.broadcast_to(talus, shape), 0 * p[..., 0]], -1).reshape(-1, 3) + 14 * fbm(q, 200, 70, 2)[:, None]
    g = lambda size, seed: fbm(run, size, seed, 2).reshape(shape)
    d += loose * w * (26 * f(420, 71, 2) + 9 * g(120, 72) + 4.5 * g(38, 73) + 2.6 * f(26, 74, 2))
    edge, luck, _ = shards(q * (2 / 52), 2.0, 75).T
    fallen = (np.clip(edge - 0.3, 0, 0.5) * (luck > 0.38 - 0.22 * np.broadcast_to(smooth(0.35, 1, talus), shape).ravel())).reshape(shape)
    d += 34 * fallen * smooth(0.15, 0.6, talus) * (1 - 0.7 * smooth(0.2, 1, floor))
    p = p + face * d[..., None]
    # O planalto e o chão: ondas, colinas do que escorregou no pé, e a beirada da borda quebrada em dentes.
    lip = smooth(0.93, 1, t) * smooth(1.1, 1.0, t)
    p[..., 2] += (1 - smooth(1, 1.04, t)) * (26 * f(1500, 81, 2) + 11 * f(330, 82, 3)) + lip * sharp * (0.55 * np.abs(big) + 0.5 * mid + 0.5 * tiny)
    # À esquerda a parede foge de lado e o que se vê por cima dela é o planalto: sem morros nele, o horizonte ali seria uma régua.
    p[..., 2] += (1 - smooth(0.45, 0.93, t)) * 150 * np.maximum(f(1100, 84, 4) + 0.05, 0)
    p[..., 2] += smooth(2.85, 3.02, t) * (1 - smooth(0.25, 0.8, floor)) * w * 90 * np.maximum(f(520, 83, 3), 0)
    streak = 0.16 * g(150, 91) + 0.1 * g(46, 92) + 0.07 * g(17, 93)
    tone = np.where(t < 1, 0.6 + 0.12 * f(700, 94), 0.64 + 0.13 * layer + 0.24 * f(160, 95) + 0.12 * f(40, 96))
    tone = tone * (1 - loose) + loose * (0.88 + 1.3 * streak + 0.16 * f(380, 97) - 0.3 * (fallen > 0.02))
    tone = tone * (1 - smooth(0, 0.3, floor)) + 0.6 * smooth(0, 0.3, floor)
    return p, tone


def hill():
    """À direita, o lado de fora de outra cratera: uma encosta parda e gasta que desce até a planície e quebra o muro."""
    cell = 11.0
    x, y = np.meshgrid(np.arange(2800, 13600, cell), np.arange(5600, 13000, cell))
    q = np.stack([x, y, 0 * x], -1).reshape(-1, 3)
    f = lambda size, seed, octaves=3: fbm(q, size, seed, octaves).reshape(x.shape)
    h = 690 * smooth(-0.15, 1.15, 1 - np.hypot((x - 8900) / 5200, (y - 9300) / 3000) + 0.13 * f(1900, 31) + 0.05 * f(620, 32)) - 60
    bright = np.zeros_like(h)
    rng = np.random.default_rng(77)
    for r in np.sort(sizes(rng, 1500, 26, 520, 1.75))[::-1]:
        i, j, k, age = rng.uniform(0, x.shape[1]), rng.uniform(0, x.shape[0]), int(2.6 * r / cell) + 2, rng.uniform()
        box = np.s_[max(0, int(j) - k):int(j) + k, max(0, int(i) - k):int(i) + k]
        d = np.hypot(x[box] - 2800 - i * cell, y[box] - 5600 - j * cell) / r
        h[box] += 0.34 * r * (0.3 + 0.7 * age) * np.where(d < 1, 1.25 * d ** 2.3 - 1, 0.25 * np.maximum(d, 0.5) ** -3.2 * (1 - smooth(1.2, 2.3, d)))
        bright[box] += (age > 0.86) * 0.5 * (1 - smooth(0.8, 2.5, d))
    h += 26 * f(260, 39) + 6 * f(70, 33) + 12 * np.maximum(f(34, 34, 2) - 0.4, 0)
    tone = 0.38 + 0.1 * f(1500, 35) + 0.1 * f(300, 36) + 0.06 * f(60, 37) + 0.7 * np.minimum(bright, 0.5) + 0.1 * smooth(0.25, 0.7, f(900, 38))
    # Fora da encosta ela afunda no chão.
    return np.stack([x, y, np.where(h > 3, h, -60)], -1), tone


def panorama(wide=4096):
    """Fotografa a parede com o sol do jogo, e com a luz que o chão e as encostas acesas devolvem às que estão na sombra."""
    points, normals, tones, faces, n = [], [], [], [], 0
    for p, tone in (wall(), hill()):
        p[..., 2] -= (p[..., 0] ** 2 + p[..., 1] ** 2) / 2 / 2439700 + 120
        N = unit(np.cross(np.gradient(p, axis=1), np.gradient(p, axis=0)))
        N *= np.sign(np.median(N[..., 2]))
        i = np.arange(tone.size).reshape(tone.shape) + n
        a, b, c, d = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(), i[1:, :-1].ravel(), i[1:, 1:].ravel()
        faces += [np.c_[a, b, d], np.c_[a, d, c]]
        for to, v in ((points, p), (normals, N)):
            to.append(v.reshape(-1, 3))
        tones.append(np.clip(tone, 0.25, 1.5).ravel())
        n += tone.size
    # O chão da cratera, que só devolve luz.
    points.append(np.array([[-3e4, -3e4, -125], [3e4, -3e4, -125], [3e4, 3e4, -125], [-3e4, 3e4, -125]], float))
    normals.append(np.tile([0.0, 0, 1], (4, 1)))
    tones.append(np.full(4, 0.6))
    faces.append(np.array([[0, 1, 2], [0, 2, 3]]) + n)
    P, N, tone, F = (np.concatenate(v) for v in (points, normals, tones, faces))
    print('pontos', len(P), flush=True)
    sc, s = scene(P, F), np.array([SUN[0], -SUN[2], SUN[1]])
    V = unit(-P)
    nl, nv = np.clip(N @ s, 0, 1), np.maximum((N * V).sum(1), 0.05)
    lit = nl > 0
    lit[lit] = free(sc, P[lit] + N[lit] * 3 + s * 2, s)
    x = np.sqrt(np.maximum(0, 2 - 2 * V @ s))
    L = np.clip(1 - x * (1.13 - x * (0.86 - 0.33 * x)), 0, 1)
    sun = lit * ((1 - L) * nl + L * np.minimum(2 * nl / (nl + nv), 1.5))
    # De volta: raios para todo lado, e o que cada um encontra aceso.
    rng, back = np.random.default_rng(5), np.zeros(len(P), 'f4')
    seen = np.flatnonzero((N * V).sum(1) > -0.2)
    rays = 32
    for _ in range(rays):
        D = unit(N[seen] + unit(rng.normal(size=(len(seen), 3))) * 0.999)
        r = hit(sc, P[seen] + N[seen] * 3, D)
        ok = r['primID'] >= 0
        t = F[r['primID'][ok]]
        back[seen[ok]] += (nl * lit * tone)[t].mean(1) / rays
    grid = np.cumsum([0] + [v.size for v in tones])
    e = (sun * (0.30 + 0.70 * np.exp(-1.1 * x) + 0.10 * np.exp(-9 * x)) + 0.02 + 0.42 * back) * tone
    print('luz', round(float(e[:grid[1]].mean()), 3), 'devolvida', round(float(back[seen].mean()), 3), flush=True)

    ss, high = 3, int(round(wide * (PAN['topo'] - PAN['base']) / (2 * PAN['lados'])))
    az = np.radians((np.arange(wide * ss) + 0.5) / (wide * ss) * 2 * PAN['lados'] - PAN['lados'])
    rows = np.radians(PAN['topo'] - (np.arange(high * ss) + 0.5) / (high * ss) * (PAN['topo'] - PAN['base']))
    img = np.full((len(rows), len(az)), np.nan, 'f4')
    for c in np.array_split(np.arange(len(az)), 24):
        A, E = np.meshgrid(az[c], rows)
        D = np.stack([np.sin(A) * np.cos(E), np.cos(A) * np.cos(E), np.sin(E)], -1).reshape(-1, 3)
        r = hit(sc, np.zeros_like(D), D)
        ok = r['primID'] >= 0
        t, u, v = F[r['primID'][ok]], r['u'][ok], r['v'][ok]
        out = np.full(len(D), np.nan, 'f4')
        out[ok] = e[t[:, 0]] * (1 - u - v) + e[t[:, 1]] * u + e[t[:, 2]] * v
        img[:, c] = out.reshape(len(rows), -1)
    first = np.isfinite(img).argmax(0)
    # Acima da crista repete-se o que há logo abaixo dela, para a borda da malha não trazer preto.
    fill = np.take_along_axis(img, np.minimum(first + 2, len(rows) - 1)[None], 0)
    img = np.where(np.arange(len(rows))[:, None] < first + 2, fill, img)
    img = np.nan_to_num(img).reshape(high, ss, wide, ss).mean((1, 3))
    return img, np.degrees(rows[first]).reshape(wide, ss).mean(1)


def horizon():
    img, sky = panorama()
    high, wide = img.shape
    # A lente embaça um pouco a foto: devolve a nitidez.
    img = np.maximum(img + 0.5 * (img - gaussian_filter(img, 1.1)), 0.4 * img)
    print('alturas', [round(float(sky[int((a / PAN['lados'] + 1) / 2 * (wide - 1))]), 2) for a in range(-60, 61, 10)], 'maior', round(float(img.max()), 2), 'média', round(float(img.mean()), 3))
    # Um ponto da crista a cada 0,14 grau: com menos, ela vira uma escada de retas; com mais, o aparelho fraco passa do teto de triângulos. Um fio abaixo dela, para não sobrar céu.
    line = [round(float(v), 3) for v in np.interp(np.linspace(0, wide - 1, 897), np.arange(wide), gaussian_filter(sky, 0.8)) - 0.02]
    for q, w in ((2, 4096), (1, 2048), (0, 1024)):
        out = Image.fromarray(np.clip(img / PAN['claro'] * 255 + 0.5, 0, 255).astype('u1')).resize((w, high * w // wide), Image.BOX)
        # A parede na sombra é quase preta: com menos qualidade, a compressão aparece nela em quadrados.
        out.save(PUBLIC / f'mercurio/montanhas-{q}.webp', quality=92, method=6)
        print(out.size, (PUBLIC / f'mercurio/montanhas-{q}.webp').stat().st_size // 1024, 'KB')
    (PUBLIC / 'mercurio/montanhas.json').write_text(json.dumps({**PAN, 'linha': line}, separators=(',', ':')))


def pebbles():
    """
    A forma mais simples de cada pedra, a das miúdas: no aparelho fraco, as de menos de 1 m. Cortar triângulos da escaneada até 28 a
    deixava em caixote: aqui ela sai redonda, em anéis de cima para baixo, com a largura que a pedra tem para cada lado.
    """
    path = PUBLIC / 'mercurio/pedras.json'
    shapes = json.loads(path.read_text())
    # Graus acima do chão e pontos de cada anel. O último fica enterrado.
    rings = ((90, 1), (42, 6), (-8, 7))
    way = np.array([(math.cos(e) * math.sin(a), math.sin(e), math.cos(e) * math.cos(a)) for e, n in ((math.radians(e), n) for e, n in rings) for a in np.arange(n) * 2 * math.pi / n + e])
    # A casca convexa liga um anel ao outro sem conta nenhuma; a tampa de baixo não entra.
    faces = np.array([f for f in ConvexHull(way).simplices if min(f) < len(way) - rings[-1][1]])
    for shape in shapes:
        fine, q = np.array(shape[0]['p'], float).reshape(-1, 3), np.array(shape[0]['i']).reshape(-1, 3)
        r = hit(scene(fine, q), way * 9000, -way)
        far = np.where(r['primID'] >= 0, 9000 - r['tfar'], np.median(np.linalg.norm(fine, axis=1)))
        p = way * far[:, None]
        out = np.cross(p[faces[:, 1]] - p[faces[:, 0]], p[faces[:, 2]] - p[faces[:, 0]])
        flip = (out * p[faces].mean(1)).sum(1) < 0
        shape[2] = {'p': p.round().astype(int).ravel().tolist(), 'i': np.where(flip[:, None], faces[:, ::-1], faces).ravel().tolist()}
    path.write_text(json.dumps(shapes, separators=(',', ':')))
    print(len(faces), 'triângulos', path.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    for job in sys.argv[2:]:
        {'miudos': small, 'relevo': ground, 'pedras': lambda: stones_atlas('mercurio'), 'seixos': pebbles, 'horizonte': horizon}[job]()
