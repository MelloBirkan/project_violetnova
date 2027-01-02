"""
Assa as texturas do chão de Mercúrio. As ferramentas, e o que é preciso instalar, estão em terreno.py; este usa também o numba.

  python scripts/mercurio-chao.py <pasta com os originais> miudos relevo pedras horizonte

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
    h = 0.017 * quilt(rng, n, [np.tile(t, (2, 2)) for t in big])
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
        crater(h, x, z, r / cell, new, 0.35 + 0.5 * age ** 1.5, cell, warp)
        if new > 0.4 and r > 0.3:
            fresh.append((x, z, r))
        spots.append((x * cell, z * cell, r))
    tone = 1 + 0.07 * waves(rng, n, 5) + 0.05 * waves(rng, n, 17)
    for x, z, r in fresh:
        at, dx, dz = patch(h, x, z, r * 3 / cell)
        d = np.hypot(dx, dz) * cell / r
        tone[at] += 0.3 * (1 - smooth(0.9, 3, d)) * np.where(d < 0.8, 0.5, 1)
    for x, z, r in fresh:
        for s in sizes(rng, int(1 + 13 * r), 0.045, 0.12 + 0.09 * r, 1.9):
            a, d = rng.uniform(0, 6.3), r * (0.5 + 2.2 * rng.uniform() ** 1.3) / cell
            stone(h, tone, rng, x + math.cos(a) * d, z + math.sin(a) * d, s / cell, cell, scans)
    for s in sizes(rng, int(1500 * area), 0.045, 0.26, 2.0):
        stone(h, tone, rng, *rng.uniform(0, n, 2), s / cell, cell, scans)
    e = soft(light(h, cell) * facing(h, cell, 0.06), 0.4, cell) * tone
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


# A faixa do horizonte que vira textura, em graus, e a luz que vale 255 nela. A parede está a `longe` metros de quem olha.
PAN = {'lados': 62, 'base': -3.2, 'topo': 7.4, 'claro': 1.25}


def rim():
    """
    O relevo lá longe: por dentro, a parede de uma cratera gigante, que fecha o horizonte em curva. Em cima o penhasco aberto em
    alcovas, embaixo o que desabou, liso, e no pé os degraus que escorregaram inteiros. Colunas para a direita, linhas para a frente, de 8 m.
    """
    step, W, D = 8.0, 3600, 2000
    rng = np.random.default_rng(1974)
    X, Y = (np.arange(W) - W / 2)[None, :] * step, np.arange(D)[:, None] * step
    grid = lambda cells, seed: (lambda g: map_coordinates(np.pad(g, 3, mode='wrap'), np.meshgrid(np.arange(D) * cells / D * D / W + 3, np.arange(W) * cells / W + 3, indexing='ij'), order=3, mode='nearest').astype('f4'))(np.random.default_rng(seed).uniform(-1, 1, (cells, cells)))
    # O centro da cratera fica à frente e à direita de quem olha: à esquerda a parede foge de lado, na sombra; à direita ela encara o sol.
    cx, cy, R = 5000.0, 3000.0, 9000.0
    a = np.arctan2(X - cx, Y - cy)
    out = np.hypot(X - cx, Y - cy) - R
    # Alcovas: mordidas redondas com quinas vivas entre elas, em três tamanhos. Cada uma entorta ao descer: retas, pareceriam pregas de cortina.
    bent = a + 0.014 * grid(70, 35) + 0.007 * grid(210, 36)
    def bites(count, seed):
        r = np.random.default_rng(seed)
        k, s = bent * count, r.uniform(0, 1, 997)
        i = np.floor(k).astype(int)
        best = np.full(a.shape, -9.0, 'f4')
        for o in (-1, 0, 1):
            j = (i + o) % 997
            best = np.maximum(best, s[j] * 0.6 + 0.4 - ((k - i - o - 0.3 - 0.4 * s[(j * 7) % 997]) * 1.25) ** 2)
        return best
    # Riscos que descem a ladeira: finos ao longo da borda, compridos para baixo, e todos terminam.
    def flow(count, seed):
        t = np.random.default_rng(seed).uniform(-1, 1, (64, 997)).astype('f4')
        return map_coordinates(t, [(6 - out / 420) % 63, (a * count) % 996], order=1, mode='nearest')
    out += 420 * grid(9, 4) + 130 * grid(31, 5) + 40 * grid(110, 6)
    # Vista do meio, a crista sobe até um pouco à direita e desce para os lados, como no alvo.
    high = np.interp(a, [-1.67, -1.39, -1.04, -0.59, -0.2, 0.2, 0.63, 1.12], [210, 380, 690, 1160, 1430, 1430, 1140, 720]) * (1 + 0.09 * grid(5, 7) + 0.03 * grid(22, 8))
    # Parede baixa é também mais estreita.
    w = high / 1180
    bite = w * (760 * bites(7.5, 1) + 270 * bites(23, 2) + 80 * bites(71, 3))
    down = bite - out
    gully = 0.5 + 0.5 * np.clip(0.7 * grid(110, 9) + 0.8 * grid(260, 10), -1, 1)
    cliff = np.clip(down / (w * (400 + 220 * gully)), 0, 1)
    # Do alto: um tombo de metade da parede, depois a ladeira lisa de material solto, que só acompanha metade da mordida.
    talus = np.clip((0.5 * bite - out - 60 * w) / (w * (1500 + 260 * grid(17, 11))), 0, 1)
    fans = 1 - (1 - talus) ** 1.75
    h = np.where(down < 0, high * (1 - 0.1 * smooth(0, 2600, out)), high * (1 - 0.47 * cliff ** 0.7 - 0.53 * fans))
    loose = smooth(0.02, 0.2, talus) * (1 - talus)
    h += w * loose * (80 * grid(56, 12) + 16 * flow(40, 13) + 6 * flow(140, 14) + 10 * grid(420, 27))
    # No pé, o que escorregou inteiro virou colina.
    h += 120 * w * np.exp(-(((-out - 2100 * w - 420 * grid(13, 15)) / 300) ** 2)) * smooth(-0.1, 0.7, grid(12, 16) + 0.4 * grid(40, 17))
    wall = smooth(0, 170, down) * (1 - smooth(0.01, 0.16, talus))
    h += w * wall * (80 * grid(120, 18) + 75 * grid(300, 19) + 46 * grid(800, 20))
    # À direita, o lado de fora de outra cratera: uma encosta parda que desce até a planície e quebra o muro.
    hill = 1000 * np.clip(1 - np.hypot((X - 7800) / 3900, (Y - 9300) / 2900) + 0.05 * grid(24, 31) + 0.02 * grid(90, 32), 0, 1) ** 1.15
    near = hill > h
    h, loose, wall = np.where(near, hill, h), np.where(near, 0, loose), np.where(near, 0, wall)
    h += 10 * grid(60, 21) + (5 + 30 * near) * grid(230, 22) + (3 + 13 * near) * grid(700, 23)
    for r in sizes(rng, 1100, 50, 640, 1.7):
        x, y, age, k = rng.uniform(200, W - 200), rng.uniform(200, D - 200), rng.uniform(0.35, 1), int(2.2 * r / step) + 1
        box = np.s_[max(0, int(y) - k):int(y) + k, max(0, int(x) - k):int(x) + k]
        d = np.hypot(X[:, box[1]] - (x - W / 2) * step, Y[box[0]] - y * step) / r
        h[box] += 0.3 * r * age * np.where(d < 1, 1.25 * d ** 2.3 - 1, 0.25 * d ** -3.2 * (1 - smooth(1.2, 2.1, d))) * (1 - 0.8 * loose[box])
    # O material que escorreu é o mais claro; a rocha do penhasco é manchada, e o planalto e a planície são pardos.
    fresh = smooth(0, 0.25, loose) * (1 + 0.13 * flow(34, 24) + 0.09 * flow(120, 25) + 0.25 * grid(30, 28))
    tone = 0.58 - 0.25 * near + 0.28 * wall * (1 + 0.6 * grid(150, 29) + 0.5 * grid(420, 30)) + 0.46 * fresh + 0.1 * grid(40, 26) + 0.09 * grid(150, 33) + 0.06 * grid(420, 34)
    return h.astype('f4'), np.clip(tone, 0.35, 1.6).astype('f4'), step


def panorama(wide=4096):
    """Fotografa a parede com o sol do jogo."""
    h, tone, step = rim()
    D, W = h.shape
    gy, gx = np.gradient(gaussian_filter(h, 0.7), step)
    X, Y = (np.arange(W) - W / 2) * step, np.arange(D) * step
    s = np.array([SUN[0], -SUN[2], SUN[1]])
    k = 1 / np.sqrt(1 + gx * gx + gy * gy)
    nl = np.clip((-gx * s[0] - gy * s[1] + s[2]) * k, 0, 1)
    far = np.hypot(X[None, :], Y[:, None]) + 1
    vx, vy = -X[None, :] / far, -Y[:, None] / far
    nv = np.maximum((-gx * vx - gy * vy + 0.02) * k, 0.05)
    drop, side = s[2] / abs(s[0]) * step, -s[1] / abs(s[0])
    y, lit, ray = np.arange(D) - side, np.empty_like(h), np.full(D, -1e9)
    for c in range(W):
        ray = np.interp(y, np.arange(D), ray) - drop
        lit[:, c] = np.clip((h[:, c] - ray) / 14 + 0.5, 0, 1)
        ray = np.maximum(ray, h[:, c])
    x = np.sqrt(np.maximum(0, 2 - 2 * (vx * s[0] + vy * s[1])))
    L = np.clip(1 - x * (1.13 - x * (0.86 - 0.33 * x)), 0, 1)
    e = lit * ((1 - L) * nl + L * np.minimum(2 * nl / (nl + nv), 1.5)) * (0.30 + 0.70 * np.exp(-1.1 * x) + 0.10 * np.exp(-9 * x))
    # A planície iluminada devolve luz para a parede na sombra, mais embaixo do que em cima, e pouca para o fundo das alcovas.
    hollow = np.clip((gaussian_filter(h, 14) - h) / 60, -1, 1)
    steep = np.hypot(gx, gy) * k
    e = (e + 0.02 + 0.055 * steep * (1 - 0.55 * hollow) * (0.75 + 0.25 * (-gx * 0.5 - gy * 0.8) * k)) * tone

    ss = 2
    high = int(round(wide * (PAN['topo'] - PAN['base']) / (2 * PAN['lados'])))
    az = np.radians((np.arange(wide * ss) + 0.5) / (wide * ss) * 2 * PAN['lados'] - PAN['lados'])
    rows = np.radians(PAN['base'] + (np.arange(high * ss) + 0.5) / (high * ss) * (PAN['topo'] - PAN['base']))

    @nb.njit(parallel=True)
    def shoot():
        img, sky = np.zeros((len(rows), len(az)), np.float32), np.zeros(len(az))
        for c in nb.prange(len(az)):
            sx, sy = np.sin(az[c]) / step, np.cos(az[c]) / step
            best, row, r = -1.0, 0, 1500.0
            while r < 17500:
                i, j = r * sx + W / 2, r * sy
                r += 5
                if i < 0 or i >= W - 1 or j >= D - 1:
                    continue
                a, b = int(i), int(j)
                u, v = i - a, j - b
                w = ((1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v)
                top = w[0] * h[b, a] + w[1] * h[b, a + 1] + w[2] * h[b + 1, a] + w[3] * h[b + 1, a + 1]
                el = np.arctan2(top - r * r / 2 / 2439700 - 120, r)
                if el <= best:
                    continue
                best = el
                while row < len(rows) and rows[row] <= el:
                    img[row, c] = w[0] * e[b, a] + w[1] * e[b, a + 1] + w[2] * e[b + 1, a] + w[3] * e[b + 1, a + 1]
                    row += 1
            sky[c] = best
            for k in range(row, len(rows)):
                img[k, c] = img[max(row - 1, 0), c]
        return img, sky

    img, sky = shoot()
    # Um fio abaixo da crista: nela a luz da parede e a do planalto se misturam.
    return img.reshape(high, ss, wide, ss).mean((1, 3))[::-1], np.degrees(sky.reshape(wide, ss).min(1)) - 0.06


def horizon():
    img, sky = panorama()
    high, wide = img.shape
    print('alturas', [round(float(sky[int((a / PAN['lados'] + 1) / 2 * (wide - 1))]), 2) for a in range(-60, 61, 10)], 'maior', round(float(img.max()), 2), 'média', round(float(img.mean()), 3))
    line = [round(float(sky[int(i)]), 3) for i in np.linspace(0, wide - 1, 513)]
    for q, w in ((2, 4096), (1, 2048), (0, 1024)):
        out = Image.fromarray(np.clip(img / PAN['claro'] * 255 + 0.5, 0, 255).astype('u1')).resize((w, high * w // wide), Image.BOX)
        # A parede na sombra é quase preta: com menos qualidade, a compressão aparece nela em quadrados.
        out.save(PUBLIC / f'mercurio/montanhas-{q}.webp', quality=94, method=6)
        print(out.size, (PUBLIC / f'mercurio/montanhas-{q}.webp').stat().st_size // 1024, 'KB')
    (PUBLIC / 'mercurio/montanhas.json').write_text(json.dumps({**PAN, 'linha': line}, separators=(',', ':')))


if __name__ == '__main__':
    for job in sys.argv[2:]:
        {'miudos': small, 'relevo': ground, 'pedras': lambda: stones_atlas('mercurio'), 'horizonte': horizon}[job]()
