"""Ramos de hera, flores e mato do portal da Terra: cada um é montado folha por folha e fotografado no Cycles.

O sol do jogo nunca muda de lugar e a câmera nunca vira, então a foto de um ramo de frente, com esse sol, já traz a luz
certa: sombra de uma folha na outra, luz que atravessa a folha, brilho da cera. O que sai daqui:

  <trabalho>/ramos.npz       a estrutura de cada ramo, para terra-portal.py fazer sombra com ela
  <trabalho>/ramos/<nome>.npy  a foto de cada ramo, em luz linear, com recorte

Uso (Python com bpy): python -I terra-ramos.py <trabalho>   (as fontes estão em <trabalho>/fontes; terra-portal.py as baixa)
"""
import sys
from pathlib import Path

import numpy as np

WORK = Path(sys.argv[1])
SRC = WORK / 'fontes'
# O par destes números está em src/config.ts (CFG.sun).
AZ, EL = np.radians(130), np.radians(24)
SUN = np.array([-np.sin(AZ) * np.cos(EL), np.sin(EL), -np.cos(AZ) * np.cos(EL)])

# Por folha escaneada: conjunto, pé e ponta (pixels do arquivo de 2048).
LEAVES = [
    (17, (462, 644), (494, 40)), (17, (1534, 600), (1514, 114)), (17, (470, 1300), (444, 760)), (17, (1586, 1226), (1534, 814)),
    (17, (1560, 1950), (1600, 1424)), (17, (500, 1956), (474, 1426)),
    (29, (166, 360), (612, 336)), (29, (1546, 344), (1974, 378)), (29, (792, 344), (1322, 294)), (29, (1518, 1020), (2004, 1026)),
    (29, (752, 1030), (1334, 1016)), (29, (128, 1714), (644, 1710)), (29, (904, 1694), (1296, 1756)),
]
OLD, YOUNG, DRY = range(0, 6), range(6, 12), 12

X, Y, Z = np.eye(3)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


class Sprig:
    """Folhas (pé, direção da ponta, normal, tamanho, qual, dobra, curva, viço) e talos."""

    def __init__(self, seed):
        self.r = np.random.default_rng(seed)
        self.leaves, self.stems, self.flowers, self.blades = [], [], [], []

    def leaf(self, base, tip, normal, size, age):
        r = self.r
        tip = unit(tip)
        normal = unit(normal - tip * (normal @ tip))
        kind = DRY if r.random() < 0.012 else r.choice(OLD if r.random() < age else YOUNG)
        self.leaves.append(np.r_[base, tip, normal, size, kind, r.uniform(0.1, 0.45), r.uniform(0.1, 0.7), r.uniform(0.8, 1.15)])

    def shoot(self, at, way, length, big, small, droop, age=0.7, out=0.5, wild=0.35):
        """Um broto que cresce de `at` para `way` e cai com o peso, com as folhas alternadas dos dois lados."""
        r = self.r
        p, way, path, side, gone = np.array(at, float), unit(np.array(way, float)), [], r.choice([-1, 1]), 0.0
        while gone < length:
            path.append(p.copy())
            k = gone / length
            size = (big + (small - big) * k ** 1.5) * r.uniform(0.75, 1.2)
            across = unit(np.cross(way, Z) + 1e-6) * side
            arm = unit(across * r.uniform(0.4, 1) + Z * out * r.uniform(0.2, 1.4) - way * 0.1 + r.normal(0, 0.25, 3))
            base = p + arm * size * r.uniform(0.3, 0.75)
            self.stems.append((np.array([p, p + arm * size * 0.25 + way * 0.01, base]), 0.0016))
            # A ponta cai; a cara da folha procura o céu e a luz.
            tip = arm * 0.35 - Y * r.uniform(0.45, 1.1) + Z * r.uniform(-0.1, 0.35) + r.normal(0, wild, 3)
            self.leaf(base, tip, Z * 0.85 + Y * r.uniform(0.1, 0.7) + across * 0.25 + r.normal(0, wild, 3), size, age * (1 - 0.6 * k))
            side = -side
            step = size * r.uniform(0.42, 0.62)
            way = unit(way - Y * droop * step * 6 + r.normal(0, 0.11, 3) * [1, 1, 0.6])
            p = p + way * step
            gone += step
        self.stems.append((np.array(path), 0.0045))
        return p

    def flower(self, at, normal, size):
        self.flowers.append(np.r_[at, unit(np.array(normal, float)), size, self.r.random(3)])


