"""
Ferramentas para assar o chão dos mundos de pedra: relevo que se repete, crateras, pedras escaneadas e a luz do sol do jogo
(CFG.sun) em cada ponto. O que é de cada mundo fica no script dele: lua-chao.py é o exemplo.

As texturas guardam quanta luz chega em cada ponto em relação a um chão liso. Assim a sombra dura de cada pedrinha custa uma
amostra só, e de longe a média continua certa. Se o sol do jogo mudar, é preciso assar de novo.

O primeiro argumento de cada script é a pasta dos originais, que não vão para o jogo:
  <pasta>/tex: <nome>_disp.png da Poly Haven (CC0)
  <pasta>/rock: as pedras escaneadas em gltf, uma pasta para cada (Poly Haven, CC0)
Precisa de numpy, scipy, pillow e trimesh; `stones_atlas` usa também o bpy (Blender).
"""
import json, math, re, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, grey_closing, grey_opening, map_coordinates, zoom

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public/mundos'
SRC = Path(sys.argv[1])
cfg = re.search(r'sun: \{ azimuth: ([\d.]+), elevation: ([\d.]+)', (ROOT / 'src/config.ts').read_text())
AZ, EL = (math.radians(float(v)) for v in cfg.groups())
SUN = np.array([-math.sin(AZ) * math.cos(EL), math.sin(EL), -math.cos(AZ) * math.cos(EL)])
# Para onde a câmera costuma estar, vista do chão: a reflexão da poeira muda um pouco com o olhar.
VIEW = np.array([0, math.sin(math.radians(22)), math.cos(math.radians(22))])
# O que vale 255 no arquivo. O chão liso vale 1. O mesmo número de src/worlds/kit/ground.ts.
TOP = 2.2


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def moon(nl, nv):
    """Como a poeira sem ar reflete a luz: a mesma conta de src/worlds/kit/moon.ts, sem o brilho de oposição, que fica por conta do shader."""
    x = math.sqrt(max(0, 2 - 2 * VIEW @ SUN))
    L = min(1, max(0, 1 - x * (1.13 - x * (0.86 - 0.33 * x))))
    nl, nv = np.clip(nl, 0, 1), np.maximum(nv, 0.05)
    return (1 - L) * nl + L * np.minimum(2 * nl / (nl + nv), 1.5)


def film(e):
    """Nas fotos da Apollo o que encara o sol passa pouco do tom da planície; sem esta curva, vira papel recortado."""
    return np.where(e < 1, e ** 1.2, 2 - np.exp(1 - np.maximum(e, 1) ** 1.25))


def sunlit(h, cell):
    """Varre a grade na direção da luz e diz quem o relevo, que se repete, deixa no escuro."""
    n = h.shape[0]
    assert abs(SUN[0]) > abs(SUN[2])
    step = -int(math.copysign(1, SUN[0]))
    side = -SUN[2] / abs(SUN[0])
    drop = SUN[1] / abs(SUN[0]) * cell
    z = np.arange(n) - side
    lo = np.floor(z).astype(int)
    t = (z - lo).astype('f4')
    a, b = lo % n, (lo + 1) % n
    H = h.T.astype('f4')
    lit = np.empty_like(H)
    ray = np.full(n, -1e9, 'f4')
    for k in range(2 * n):
        i = (k * step) % n
        ray = ray[a] * (1 - t) + ray[b] * t - drop
        if k >= n:
            lit[i] = np.clip((H[i] - ray) / (0.35 * cell) + 0.5, 0, 1)
        ray = np.maximum(ray, H[i])
    return lit.T


def slopes(h, cell):
    return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * cell), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * cell)


def open_sky(h, cell, reach=2.0, turns=12, steps=9):
    """Quanto do céu cada ponto enxerga, de 0 a 1, olhando `reach` metros em volta."""
    seen = np.zeros_like(h)
    for a in np.arange(turns) * 2 * math.pi / turns:
        up = np.zeros_like(h)
        for d in np.geomspace(1.5, reach / cell, steps):
            i, j = round(d * math.cos(a)), round(d * math.sin(a))
            up = np.maximum(up, (np.roll(h, (-j, -i), (0, 1)) - h) / (math.hypot(i, j) * cell))
        seen += 1 / (1 + up * up)
    return seen / turns