def mat(seed, w, h, count):
    """Um pano de hera sobre a pedra: brotos que se cruzam e uma segunda camada, mais funda, que fecha os buracos."""
    s = Sprig(seed)
    r = s.r
    for i in range(count):
        a, k = r.uniform(0, 2 * np.pi), np.sqrt(r.random())
        x, y = np.cos(a) * k * w * 0.46, np.sin(a) * k * h * 0.44
        s.leaf(np.array([x, y + 0.05, -r.uniform(0.02, 0.16)]), np.array([r.normal(0, 0.5), -1, 0.1]), np.array([r.normal(0, 0.3), r.uniform(0, 0.5), 1]), r.uniform(0.11, 0.17), 0.95)
    for i in range(8):
        x = (i + 0.5) / 8 - 0.5 + r.normal(0, 0.04)
        s.shoot([x * w * 0.72, h * r.uniform(0.15, 0.44), r.uniform(-0.03, 0.06)], [r.normal(0, 0.22), -0.8, 0.08], h * r.uniform(0.45, 0.8), 0.15, 0.1, 0.16, 0.75)
    return s


def strand(seed, length, thick, big=0.13, small=0.055):
    """Um cacho pendurado: um talo principal e ramos menores que saem dele e afinam para baixo."""
    s = Sprig(seed)
    r = s.r
    s.shoot([0, 0, 0], [r.normal(0, 0.12), -1, 0.05], length, big, small, 0.25, 0.65, 0.8)
    for i in range(thick):
        k = r.uniform(0, 0.55) * (i + 1) / thick
        s.shoot([r.normal(0, 0.05), -k * length, r.uniform(-0.06, 0.06)], [r.normal(0, 0.28), -1, r.normal(0, 0.2)], length * r.uniform(0.25, 0.9 - k), big * r.uniform(0.75, 1), small, 0.5, 0.6, 0.8)
    return s


def tip(seed, w, h):
    """Brotos que sobem da crista e se abrem contra o céu."""
    s = Sprig(seed)
    r = s.r
    for i in range(7):
        a = r.uniform(-1.1, 1.1)
        s.shoot([r.normal(0, w * 0.14), -h * 0.45, r.uniform(-0.05, 0.05)], [np.sin(a), np.cos(a), 0.15], h * r.uniform(0.45, 1.0), 0.13, 0.06, 0.1, 0.55, 0.5)
    for i in range(16):
        s.leaf(np.array([r.normal(0, w * 0.17), -h * 0.42 + r.uniform(0, h * 0.3), -0.05]), np.array([r.normal(0, 0.7), -0.7, 0.1]), np.array([r.normal(0, 0.3), 0.4, 1]), r.uniform(0.1, 0.15), 0.9)
    return s


def bloom(seed, count, spread):
    """Um punhado de flores com botões e algumas folhas atrás."""
    s = Sprig(seed)
    r = s.r
    for i in range(7):
        a = r.uniform(0, 2 * np.pi)
        s.leaf(np.array([np.cos(a), np.sin(a), 0]) * spread * 0.5 + [0, 0, -0.06], np.array([np.cos(a), np.sin(a) - 0.6, 0.1]), np.array([0, 0.3, 1]) + r.normal(0, 0.3, 3), r.uniform(0.08, 0.12), 0.5)
    spots = []
    while len(spots) < count:
        p = r.normal(0, spread * 0.55, 2)
        if np.hypot(*p) < spread and all(np.hypot(*(p - q)) > 0.065 for q in spots):
            spots.append(p)
            s.flower([*p, r.uniform(0.0, 0.05)], [p[0] * 5 + r.normal(0, 0.3), p[1] * 4 + 0.15 + r.normal(0, 0.3), 1], r.uniform(0.05, 0.075) if i else 0.05)
    return s