def light(h, cell, base=(0, 0), sky=0):
    """
    Luz em cada ponto dividida pela de um chão com a inclinação `base`, que é a da malha do jogo. `sky`: a luz do céu em
    relação à do sol no chão liso. Sem ar ela é 0, e o que chega à sombra é só o rebote do chão em volta.
    """
    gx, gz = slopes(h, cell)
    # Números soltos do Python: as contas ficam em 32 bits e cabem na memória.
    sun, view = SUN.tolist(), VIEW.tolist()
    def reflect(gx, gz):
        k = 1 / np.sqrt(1 + gx * gx + gz * gz)
        nl = (-gx * sun[0] + sun[1] - gz * sun[2]) * k
        return np.clip(nl, 0, 1) if sky else moon(nl, (-gx * view[0] + view[1] - gz * view[2]) * k)
    e = reflect(gx, gz) / np.maximum(reflect(*map(np.asarray, base)), 0.12)
    if sky:
        return (sunlit(h, cell) * e + sky * open_sky(h, cell)) / (1 + sky)
    e = sunlit(h, cell) * film(e)
    return e + 0.02 * gaussian_filter(np.minimum(e, 1.5), 0.4 / cell if cell < 0.1 else 2, mode='wrap')


def save(name, e, size, quality):
    """`name`: pasta do mundo e nome do arquivo, sem a extensão."""
    e = np.asarray(Image.fromarray(e.astype('f4')).resize((size, size), Image.BOX))
    out = PUBLIC / f'{name}.webp'
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(e / TOP * 255 + 0.5, 0, 255).astype('u1')).save(out, quality=quality, method=6)
    print(f'{name} {size} media={e.mean():.3f} desvio={e.std():.3f} {out.stat().st_size // 1024} KB', flush=True)


def scan(name, n, sigma=0):
    """Alturas de um escaneamento da Poly Haven, com média 0 e desvio 1, sem as ondas maiores que `sigma`."""
    a = np.asarray(Image.open(SRC / f'tex/{name}_disp.png')).astype('f4')
    a = a if a.ndim == 2 else a[..., 0]
    a = zoom(a, n / a.shape[0], order=1, mode='grid-wrap', grid_mode=True) if a.shape[0] != n else a
    if sigma:
        a = a - gaussian_filter(a, sigma, mode='wrap')
    return (a - a.mean()) / a.std()


def even(e, sigma):
    """Tira as manchas de claridade maiores que `sigma`, uma fração do lado: são elas que denunciam o ladrilho repetido."""
    k = e.shape[0] // 256
    low = np.asarray(Image.fromarray(e.astype('f4')).resize((256, 256), Image.BOX))
    return e / zoom(gaussian_filter(low, sigma * 256, mode='wrap'), k, order=1, mode='grid-wrap', grid_mode=True)


def waves(rng, n, cells):
    """Ruído suave que se repete na borda, de -1 a 1."""
    g = rng.uniform(-1, 1, (cells, cells)).astype('f4')
    g = np.pad(g, 3, mode='wrap')
    c = np.arange(n) * cells / n + 3
    # A curva de cada nó, uma direção de cada vez: o mesmo resultado de um map_coordinates em duas, em segundos e sem gastar memória.
    spline = np.stack([map_coordinates(one, [c], order=3, mode='nearest') for one in np.eye(cells + 6, dtype='f4')], 1)
    return spline @ g @ spline.T


def quilt(rng, n, parts, cells=5):
    """Costura vários relevos numa peça só, com manchas de borda irregular."""
    w = [np.exp(3.5 * waves(rng, n, cells) + 0.6 * waves(rng, n, cells * 6)) for _ in parts]
    return sum(a * b for a, b in zip(w, parts)) / sum(w)


def patch(h, x, z, r):
    """Índices e distâncias de um quadrado em volta de (x, z), em células, dando a volta na borda."""
    n = h.shape[0]
    R = int(math.ceil(r)) + 1
    i, j = np.arange(int(x) - R, int(x) + R + 1), np.arange(int(z) - R, int(z) + R + 1)
    return np.ix_(j % n, i % n), i[None, :] - x, j[:, None] - z


def crater(h, x, z, r, fresh, depth, cell, warp):
    """Tigela com borda elevada e manto jogado em volta. O ruído de `warp`, do tamanho dela, entorta a borda."""
    at, dx, dz = patch(h, x, z, r * 2.3)
    u, v = min(warp, key=lambda w: abs(math.log(w[0] / (1.1 * r))))[1]
    d = np.hypot(dx + 0.2 * r * u[at], dz + 0.2 * r * v[at]) / r
    bowl, blanket = -0.15 + 0.21 * d ** 2.3, 0.058 * np.maximum(d, 0.7) ** -3.2 * (1 - smooth(1.2, 2.1, d))
    new = -np.log(np.exp(-55 * bowl) + np.exp(-55 * blanket)) / 55
    old = -0.085 * (1 - smooth(0, 1.25, d)) + 0.014 * np.exp(-(((d - 1.15) / 0.35) ** 2))
    h[at] += (old + (new - old) * fresh) * 2 * r * cell * depth