def tuft(seed, w, h, count):
    """Touceira de capim: lâminas que sobem de um pé só e se curvam para fora."""
    s = Sprig(seed)
    r = s.r
    for i in range(count):
        a, k = r.uniform(0, 2 * np.pi), np.sqrt(r.random())
        foot = np.array([np.cos(a) * k * w * 0.3, 0, np.sin(a) * k * 0.14])
        lean = r.normal(0, 0.16) + foot[0] * 0.9
        s.blades.append(np.r_[foot, unit(np.array([lean, 1, r.normal(0.1, 0.25)])), h * r.uniform(0.45, 1) * (1 - 0.35 * k), r.uniform(0.004, 0.0075), r.uniform(0.15, 1.1), r.random()])
    return s


def fallen(seed, size, age=0.5):
    """Uma folha só, para voar quando a muralha leva uma batida."""
    s = Sprig(seed)
    s.leaf(np.array([0, size * 0.45, 0]), np.array([0.1, -1, 0]), np.array([-0.2, 0.25, 1]), size, age)
    return s


def blossom(seed, size):
    s = Sprig(seed)
    s.flower([0, 0, 0], [-0.1, 0.2, 1], size)
    return s


SPRIGS = {
    **{f'pano{i}': mat(10 + i, 0.95, 0.9, 95) for i in range(5)},
    **{f'cacho{i}': strand(30 + i, l, t) for i, (l, t) in enumerate([(1.5, 6), (1.35, 4), (1.6, 3), (1.2, 7), (1.5, 2), (1.05, 3), (0.8, 2), (1.55, 5)])},
    **{f'ponta{i}': tip(50 + i, 0.6, 0.5) for i in range(4)},
    **{f'flor{i}': bloom(70 + i, n, s) for i, (n, s) in enumerate([(7, 0.13), (5, 0.11), (3, 0.08), (9, 0.16)])},
    **{f'capim{i}': tuft(90 + i, w, h, n) for i, (w, h, n) in enumerate([(0.5, 0.5, 190), (0.6, 0.38, 200), (0.4, 0.62, 130)])},
    **{f'solta{i}': fallen(110 + i, l, a) for i, (l, a) in enumerate([(0.14, 1), (0.12, 0), (0.13, 1)])},
    'solta3': blossom(120, 0.07),
}


def blade(leaf, a, b):
    """Pontos da folha no espaço do ramo: `a` é de lado, `b` do pé à ponta, em comprimentos de folha."""
    base, tip, normal, size, fold, curl = leaf[:3], leaf[3:6], leaf[6:9], leaf[9], leaf[11], leaf[12]
    right = np.cross(tip, normal)
    wave = 0.05 * np.sin(7 * b + 20 * leaf[13]) * np.abs(a)
    up = fold * np.abs(a) - curl * 0.45 * np.maximum(b, 0) ** 2 - 0.25 * a * a + wave
    return base + size * (a[..., None] * right + b[..., None] * tip + up[..., None] * normal)


def corners(kind):
    """Os quatro cantos da folha no arquivo: de onde até onde vai cada lado, em comprimentos de folha."""
    from PIL import Image
    from scipy import ndimage
    which, base, top = LEAVES[kind]
    mask = np.asarray(Image.open(SRC / f'LeafSet{which:03}' / f'LeafSet{which:03}_2K-JPG_Opacity.jpg').convert('L')) > 128
    base, top = np.array(base, float), np.array(top, float)
    lab, _ = ndimage.label(mask)
    x, y = (base + (top - base) * 0.4).astype(int)
    mine = np.argwhere(lab == lab[y, x])[:, ::-1]
    size = np.hypot(*(top - base))
    along = (top - base) / size
    side = np.array([-along[1], along[0]])
    q = np.stack([(mine - base) @ side, (mine - base) @ along], 1) / size
    return q.min(0) - 0.01, q.max(0) + 0.01, base, side * size, along * size, q


def structure():
    """O que terra-portal.py precisa: os ramos e uma folha de poucos lados de cada tipo."""
    from scipy.spatial import ConvexHull
    out = {}
    for k in range(len(LEAVES)):
        q = corners(k)[5]
        # O contorno em volta do meio da folha, com os recortes entre os lobos.
        ang, far = np.arctan2(q[:, 0], q[:, 1] - 0.4), np.hypot(q[:, 0], q[:, 1] - 0.4)
        edge = [far[np.abs((ang - t + np.pi) % (2 * np.pi) - np.pi) < 0.06].max() for t in np.linspace(-np.pi, np.pi, 12, endpoint=False)]
        t = np.linspace(-np.pi, np.pi, 12, endpoint=False)
        out[f'folha{k}'] = np.stack([np.sin(t) * edge, 0.4 + np.cos(t) * edge], 1)
    for name, s in SPRIGS.items():
        out[f'{name}.folhas'], out[f'{name}.flores'] = np.array(s.leaves), np.array(s.flowers).reshape(-1, 10)
    return out


def photograph(names, samples=64, scale=330):
    """Cada ramo sozinho, de frente, com o sol do jogo e um pouco da luz do céu e do campo. Um sol de força pi deixa a foto em refletância."""
    import bpy
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode, scene.render.threads = 'FIXED', 2
    c = scene.cycles
    c.samples, c.use_denoising, c.use_adaptive_sampling = samples, False, False
    c.max_bounces, c.diffuse_bounces, c.transmission_bounces, c.transparent_max_bounces = 6, 4, 4, 24
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'Raw'
    scene.render.image_settings.file_format, scene.render.image_settings.color_depth = 'OPEN_EXR', '32'

    world = bpy.data.worlds.new('ar')
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    # Céu azulado em cima, campo verde embaixo: a mesma proporção para o sol que o mundo usa.
    geo, sep, ramp = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeSeparateXYZ'), nt.nodes.new('ShaderNodeValToRGB')
    nt.links.new(geo.outputs['Incoming'], sep.inputs[0])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.45, 0.55
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (0.11, 0.15, 0.2, 1), (0.07, 0.09, 0.03, 1)
    half = nt.nodes.new('ShaderNodeMath')
    half.operation = 'MULTIPLY_ADD'
    half.inputs[1].default_value = half.inputs[2].default_value = 0.5
    # No espaço do Blender desta cena o alto do jogo é Y.
    nt.links.new(sep.outputs['Y'], half.inputs[0])
    nt.links.new(half.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], nt.nodes['Background'].inputs[0])

    lamp = bpy.data.objects.new('sol', bpy.data.lights.new('sol', 'SUN'))
    lamp.data.energy, lamp.data.angle = np.pi, np.radians(1.2)
    from mathutils import Vector
    lamp.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(lamp)
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    cam.data.type, cam.location = 'ORTHO', (0, 0, 20)
    scene.collection.objects.link(cam)
    scene.camera = cam

    skins = {w: leaf_skin(bpy, w) for w in (17, 29)}
    petal, stem, heart = petal_skin(bpy), flat_skin(bpy, 'talo', (0.055, 0.03, 0.014)), flat_skin(bpy, 'miolo', (0.5, 0.3, 0.03))
    grass = grass_skin(bpy)
    boxes = [corners(k) for k in range(len(LEAVES))]
    (WORK / 'ramos').mkdir(exist_ok=True)
    for name in names:
        s = SPRIGS[name]
        made = leaves_mesh(bpy, s, boxes, skins) + flowers_mesh(bpy, s, petal, heart) + stems_mesh(bpy, s, stem) + blades_mesh(bpy, s, grass)
        pts = np.concatenate([np.array([v.co for v in o.data.vertices]) for o in made if len(o.data.vertices)])
        lo, hi = pts[:, :2].min(0) - 0.01, pts[:, :2].max(0) + 0.01
        k = scale * (1.5 if name.startswith(('flor', 'solta')) else 1)
        w, h = np.ceil((hi - lo) * k).astype(int)
        scene.render.resolution_x, scene.render.resolution_y = int(w), int(h)
        cam.data.ortho_scale = float(max(w, h) / k)
        mid = lo + np.array([w, h]) / k / 2
        cam.location = (mid[0], mid[1], 20)
        scene.render.filepath = str(WORK / 'ramos' / f'{name}.exr')
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(scene.render.filepath)
        px = np.array(img.pixels[:], np.float32).reshape(h, w, 4)[::-1]
        np.save(WORK / 'ramos' / f'{name}.npy', px)
        (WORK / 'ramos' / f'{name}.txt').write_text(' '.join(map(str, (*lo, *(lo + np.array([w, h]) / k)))))
        bpy.data.images.remove(img)
        for o in made:
            bpy.data.objects.remove(o)
        print(name, w, h, flush=True)