def warps(rng, n, *cells):
    """Ruídos de vários tamanhos, cada um com o seu comprimento de onda em células."""
    return [(n / c, (waves(rng, n, c), waves(rng, n, c))) for c in cells]


def stamps(rng):
    """As pedras escaneadas vistas de cima, em várias posições: altura em raios, num quadrado de 2,4 raios de lado."""
    import trimesh
    out = []
    for f in sorted(SRC.glob('rock/*/*.gltf')):
        mesh = max(trimesh.load(f).geometry.values(), key=lambda m: len(m.faces))
        for _ in range(3):
            m = mesh.copy()
            m.apply_transform(trimesh.transformations.random_rotation_matrix(rng.uniform(size=3)))
            m.vertices -= m.bounds.mean(0)
            m.vertices /= np.abs(m.vertices[:, :2]).max()
            p = trimesh.sample.sample_surface(m, 200000, seed=int(rng.integers(1 << 30)))[0]
            size = 72
            i, j = (((p[:, k] / 2.4 + 0.5) * size).astype(int) for k in (0, 1))
            top = np.full((size, size), -1.0, 'f4')
            np.maximum.at(top, (j, i), p[:, 2].astype('f4'))
            out.append(gaussian_filter(top, 0.5))
    return out


def stone(h, tone, rng, x, z, r, cell, scans):
    """Uma pedra escaneada, girada e meio enterrada, com um pouco de poeira encostada no pé. A rocha é mais clara que a poeira."""
    at, dx, dz = patch(h, x, z, r * 1.6)
    t, flat = rng.uniform(0, 6.3), rng.uniform(0.55, 1.05)
    c, s = math.cos(t) / r, math.sin(t) / r
    scan = scans[rng.integers(len(scans))]
    n = scan.shape[0]
    top = map_coordinates(scan, [((v / 2.4 + 0.5) * n - 0.5) for v in (-dx * s + dz * c, dx * c + dz * s)], order=1, mode='nearest')
    bury = rng.uniform(-0.15, 0.3)
    ground = np.median(h[at])
    heap = h[at] + 0.1 * r * cell * np.exp(-((np.hypot(dx, dz) / r / 0.95) ** 4))
    rock = ground + (top - bury) * flat * r * cell
    tone[at] = np.where(rock > heap, 1.35, tone[at])
    h[at] = np.maximum(heap, rock)


def sizes(rng, count, smallest, largest, power):
    """Muitas pequenas e poucas grandes, como na Lua."""
    return np.minimum(largest, smallest * (1 - rng.uniform(size=count)) ** (-1 / power))


def seams(world, spots):
    """
    Que ladrilho de crateras aparece em cada ponto: 0 = o de número par mais próximo de k, 1 = o ímpar.
    `spots` são as crateras que não podem ser cortadas: (x, z, raio), em metros. A conta de k e a do começo de cada ladrilho
    são as de src/worlds/kit/ground.ts.
    """
    n, side, tile = 2048, 512.0, 64.0
    w = 2 * math.pi / side
    g = (np.arange(n) + 0.5) * side / n - side / 2
    x, z = np.meshgrid(g, g)
    field = lambda x, z: 1.6 * (np.sin(3 * w * z + 1.3 * np.sin(5 * w * x)) + np.sin(2 * w * x + 1.3 * np.sin(6 * w * z)))
    k = field(x, z)
    m = smooth(0.45, 0.55, np.abs(k - 2 * np.round(k / 2))).astype('f4')
    discs = []
    for i in range(-4, 5):
        begin = np.array([0.7548777, 0.5698403]) * i * tile
        for sx, sz, r in spots:
            for a in range(8):
                for b in range(8):
                    cx, cz = ((sx - begin[0]) % tile + a * tile) % side - side / 2, ((sz - begin[1]) % tile + b * tile) % side - side / 2
                    away = abs(field(cx, cz) - i)
                    if 0.05 < away < 1:
                        # A cratera que está do lado certo aparece inteira; a do lado errado some inteira.
                        discs.append((r, cx, cz, (i if away < 0.5 else i + 1) % 2))
    for r, cx, cz, odd in sorted(discs):
        at, dx, dz = patch(m, (cx / side + 0.5) * n - 0.5, (cz / side + 0.5) * n - 0.5, r * 1.7 * n / side)
        m[at] += (odd - m[at]) * (1 - smooth(1.25, 1.6, np.hypot(dx, dz) * side / n / r))
    save(f'{world}/costura', gaussian_filter(m, 1, mode='wrap') * TOP, 1024, 50)


# Quantos triângulos tem cada nível das pedras.
LODS = (480, 96, 28)
# A textura de uma pedra é a vista de cima aberta em disco, até este ângulo a partir do topo: não tem emenda e serve para
# todos os níveis. O atlas tem 4 x 4 discos. Os mesmos números de src/worlds/kit/scatter.ts.
TILT, CELLS, CELL = math.radians(108), 4, 384


def stones_atlas(world, air=False):
    """
    Transforma as pedras escaneadas em cúpulas meio enterradas e assa nelas o sol, a própria sombra e o rebote do chão.
    `air`: pedra comum, debaixo de céu claro, em vez de coberta com a poeira da Lua, que reflete de outro jeito.
    """
    import bpy, trimesh
    from mathutils.bvhtree import BVHTree

    g = (np.arange(CELL) + 0.5) / CELL * 2 - 1
    u, v = np.meshgrid(g, g)
    flat = np.hypot(u, v)
    away = np.stack([u / flat * np.sin(flat * TILT), np.cos(flat * TILT), v / flat * np.sin(flat * TILT)], -1)

    def cast(tree, origins, directions):
        """Distância até a primeira superfície e o triângulo dela; infinito e -1 quando o raio não bate em nada."""
        hits = (tree.ray_cast(o, d) for o, d in zip(origins.reshape(-1, 3).tolist(), directions.reshape(-1, 3).tolist()))
        far, face = zip(*((h[3], h[2]) if h[0] else (math.inf, -1) for h in hits))
        return np.array(far, 'f4').reshape(CELL, CELL), np.array(face).reshape(CELL, CELL)

    def simplify(points, faces, count):
        """Colapsa arestas até sobrarem `count` triângulos."""
        mesh = bpy.data.meshes.new('pedra')
        mesh.from_pydata(points.tolist(), [], faces.tolist())
        o = bpy.data.objects.new('pedra', mesh)
        bpy.context.scene.collection.objects.link(o)
        o.modifiers.new('d', 'DECIMATE').ratio = count / len(faces)
        out = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        p = [round(c * 1000) for vertex in out.vertices for c in vertex.co]
        i = [k for poly in out.polygons for k in poly.vertices]
        bpy.data.objects.remove(o)
        return {'p': p, 'i': i}

    rng = np.random.default_rng(3)
    atlas = np.zeros((CELLS * CELL, CELLS * CELL), 'f4')
    shapes = []
    scans = [max(trimesh.load(f).geometry.values(), key=lambda m: len(m.faces)) for f in sorted(SRC.glob('rock/*/*.gltf'))]
    for k in range(CELLS * CELLS):
        scan = scans[k % len(scans)]
        skin = scan.visual.material
        color, bumps = (np.asarray(t.convert('RGB').resize((512, 512), Image.BOX)).astype('f4') / 255 for t in (skin.baseColorTexture, skin.normalTexture))
        points = trimesh.sample.sample_surface(scan, 20000, seed=1)[0]
        center = points.mean(0)
        axes = np.linalg.eigh(np.cov((points - center).T))[1]
        # Lasca comprida vira bloco: a raiz aproxima os três tamanhos.
        block = (np.asarray(scan.vertices) - center) @ axes
        block /= np.sqrt(np.ptp(block, axis=0))
        # Uma posição qualquer: raio 1 na horizontal, quase um terço enterrado e nunca muito alta.
        p = block @ trimesh.transformations.random_rotation_matrix(rng.uniform(size=3))[:3, :3]
        lo, hi = p.min(0), p.max(0)
        p = (p - [(lo[0] + hi[0]) / 2, lo[1] + 0.3 * (hi[1] - lo[1]), (lo[2] + hi[2]) / 2]) * 4 / (hi[0] - lo[0] + hi[2] - lo[2])
        p[:, 1] *= min(1, 1.05 / p[:, 1].max())
        far, face = cast(BVHTree.FromPolygons(p.tolist(), scan.faces.tolist()), away * 9, -away)
        r = np.where(face < 0, 0.3, 9 - far)
        # Enche os furos do escaneamento e apara as lâminas.
        r = np.maximum(r, gaussian_filter(grey_closing(r, 41), 4) - 0.03)
        r = np.minimum(r, gaussian_filter(grey_opening(r, 31), 4) + 0.05)
        shell = away * r[:, :, None]
        normal = np.cross(np.gradient(shell, axis=0), np.gradient(shell, axis=1))
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        # O relevo fino e as manchas vêm das texturas do escaneamento.
        a, b, c = (p[scan.faces[face][..., j]] for j in range(3))
        ta, tb, tc = (np.asarray(scan.visual.uv)[scan.faces[face][..., j]] for j in range(3))
        at = away * (9 - np.minimum(far, 9))[:, :, None]
        area = lambda a, b, c: np.linalg.norm(np.cross(b - a, c - a), axis=2, keepdims=True)
        whole = area(a, b, c)
        tex = (ta * area(at, b, c) + tb * area(a, at, c) + tc * area(a, b, at)) / whole
        pick = [np.clip(1 - tex[..., 1], 0, 1) * 511, np.clip(tex[..., 0], 0, 1) * 511]
        du, dv = (tb - ta), (tc - ta)
        det = du[..., :1] * dv[..., 1:] - dv[..., :1] * du[..., 1:]
        along = ((b - a) * dv[..., 1:] - (c - a) * du[..., 1:]) / det
        across = ((c - a) * du[..., :1] - (b - a) * dv[..., :1]) / det
        bump = [map_coordinates(bumps[:, :, j], pick, order=1)[..., None] * 2 - 1 for j in (0, 1)]
        fine = normal + 2 * sum(w * t / np.linalg.norm(t, axis=2, keepdims=True) for w, t in zip(bump, (along, across)))
        fine /= np.linalg.norm(fine, axis=2, keepdims=True)
        tone = map_coordinates(color.mean(2), pick, order=1)
        # Reentrância guarda sombra e quina pega luz.
        tone = np.clip((tone / np.median(tone)) ** 1.6, 0.5, 1.6) * np.clip(1 + 7 * (r - gaussian_filter(r, 7)), 0.55, 1.25)

        n = np.arange(CELL * CELL).reshape(CELL, CELL)
        quads = np.stack([n[:-1, :-1], n[1:, :-1], n[1:, 1:], n[:-1, 1:]], -1).reshape(-1, 4)
        shade, _ = cast(BVHTree.FromPolygons(shell.reshape(-1, 3).tolist(), quads.tolist()), shell + 0.012 * normal, np.broadcast_to(SUN, shell.shape))
        lit = gaussian_filter(np.isinf(shade) * smooth(0, 0.06, normal @ SUN), 0.6)
        # No lado da sombra, o chão em volta também está escuro e devolve menos luz.
        bounce = 0.17 * (1 - fine[..., 1]) / 2 * (0.3 + 0.7 * smooth(-0.7, 0.7, fine[..., 0] * SUN[0] + fine[..., 2] * SUN[2]))
        y, x = (q * CELL for q in divmod(k, CELLS))
        # Com o sol baixo, a face virada para ele pode passar do que cabe no arquivo: aí `air` é menor que 1.
        glow = air * np.clip(fine @ SUN, 0, 1) / SUN[1] if air else film(moon(fine @ SUN, fine @ VIEW) / moon(SUN[1], VIEW[1]))
        atlas[y:y + CELL, x:x + CELL] = (lit * glow + bounce) * tone

        # A malha parte de um ponto em cada quatro; o que fica bem debaixo do chão não entra.
        m = np.arange(0, CELL, 4)
        points = shell[np.ix_(m, m)].reshape(-1, 3)
        n = np.arange(len(points)).reshape(len(m), len(m))
        quads = np.stack([n[:-1, :-1], n[1:, :-1], n[1:, 1:], n[:-1, 1:]], -1).reshape(-1, 4)
        quads = quads[(points[quads][..., 1].max(1) > -0.16) & (flat[np.ix_(m, m)].reshape(-1)[quads].max(1) < 1)]
        used, faces = np.unique(np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]]), return_inverse=True)
        shapes.append([simplify(points[used], faces, count) for count in LODS])
        print(k, [(len(s['p']) // 3, len(s['i']) // 3) for s in shapes[-1]], 'altura', shell[..., 1].max().round(2), flush=True)
    for q, size in ((2, 1536), (1, 768), (0, 384)):
        save(f'{world}/pedras-{q}', atlas, size, 74)
    (PUBLIC / world / 'pedras.json').write_text(json.dumps(shapes, separators=(',', ':')))