def obj(bpy, name, verts, faces, mats, uv=None, slot=None, tone=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces])
    for m in mats:
        me.materials.append(m)
    loops = np.array([l.vertex_index for l in me.loops], int)
    if uv is not None:
        me.uv_layers.new(name='uv').data.foreach_set('uv', np.asarray(uv, np.float32)[loops].ravel())
    if tone is not None:
        me.attributes.new('tom', 'FLOAT', 'POINT').data.foreach_set('value', np.asarray(tone, np.float32))
    if slot is not None:
        me.polygons.foreach_set('material_index', np.asarray(slot, np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def blades_mesh(bpy, s, skin, n=8):
    if not s.blades:
        return []
    verts, faces, tone = [], [], []
    for foot, way, size, wide, bend, luck in ((b[:3], b[3:6], *b[6:]) for b in s.blades):
        k = np.linspace(0, 1, n)[:, None]
        out = unit(np.array([way[0], 0, way[2]]) + 1e-6)
        p = foot + way * size * k + (out * 0.55 - Y * 0.5) * bend * size * k**2.2
        across = unit(np.cross(way, out + Z * 0.8))
        side = across * wide * np.sqrt(1 - k**1.7)
        i = len(verts) * 2 * n + np.arange(n - 1) * 2
        verts.append(np.stack([p - side, p + side], 1).reshape(-1, 3))
        faces.append(np.stack([i, i + 1, i + 3, i + 2], 1))
        tone.append(np.repeat(luck * 0.75 + 0.25 * k[:, 0], 2))
    return [obj(bpy, 'capim', np.concatenate(verts), np.concatenate(faces), [skin], None, None, np.concatenate(tone))]


def leaves_mesh(bpy, s, boxes, skins, n=9):
    if not s.leaves:
        return []
    verts, faces, uv, slot, tone = [], [], [], [], []
    for leaf in s.leaves:
        lo, hi, base, side, along, _ = boxes[int(leaf[10])]
        a, b = np.meshgrid(np.linspace(lo[0], hi[0], n), np.linspace(lo[1], hi[1], n))
        px = base + a[..., None] * side + b[..., None] * along
        k = len(verts) * n * n
        verts.append(blade(leaf, a, b).reshape(-1, 3))
        uv.append(np.stack([px[..., 0] / 2048, 1 - px[..., 1] / 2048], -1).reshape(-1, 2))
        i = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)).ravel() + k
        faces.append(np.stack([i, i + 1, i + n + 1, i + n], 1))
        slot.append(np.full(len(i), int(leaf[10] >= 6)))
        tone.append(np.full(n * n, leaf[13]))
    return [obj(bpy, 'folhas', np.concatenate(verts), np.concatenate(faces), [skins[17], skins[29]], np.concatenate(uv), np.concatenate(slot), np.concatenate(tone))]


def stems_mesh(bpy, s, skin):
    if not s.stems:
        return []
    verts, faces = [], []
    for path, thick in s.stems:
        for p, q in zip(path[:-1], path[1:]):
            d = unit(q - p + 1e-9)
            e = unit(np.cross(d, [0.3, 0.2, 0.9]))
            f = np.cross(d, e)
            k = len(verts) * 8
            ring = [np.cos(t) * e + np.sin(t) * f for t in np.arange(4) * np.pi / 2]
            verts.append([p + r * thick for r in ring] + [q + r * thick for r in ring])
            faces += [[k + i, k + (i + 1) % 4, k + 4 + (i + 1) % 4, k + 4 + i] for i in range(4)]
    return [obj(bpy, 'talos', np.concatenate(verts), faces, [skin])]


def flowers_mesh(bpy, s, petal, heart, n=9):
    """Flor de cinco pétalas largas e crespas, com miolo amarelo."""
    if not s.flowers:
        return []
    verts, faces, uv, tone, hv, hf = [], [], [], [], [], []
    for f in s.flowers:
        at, normal, size, luck = f[:3], f[3:6], f[6], f[7:]
        e = unit(np.cross(normal, [0.1, 1, 0.2]))
        g = np.cross(normal, e)
        for i in range(5):
            t = 2 * np.pi * (i / 5 + luck[0])
            r, q = np.cos(t) * e + np.sin(t) * g, -np.sin(t) * e + np.cos(t) * g
            a, b = np.meshgrid(np.linspace(-1, 1, n), np.linspace(0, 1, n))
            wide = 0.62 * np.sqrt(np.clip(b * (1.25 - b * 0.55), 0, None)) * np.where(b > 0.8, np.sqrt(np.clip(1 - ((b - 0.8) / 0.24) ** 2, 0, 1)), 1)
            ruffle = (0.1 * np.sin(6 * a + 9 * luck[1] + i) + 0.06 * np.sin(13 * a + 5 * i)) * b ** 2
            cup = 0.5 * b - 0.55 * b * b + 0.12 * a * a * b + ruffle + 0.03 * i
            p = at + size * (b[..., None] * r + (a * wide)[..., None] * q + cup[..., None] * normal)
            k = len(verts) * n * n
            verts.append(p.reshape(-1, 3))
            uv.append(np.stack([a, b], -1).reshape(-1, 2))
            tone.append(np.full(n * n, luck[2]))
            j = (np.arange(n - 1)[:, None] * n + np.arange(n - 1)).ravel() + k
            faces.append(np.stack([j, j + 1, j + n + 1, j + n], 1))
        for m in range(14):
            d = unit(normal + 0.5 * np.random.default_rng(m).normal(0, 0.6, 3))
            c = at + normal * size * 0.05 + d * size * 0.3
            k = len(hv)
            hv += [c + 0.035 * size * v for v in (X, Y, Z, -X, -Y, -Z)]
            hf += [[k + i for i in t] for t in ((0, 1, 2), (1, 3, 2), (3, 4, 2), (4, 0, 2), (1, 0, 5), (3, 1, 5), (4, 3, 5), (0, 4, 5))]
    return [obj(bpy, 'petalas', np.concatenate(verts), np.concatenate(faces), [petal], np.concatenate(uv), None, np.concatenate(tone)), obj(bpy, 'miolos', hv, hf, [heart])]


def nodes(bpy, name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    new = lambda kind, **v: (lambda n: [setattr(n, k, x) for k, x in v.items()] and n or n)(nt.nodes.new('ShaderNode' + kind))
    return m, nt, new


def tissue(nt, new, color, glow, rough, amount, normal=None, alpha=None, shine=0.5):
    """Folha ou pétala: reflete de um lado, deixa passar luz para o outro e brilha um pouco."""
    front, back, mix, gloss, coat, fres, out = new('BsdfDiffuse'), new('BsdfTranslucent'), new('MixShader'), new('BsdfGlossy'), new('MixShader'), new('Fresnel'), new('OutputMaterial')
    L = nt.links.new
    L(color, front.inputs[0]); L(glow, back.inputs[0])
    mix.inputs[0].default_value = amount
    L(front.outputs[0], mix.inputs[1]); L(back.outputs[0], mix.inputs[2])
    gloss.inputs['Roughness'].default_value = rough
    fres.inputs[0].default_value = 1.42
    dim = new('Math', operation='MULTIPLY')
    dim.inputs[1].default_value = shine
    L(fres.outputs[0], dim.inputs[0]); L(dim.outputs[0], coat.inputs[0]); L(mix.outputs[0], coat.inputs[1]); L(gloss.outputs[0], coat.inputs[2])
    if normal:
        L(normal, front.inputs['Normal']); L(normal, gloss.inputs['Normal'])
    last = coat.outputs[0]
    if alpha:
        cut, clear = new('MixShader'), new('BsdfTransparent')
        L(alpha, cut.inputs[0]); L(clear.outputs[0], cut.inputs[1]); L(last, cut.inputs[2])
        last = cut.outputs[0]
    L(last, out.inputs[0])


def leaf_skin(bpy, which):
    m, nt, new = nodes(bpy, f'hera{which}')
    L = nt.links.new

    def tex(kind, data):
        n = new('TexImage')
        n.image = bpy.data.images.load(str(SRC / f'LeafSet{which:03}' / f'LeafSet{which:03}_2K-JPG_{kind}.jpg'))
        n.image.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
        return n.outputs[0]
    color, tom = tex('Color', False), new('Attribute', attribute_name='tom')
    # O exame foi fotografado com a cera brilhando: a folha madura de verdade é mais escura e mais verde.
    tone = new('MixRGB', blend_type='MULTIPLY')
    tone.inputs[0].default_value = 1
    tone.inputs[2].default_value = (0.25, 0.34, 0.14, 1) if which == 17 else (0.78, 0.6, 2.4, 1)
    L(color, tone.inputs[1])
    vary = new('HueSaturation')
    hue = new('MapRange')
    hue.inputs['From Min'].default_value, hue.inputs['From Max'].default_value = 0.8, 1.15
    hue.inputs['To Min'].default_value, hue.inputs['To Max'].default_value = 0.505, 0.455
    L(tom.outputs['Fac'], hue.inputs['Value']); L(hue.outputs[0], vary.inputs['Hue']); L(tom.outputs['Fac'], vary.inputs['Value']); L(tone.outputs[0], vary.inputs['Color'])
    glow = new('MixRGB', blend_type='MULTIPLY')
    glow.inputs[0].default_value = 1
    glow.inputs[2].default_value = (2.6, 2.3, 0.7, 1) if which == 17 else (1.5, 1.3, 0.6, 1)
    L(vary.outputs[0], glow.inputs[1])
    bump = new('NormalMap')
    bump.inputs['Strength'].default_value = 0.8
    L(tex('NormalGL', True), bump.inputs['Color'])
    tissue(nt, new, vary.outputs[0], glow.outputs[0], 0.38, 0.42, bump.outputs[0], tex('Opacity', True), 0.55)
    return m


def grass_skin(bpy):
    m, nt, new = nodes(bpy, 'capim')
    ramp, tom = new('ValToRGB'), new('Attribute', attribute_name='tom')
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.1, (0.09, 0.14, 0.025, 1)
    e[1].position, e[1].color = 1.0, (0.5, 0.42, 0.2, 1)
    e.new(0.7).color = (0.21, 0.25, 0.06, 1)
    nt.links.new(tom.outputs['Fac'], ramp.inputs[0])
    tissue(nt, new, ramp.outputs[0], ramp.outputs[0], 0.45, 0.4, shine=0.35)
    return m


def petal_skin(bpy):
    m, nt, new = nodes(bpy, 'petala')
    L = nt.links.new
    uv, sep, ramp, tom = new('UVMap'), new('SeparateXYZ'), new('ValToRGB'), new('Attribute', attribute_name='tom')
    L(uv.outputs[0], sep.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.05, (0.42, 0.01, 0.09, 1)
    e[1].position, e[1].color = 1.0, (0.82, 0.2, 0.37, 1)
    mid = e.new(0.35)
    mid.color = (0.68, 0.06, 0.2, 1)
    L(sep.outputs['Y'], ramp.inputs[0])
    vary = new('HueSaturation')
    L(ramp.outputs[0], vary.inputs['Color'])
    sat = new('MapRange')
    sat.inputs['To Min'].default_value, sat.inputs['To Max'].default_value = 1.1, 0.75
    L(tom.outputs['Fac'], sat.inputs['Value']); L(sat.outputs[0], vary.inputs['Saturation'])
    tissue(nt, new, vary.outputs[0], vary.outputs[0], 0.5, 0.4, shine=0.25)
    return m


def flat_skin(bpy, name, color):
    m, nt, new = nodes(bpy, name)
    d, out = new('BsdfDiffuse'), new('OutputMaterial')
    d.inputs[0].default_value = (*color, 1)
    nt.links.new(d.outputs[0], out.inputs[0])
    return m


if __name__ == '__main__':
    np.savez_compressed(WORK / 'ramos.npz', **structure())
    photograph(sys.argv[2:] or list(SPRIGS))
