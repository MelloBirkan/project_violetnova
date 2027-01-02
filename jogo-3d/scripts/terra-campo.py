"""
Assa o campo da Terra com o sol do jogo (CFG.sun): o capim, as flores, as árvores e a luz que passa entre as touceiras.
Cada folha de capim e cada flor é uma fita fina desenhada aqui e iluminada no Blender, com a luz que atravessa a folha.
As árvores e os arbustos são modelos livres da Poly Haven (CC0), fotografados debaixo do mesmo sol. Assim o chão, o que
nasce dele e os pedaços que voam têm a mesma cor e a mesma luz.

  python scripts/terra-campo.py <pasta de trabalho> capim folhas arvores pedacos campo

  capim    o ladrilho do chão: 16 x 16 m de capim visto de lado, deitado no plano
  folhas   os cartões em pé: touceiras, moitas, hastes secas, papoulas, margaridas, arbustos e pedras
  arvores  os grupos de árvores e as sebes das colinas
  pedacos  o que voa na batida: torrões, capim arrancado, folhas de hera, lascas e pó
  campo    o mapa do campo: onde o capim é alto, quanto sol chega entre as touceiras, o tom e as flores

Cada etapa guarda na pasta de trabalho o que assou, em luz linear (.npy), e da outra vez só exporta: apague o arquivo
para assar de novo. `capim` leva uns dez minutos, `folhas` e `arvores` uns cinco cada, com 2 núcleos.
Precisa de numpy, scipy, pillow, bpy (Blender) e, na primeira vez, de curl e internet para os modelos (uns 90 MB).
Se o sol do jogo mudar, é preciso assar tudo de novo.
"""
import json, math, re, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/mundos/terra'
WORK = Path(sys.argv[1])
cfg = re.search(r'sun: \{ azimuth: ([\d.]+), elevation: ([\d.]+)', (ROOT / 'src/config.ts').read_text())
AZ, EL = (math.radians(float(v)) for v in cfg.groups())
# Os eixos aqui são os do Blender: x = direita, y = para a frente (-z do jogo), z = para cima.
SUN = np.array([-math.sin(AZ) * math.cos(EL), math.cos(AZ) * math.cos(EL), math.sin(EL)])

# Metros até cada textura se repetir. Os mesmos números de src/worlds/terra/ground.ts.
TILE = 16.0
CLUMPS = 128.0
PATCHES = 216.0
# Cor média do capim em pleno sol, medida na imagem-alvo: o ladrilho e os cartões saem daqui com ela.
MEAN = np.array([.146, .149, .043])
# Tamanho de cada tipo de cartão, em metros. Os mesmos números do sorteio em src/worlds/terra/meadow.ts.
LOW, CLUMP, DRY, POPPY, DAISY, SHRUB = (.95, .475), (.95, .70), (.70, .70), (.72, .72), (.62, .62), (1.9, .95)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- plantas

# Refletância, em luz linear.
DEEP, MID, LIME = np.array([.050, .076, .014]), np.array([.112, .145, .026]), np.array([.215, .225, .042])
STRAW, RUST, BASE = np.array([.46, .37, .19]), np.array([.16, .085, .040]), np.array([.075, .072, .030])
# A folhagem cinzenta da papoula.
GREY = np.array([.085, .115, .050])
# As flores se viram um pouco para o sol.
SUNWARD = np.array([-.55, -.35, .75])
SOIL = [(.028, .019, .010), (.125, .082, .044)]
STONE = [(.11, .098, .078), (.30, .27, .22)]


class Mesh:
    """Junta pedaços: pontos, faces e, por ponto, a cor e quanto a luz atravessa."""

    def __init__(self):
        self.v, self.f, self.c, self.n = [], [], [], 0

    def add(self, v, f, c):
        self.v.append(np.asarray(v, 'f4').reshape(-1, 3))
        self.f.append(np.asarray(f, 'i4').reshape(-1, 3) + self.n)
        self.c.append(np.asarray(c, 'f4').reshape(-1, 4))
        self.n += len(self.v[-1])

    def done(self):
        return np.concatenate(self.v), np.concatenate(self.f), np.concatenate(self.c)

    def put(self, other, at):
        v, f, c = other.done()
        self.add(v + np.array(at, 'f4'), f, c)


def ribbons(rng, root, length, width, azim, lean, droop, color, tip, segs=6, kink=None, twist=.5, trans=.5, base=BASE, basemix=.5):
    """Folhas: cada uma sai do pé, sobe e dobra pela ponta. Tudo em vetores, uma linha por folha."""
    n = len(root)
    s = np.linspace(0, 1, segs + 1)[None, :]
    tilt = lean[:, None] + droop[:, None] * s ** 1.6
    if kink is not None:
        # Folha quebrada: dobra de uma vez.
        at, how = kink
        tilt = tilt + how[:, None] * smooth(at[:, None] - .06, at[:, None] + .06, s)
    tilt = np.minimum(tilt, 2.6)
    turn = azim[:, None] + rng.normal(0, twist, n)[:, None] * s
    step = length[:, None] / segs
    dirs = np.stack([np.sin(tilt) * np.cos(turn), np.sin(tilt) * np.sin(turn), np.cos(tilt)], -1)
    mid = (dirs[:, :-1] + dirs[:, 1:]) / 2
    pos = np.concatenate([np.zeros((n, 1, 3)), np.cumsum(mid * step[..., None], 1)], 1) + root[:, None, :]
    pos[..., 2] = np.maximum(pos[..., 2], .004 + .01 * s)
    # A fita fica de lado para a direção em que dobra, com uma torção.
    roll = rng.uniform(-.6, .6, n)[:, None] + rng.normal(0, .9, n)[:, None] * s
    side = np.stack([-np.sin(turn), np.cos(turn), np.zeros_like(turn)], -1)
    up = np.cross(dirs, side)
    side = side * np.cos(roll)[..., None] + up * np.sin(roll)[..., None]
    w = width[:, None] * np.minimum(1, .45 + 3 * s) * (1 - s ** 2.6) ** .9
    a, b = pos - side * w[..., None] / 2, pos + side * w[..., None] / 2
    v = np.stack([a, b], 2).reshape(n, -1, 3)
    q = np.arange(segs)[:, None] * 2
    f = np.concatenate([np.c_[q, q + 1, q + 2], np.c_[q + 1, q + 3, q + 2]])
    f = f[None] + (np.arange(n) * 2 * (segs + 1))[:, None, None]
    # A ponta é mais clara e seca; o pé, escuro.
    t = s[..., None]
    c = color[:, None, :] * (1 - t) + color[:, None, :] * 1.15 * t
    k = (tip[:, None] * smooth(.45, 1, s))[..., None]
    c = c * (1 - k) + STRAW * k
    k = (basemix * (1 - smooth(0, .35, s)))[..., None]
    c = c * (1 - k) + np.asarray(base) * k
    c = np.concatenate([c, np.full(c.shape[:2] + (1,), trans)], -1)
    return v, f, np.repeat(c[:, :, None, :], 2, 2).reshape(n, -1, 4)


def tones(rng, n, lush, dry):
    """Tom de cada folha: do verde fundo ao verde-limão, e algumas secas."""
    k = np.clip(rng.normal(.5 - .35 * (lush - .5), .26, n), 0, 1)[:, None]
    c = np.where(k < .5, DEEP + (MID - DEEP) * k * 2, MID + (LIME - MID) * (k * 2 - 1))
    d = rng.random(n) < dry
    m = rng.uniform(.5, 1, n)[:, None]
    c = np.where(d[:, None], c * (1 - m) + STRAW * rng.uniform(.55, 1.1, n)[:, None] * m, c)
    return c * rng.uniform(.8, 1.25, n)[:, None]


def grass(m, rng, xy, height, lush=.5, dry=.08, width=(.0025, .0045), lean=.35, droop=(.3, 1.7), tip=.35, segs=6, windward=None):
    """Capim solto. `windward`: para onde o vento o empurra, e que parte dele obedece."""
    n = len(xy)
    length = np.asarray(height) * rng.uniform(.6, 1.35, n)
    az = rng.uniform(0, 2 * math.pi, n)
    if windward is not None:
        az = np.where(rng.random(n) < windward[1], rng.normal(windward[0], .8, n), az)
    le, dr = np.abs(rng.normal(0, lean, n)), rng.uniform(*droop, n)
    kink = (rng.uniform(.35, .8, n), np.where(rng.random(n) < .14, rng.uniform(.7, 1.9, n), 0))
    wide = rng.uniform(*width, n) * (.7 + .6 * np.minimum(length / .3, 1.5))
    m.add(*ribbons(rng, np.c_[xy, np.zeros(n)], length, wide, az, le, dr, tones(rng, n, lush, dry), rng.uniform(0, tip, n) * (rng.random(n) < .7), segs, kink))


def stalks(m, rng, xy, height):
    """Hastes secas com espiga: o capim que já floresceu."""
    seg = 9
    for (x, y), h in zip(xy, np.broadcast_to(height, len(xy))):
        az, le, dr = rng.uniform(0, 2 * math.pi), abs(rng.normal(0, .16)), rng.uniform(.15, .8)
        tone = STRAW * rng.uniform(.5, 1) * .65 + LIME * .35 if rng.random() < .75 else RUST * 1.6
        s = np.linspace(0, 1, seg + 1)
        tilt = le + dr * s ** 2
        p = curve(x, y, h, az, tilt)
        m.add(*ribbons(rng, np.array([[x, y, 0]]), np.array([h]), np.array([.0022]), np.array([az]), np.array([le]), np.array([dr]), tone[None], np.zeros(1), seg, None, 0, .2))
        # Grãos finos dos dois lados do fim da haste.
        k = int(rng.integers(26, 46))
        at = rng.uniform(.74, 1, k)
        q = np.stack([np.interp(at, s, p[:, i]) for i in range(3)], -1)
        m.add(*ribbons(rng, q, rng.uniform(.012, .030, k) * (1.6 - at), rng.uniform(.0022, .0040, k), rng.uniform(0, 2 * math.pi, k),
                       rng.uniform(.25, .9, k) + np.interp(at, s, tilt) * .6, np.full(k, .3), np.tile(tone * rng.uniform(.8, 1.35), (k, 1)), np.zeros(k), 2, None, .1, .35, basemix=0))


def curve(x, y, h, az, tilt):
    """Os pontos de uma haste que se inclina de `tilt` em `tilt`."""
    d = np.stack([np.sin(tilt) * math.cos(az), np.sin(tilt) * math.sin(az), np.cos(tilt)], -1)
    return np.concatenate([[[0, 0, 0]], np.cumsum((d[1:] + d[:-1]) / 2 * h / (len(tilt) - 1), 0)]) + [x, y, 0]


def leafy(m, rng, xy, size, color, n=9, aspect=.34):
    """Plantas de folha larga no meio do capim: tanchagem, azedinha, trevo."""
    for (x, y), r in zip(xy, np.broadcast_to(size, len(xy))):
        k = int(rng.integers(max(4, n - 3), n + 4))
        length, az = r * rng.uniform(.6, 1.1, k), rng.uniform(0, 2 * math.pi, k)
        root = np.tile([[x, y, .005]], (k, 1)) + np.c_[rng.normal(0, r * .06, (k, 2)), np.zeros(k)]
        m.add(*ribbons(rng, root, length, length * aspect * rng.uniform(.7, 1.2, k), az, rng.uniform(.25, 1, k) * .925, rng.uniform(.4, 1.2, k),
                       np.tile(color, (k, 1)) * rng.uniform(.75, 1.3, (k, 1)), rng.uniform(0, .25, k), 5, None, .3, .35, basemix=.3))


def stem(m, rng, x, y, h, color, width=.003):
    """Haste de flor. Devolve a ponta e para onde ela aponta."""
    az, le, dr = rng.uniform(0, 2 * math.pi), abs(rng.normal(0, .12)), rng.uniform(0, .55)
    tilt = le + dr * np.linspace(0, 1, 9) ** 1.6
    p = curve(x, y, h, az, tilt)
    q = np.arange(8)[:, None] * 2
    # Duas fitas cruzadas: a haste tem corpo de qualquer lado.
    for turn in (0, 1.57):
        side = np.array([-math.sin(az + turn), math.cos(az + turn), 0]) * width / 2
        v = np.stack([p - side, p + side], 1).reshape(-1, 3)
        m.add(v, np.concatenate([np.c_[q, q + 1, q + 2], np.c_[q + 1, q + 3, q + 2]]), np.tile([*color, .15], (len(v), 1)))
    return p[-1], np.array([math.sin(tilt[-1]) * math.cos(az), math.sin(tilt[-1]) * math.sin(az), math.cos(tilt[-1])])


def frame(axis):
    a = axis / np.linalg.norm(axis)
    u = np.cross(a, [.3, .9, .1])
    u /= np.linalg.norm(u)
    return u, np.cross(a, u), a


def petal(m, origin, axes, turn, length, width, cup, ruffle, color, rng, rows, cols, trans, edge=None):
    """Uma pétala: nasce no miolo, abre, e a beirada ondula."""
    u, v, a = axes
    s, t = np.linspace(0, 1, rows)[:, None], np.linspace(-1, 1, cols)[None, :]
    w = width * np.sin(np.clip(.16 + .80 * s ** .75, 0, 1) * math.pi * .62) ** 1.1 * (1 - .35 * np.maximum(0, s - .72) / .28 * np.abs(t) ** 2)
    phase = rng.uniform(0, 6.28, 3)
    wave = ruffle * length * s ** 2 * (np.sin(t * 5.2 + phase[0]) * .6 + np.sin(t * 9.5 + phase[1]) * .35)
    out, lift = length * s * (1 - .10 * t ** 2), cup * length * s ** 1.5 * (1 + .5 * t ** 2) + wave
    x, y = np.cos(turn) * out - np.sin(turn) * w * t, np.sin(turn) * out + np.cos(turn) * w * t
    p = origin + x[..., None] * u + y[..., None] * v + lift[..., None] * a
    i = (np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)[None]).ravel()
    c = np.broadcast_to(np.asarray(color, float), (rows, cols, 3)).copy()
    if edge is not None:
        c = c + (np.asarray(edge) - c) * smooth(.35, 0, np.broadcast_to(s, (rows, cols)))[..., None]
    m.add(p, np.concatenate([np.c_[i, i + 1, i + cols], np.c_[i + 1, i + cols + 1, i + cols]]), np.concatenate([c, np.full((rows, cols, 1), trans)], -1))


def ball(m, center, r, axis, color, squash=1.0):
    u, v, a = frame(np.asarray(axis, float))
    n, k = 8, 5
    th, ph = np.linspace(0, math.pi, k)[:, None], np.linspace(0, 2 * math.pi, n, endpoint=False)[None]
    p = center + r * ((np.sin(th) * np.cos(ph))[..., None] * u + (np.sin(th) * np.sin(ph))[..., None] * v + squash * (np.cos(th) * np.ones_like(ph))[..., None] * a)
    i = (np.arange(k - 1)[:, None] * n + np.arange(n)[None]).ravel()
    j = (np.arange(k - 1)[:, None] * n + (np.arange(n)[None] + 1) % n).ravel()
    m.add(p, np.concatenate([np.c_[i, j, i + n], np.c_[j, j + n, i + n]]), np.tile([*color, 0], (k * n, 1)))


def poppy(m, rng, x, y, h, r):
    """Papoula: quatro pétalas amassadas, miolo preto, haste fina."""
    top, d = stem(m, rng, x, y, h, GREY * .9, .0035)
    axes = frame(d * .6 + SUNWARD * rng.uniform(.25, .9) + rng.normal(0, .22, 3))
    red = np.array([.40, .013, .006]) * rng.uniform(.8, 1.15)
    a0, cup = rng.uniform(0, 6.28), rng.uniform(.30, .75)
    for i, (k, s) in enumerate([(0, 1), (2, 1), (1, .92), (3, .92)]):
        petal(m, top + axes[2] * .002 * i, axes, a0 + k * math.pi / 2 + rng.normal(0, .1), r * s, r * .98, cup * rng.uniform(.85, 1.15), .085,
              red * rng.uniform(.85, 1.1), rng, 8, 9, .5, edge=(.03, .004, .006))
    ball(m, top + axes[2] * r * .10, r * .15, axes[2], (.06, .09, .03), 1.1)
    for a in np.linspace(0, 6.28, 14, endpoint=False):
        ball(m, top + (axes[0] * math.cos(a) + axes[1] * math.sin(a)) * r * .24 + axes[2] * r * .13, r * .045, axes[2], (.012, .010, .016))


def daisy(m, rng, x, y, h, r, rays=17):
    top, d = stem(m, rng, x, y, h, MID * .9, .0028)
    axes = frame(d * .7 + SUNWARD * rng.uniform(.2, .9) + rng.normal(0, .2, 3))
    cup = rng.uniform(-.12, .22)
    for i in range(rays):
        petal(m, top + axes[2] * .001 * (i % 2), axes, i * 2 * math.pi / rays + rng.normal(0, .06), r * rng.uniform(.9, 1.05), r * .17, cup + rng.normal(0, .05), 0,
              (.74, .74, .70), rng, 4, 3, .3)
    ball(m, top + axes[2] * r * .04, r * .30, axes[2], (.72, .42, .02), .55)


def tuft(m, rng, n, sx, sy, high, lush, dry, splay, width=(.0035, .0055), droop=(.3, 1.6), segs=7, tip=.4):
    """Touceira: as folhas do meio sobem mais e as da beirada abrem para fora."""
    p = np.c_[np.clip(rng.normal(0, sx, n), -2.1 * sx, 2.1 * sx), np.clip(rng.normal(0, sy, n), -2 * sy, 2 * sy)]
    e = np.exp(-(p[:, 0] / (1.5 * sx)) ** 2 - (p[:, 1] / (1.8 * sy)) ** 2)
    length = high * (.35 + .65 * e) * rng.uniform(.55, 1.25, n)
    az = np.arctan2(p[:, 1], p[:, 0]) + rng.normal(0, 1.1, n)
    le = np.abs(rng.normal(0, .22, n)) + splay * np.hypot(p[:, 0] / sx, p[:, 1] / sy) * .16
    kink = (rng.uniform(.35, .8, n), np.where(rng.random(n) < .12, rng.uniform(.7, 1.8, n), 0))
    m.add(*ribbons(rng, np.c_[p, np.zeros(n)], length, rng.uniform(*width, n), az, le, rng.uniform(*droop, n), tones(rng, n, lush, dry), rng.uniform(0, tip, n) * (rng.random(n) < .7), segs, kink))


def rock(rng, r, rough, cuts, colors, flat):
    """Pedra lascada, ou torrão: bola cortada por planos e comida por ruído."""
    import bmesh, bpy, mathutils.noise as no
    me, b = bpy.data.meshes.new('pedra'), bmesh.new()
    bmesh.ops.create_icosphere(b, subdivisions=5, radius=1)
    b.to_mesh(me)
    b.free()
    v = np.array([p.co for p in me.vertices])
    me.calc_loop_triangles()
    f = np.array([t.vertices for t in me.loop_triangles])
    for _ in range(cuts):
        n = rng.normal(0, 1, 3)
        n /= np.linalg.norm(n)
        h = rng.uniform(.38, .72)
        v = v - np.maximum(0, v @ n - h)[:, None] * n
    o = rng.uniform(0, 50, 3)
    k = np.array([no.fractal((p * 1.7 + o).tolist(), .6, 2.1, 6) for p in v])
    g = np.array([no.fractal((p * 6 + o).tolist(), .5, 2.2, 5) for p in v])
    v = v * (1 + rough * k + rough * .35 * g)[:, None] * [1, 1, flat] * r
    t = np.clip(.5 + .7 * g + .3 * k, 0, 1)[:, None]
    return v, f, np.c_[np.array(colors[0]) * (1 - t) + np.array(colors[1]) * t, np.zeros(len(v))]


# ---------------------------------------------------------------- estúdio

def studio():
    """O sol e o céu do jogo, sem curva de filme: a foto sai em luz linear."""
    import bpy
    import addon_utils
    from mathutils import Vector
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon_utils.enable('cycles')
    sc = bpy.context.scene
    sc.render.engine, sc.render.threads_mode, sc.render.threads = 'CYCLES', 'FIXED', 2
    c = sc.cycles
    c.max_bounces, c.diffuse_bounces, c.glossy_bounces, c.transmission_bounces, c.transparent_max_bounces = 6, 4, 2, 4, 8
    c.use_adaptive_sampling, c.adaptive_threshold, c.use_denoising, c.sample_clamp_indirect = True, .02, False, 4
    c.caustics_reflective = c.caustics_refractive = False
    sc.view_settings.view_transform = 'Raw'
    light = bpy.data.lights.new('sol', 'SUN')
    light.energy, light.angle, light.color = 7, math.radians(.53), (1, .87, .68)
    o = bpy.data.objects.new('sol', light)
    o.rotation_euler = Vector(SUN).to_track_quat('Z', 'Y').to_euler()
    sc.collection.objects.link(o)
    # Mais claro e mais quente junto do horizonte, azul no alto.
    world = sc.world = bpy.data.worlds.new('ceu')
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes['Background']
    bg.inputs[1].default_value = .5
    at, split, ramp = (nt.nodes.new(n) for n in ('ShaderNodeTexCoord', 'ShaderNodeSeparateXYZ', 'ShaderNodeValToRGB'))
    for a, b in [(at.outputs['Generated'], split.inputs[0]), (split.outputs['Z'], ramp.inputs[0]), (ramp.outputs[0], bg.inputs[0])]:
        nt.links.new(a, b)
    low, high = ramp.color_ramp.elements
    low.position, low.color, high.position, high.color = 0, (1, .98, .95, 1), .55, (.46, .64, 1, 1)
    ramp.color_ramp.elements.new(.16).color = (.66, .80, 1, 1)
    return sc


def green(gloss=.42, shine=.45):
    """Folha: um lado reflete, o outro deixa passar a luz, que sai mais amarela e mais viva."""
    import bpy
    m = bpy.data.materials.new('folha')
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = lambda kind: nt.nodes.new('ShaderNode' + kind), nt.links.new
    color, diffuse, through, glossy, warm = N('Attribute'), N('BsdfDiffuse'), N('BsdfTranslucent'), N('BsdfGlossy'), N('Mix')
    color.attribute_name = 'cor'
    glossy.inputs['Roughness'].default_value = gloss
    warm.data_type, warm.blend_type = 'RGBA', 'MULTIPLY'
    warm.inputs[0].default_value, warm.inputs[7].default_value = 1, (1.7, 1.55, .6, 1)
    leaf, fresnel, k, shiny, out = N('MixShader'), N('Fresnel'), N('Math'), N('MixShader'), N('OutputMaterial')
    fresnel.inputs[0].default_value = 1.35
    k.operation, k.inputs[1].default_value = 'MULTIPLY', shine
    for a, b in [(color.outputs['Color'], diffuse.inputs[0]), (color.outputs['Color'], warm.inputs[6]), (warm.outputs[2], through.inputs[0]),
                 (color.outputs['Alpha'], leaf.inputs[0]), (diffuse.outputs[0], leaf.inputs[1]), (through.outputs[0], leaf.inputs[2]),
                 (fresnel.outputs[0], k.inputs[0]), (k.outputs[0], shiny.inputs[0]), (leaf.outputs[0], shiny.inputs[1]),
                 (glossy.outputs[0], shiny.inputs[2]), (shiny.outputs[0], out.inputs[0])]:
        L(a, b)
    return m


def solid(data, material):
    """Uma malha do Blender com a cor por ponto."""
    import bpy
    v, f, c = data
    me = bpy.data.meshes.new('planta')
    me.vertices.add(len(v))
    me.vertices.foreach_set('co', v.ravel())
    me.loops.add(f.size)
    me.loops.foreach_set('vertex_index', f.ravel())
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.arange(0, f.size, 3, dtype='i4'))
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))
    me.attributes.new('cor', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', c.ravel())
    me.update()
    me.materials.append(material)
    return me


def put(sc, me, loc=(0, 0, 0), turn=0.0, seen=True):
    import bpy
    o = bpy.data.objects.new(me.name, me)
    o.location, o.rotation_euler[2], o.visible_camera = loc, turn, seen
    sc.collection.objects.link(o)
    return o


def floor(sc, size, seen=True):
    """Terra escura por baixo de tudo."""
    import bpy
    m = bpy.data.materials.new('terra')
    m.use_nodes = True
    nt = m.node_tree
    p, noise, ramp = nt.nodes['Principled BSDF'], nt.nodes.new('ShaderNodeTexNoise'), nt.nodes.new('ShaderNodeValToRGB')
    p.inputs['Roughness'].default_value = 1
    noise.inputs['Scale'].default_value, noise.inputs['Detail'].default_value = 9, 6
    nt.links.new(noise.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], p.inputs['Base Color'])
    ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = (.020, .018, .008, 1), (.085, .066, .034, 1)
    g = bpy.data.meshes.new('chao')
    g.from_pydata([(-size, -size, 0), (size, -size, 0), (size, size, 0), (-size, size, 0)], [], [(0, 1, 2, 3)])
    g.materials.append(m)
    put(sc, g, seen=seen)


def camera(sc, pitch, width):
    import bpy
    c = bpy.data.cameras.new('camera')
    o = bpy.data.objects.new('camera', c)
    sc.collection.objects.link(o)
    sc.camera = o
    o.rotation_euler, c.type, c.ortho_scale, c.clip_end = (math.radians(90 - pitch), 0, 0), 'ORTHO', width, 500
    return o


def shoot(sc, width, height, samples, alpha, region=None):
    """Altura x largura x 4, linha 0 em cima. `region`: só este pedaço (x0, x1, y0, y1, de 0 a 1, y para cima)."""
    import bpy
    r = sc.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
    r.film_transparent, sc.cycles.samples = alpha, samples
    if region:
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = region
    image = r.image_settings
    image.file_format, image.color_depth, image.color_mode, image.exr_codec = 'OPEN_EXR', '32', 'RGBA', 'NONE'
    with tempfile.TemporaryDirectory() as tmp:
        r.filepath = str(Path(tmp, 'foto.exr'))
        bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(r.filepath)
        w, h = im.size
        a = np.empty(w * h * 4, 'f4')
        im.pixels.foreach_get(a)
        bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[::-1].copy()


def stretch(sc, x, y):
    """Metros por ponto em x e em y: a câmera estica a foto para encher o arquivo."""
    sc.render.pixel_aspect_x, sc.render.pixel_aspect_y = max(1, x / y), max(1, y / x)


# ---------------------------------------------------------------- o que se assa

def bake_grass(width=2048, height=1024, samples=14):
    """Ladrilho do chão: quadrados de 2 m de capim, visto de lado e deitado no plano. Emenda em x e em z."""
    size, dip, kinds = 2.0, math.radians(42), 6
    sc, mat = studio(), green()
    sc.cycles.adaptive_threshold = .03
    rng = np.random.default_rng(11)

    def patch(seed):
        rng, m, area, wind = np.random.default_rng(seed), Mesh(), size * size, (.6, .15)
        xy = lambda n: rng.uniform(0, size, (int(n), 2))
        grass(m, rng, xy(3200 * area), .10, .45, .07, (.0035, .0055), segs=4, droop=(.4, 1.8), windward=wind)
        grass(m, rng, xy(700 * area), .19, .5, .10, (.0035, .0055), windward=wind)
        for _ in range(rng.integers(6, 11)):
            c, r = rng.uniform(0, size, 2), rng.uniform(.06, .16)
            k = int(900 * r * r * math.pi * 6)
            p = c + rng.normal(0, r * .55, (k, 2))
            h = rng.uniform(.16, .27) * np.exp(-((p - c) ** 2).sum(1) / (2 * (r * .9) ** 2)) + .08
            grass(m, rng, p, h, rng.uniform(.3, .9), rng.uniform(.02, .14), (.0035, .006), .3, (.3, 1.5), windward=wind)
        # Palha velha deitada: é o que se vê entre uma touceira e outra.
        grass(m, rng, xy(420 * area), .10, .2, .75, (.003, .005), 1.25, (.2, .6), segs=4)
        stalks(m, rng, xy(3 * area), rng.uniform(.2, .34, int(3 * area)))
        leafy(m, rng, xy(6 * area), rng.uniform(.04, .09, int(6 * area)), MID * 1.1)
        for _ in range(rng.integers(0, 3)):
            leafy(m, rng, rng.uniform(0, size, 2) + rng.normal(0, .13, (90, 2)), .045, DEEP * 1.5 + MID * .3, 5, .6)
        return m.done()

    patches = [solid(patch(i), mat) for i in range(kinds)]
    n = int(TILE / size)
    pick, turn = rng.integers(kinds, size=(n, n)), rng.integers(4, size=(n, n))
    for i in range(1, n):
        for j in range(n):
            if pick[i, j] == pick[i - 1, j]:
                pick[i, j] = (pick[i, j] + 1 + rng.integers(kinds - 1)) % kinds
    # Uma volta a mais em toda a beirada: o que passa de um lado entra pelo outro.
    for i in range(-1, n + 1):
        for j in range(-1, n + 1):
            k = int(turn[i % n, j % n])
            put(sc, patches[pick[i % n, j % n]], ((i + (k in (1, 2))) * size, (j + (k in (2, 3))) * size, 0), k * math.pi / 2)
    floor(sc, 40)
    camera(sc, math.degrees(dip), TILE).location = (TILE / 2, TILE / 2 - math.cos(dip) * 20, math.sin(dip) * 20)
    stretch(sc, TILE / width, TILE * math.sin(dip) / height)
    # Em faixas: gasta menos memória.
    bands = [(b * height // 8, (b + 1) * height // 8) for b in range(8)]
    return np.concatenate([shoot(sc, width, height, samples, False, (0, 1, 1 - hi / height, 1 - lo / height))[:hi - lo, :, :3] for lo, hi in bands])


def low(k, rng, m):
    """Um pedaço de campo: touceiras soltas, umas atrás das outras, com o chão aparecendo no meio. Nunca uma fileira."""
    tall, dry, lush = [.15, .20, .25, .31][k % 4], [.04, .10, .20, .07, .03, .14, .09, .30][k * 3 % 8], [.35, .75, .5, .9][(k // 4 + k) % 4]
    if k % 8 != 5:
        for _ in range(int(rng.integers(3, 7))):
            x, y = rng.uniform(-.33, .33), rng.uniform(-.22, .24)
            big = (1 - .55 * (x / .36) ** 2) * rng.uniform(.55, 1.5)
            t = Mesh()
            tuft(t, rng, int(rng.integers(70, 150) * big), rng.uniform(.03, .075), .045, tall * big, np.clip(lush + rng.normal(0, .3), .05, 1.1), dry * rng.uniform(.2, 2), 1.6, (.0045, .008), (.3, 1.9))
            m.put(t, (x, y, 0))
    # Folhas soltas em volta: rareiam para as beiradas e escondem o pé das touceiras.
    n = [90, 130, 110, 150][k % 4]
    p = np.c_[np.clip(rng.normal(0, .19, n), -.42, .42), rng.uniform(-.27, .20, n)]
    grass(m, rng, p, tall * .62, lush, dry, (.0045, .0075), .45, (.3, 2), .5)
    if k % 8 == 5:
        # Só folhas compridas, uma a uma.
        p = np.c_[np.clip(rng.normal(0, .17, 70), -.38, .38), rng.uniform(-.24, .2, 70)]
        grass(m, rng, p, rng.uniform(.18, .40, 70), .45, .18, (.005, .009), .35, (.3, 1.7), .7, 9)
    if k % 8 == 1:
        q = int(rng.integers(2, 6))
        stalks(m, rng, np.c_[rng.uniform(-.3, .3, q), rng.uniform(-.1, .1, q)], rng.uniform(.26, .42, q))
    if k % 8 == 3:
        leafy(m, rng, np.c_[rng.uniform(-.3, .3, 6), rng.uniform(-.2, .1, 6)], rng.uniform(.06, .12, 6), MID * 1.15)
    if k % 8 == 6:
        # Trevo e ranúnculo: pontos miúdos de cor.
        for _ in range(8):
            x, y = rng.uniform(-.34, .34), rng.uniform(-.15, .15)
            top, _d = stem(m, rng, x, y, rng.uniform(.16, .32), MID)
            ball(m, top, .010, [0, 0, 1], (.72, .52, .03) if k % 16 == 6 else (.62, .50, .52), .8)


def clump(k, rng, m):
    """Moita: touceiras altas e escuras encostadas, o pé fechado na sombra e folhas compridas por cima."""
    for x in np.linspace(-.25, .25, int(rng.integers(4, 7))):
        x, y = x + rng.normal(0, .04), rng.uniform(-.14, .14)
        h = rng.uniform(.24, .52) * (1 - .9 * abs(x / .4) ** 3)
        t = Mesh()
        tuft(t, rng, int(rng.integers(170, 300)), rng.uniform(.045, .08), .06, h, rng.uniform(.6, 1.2), rng.uniform(.01, .10), 1.7, (.0045, .009), (.3, 1.6), 8, .35)
        m.put(t, (x, y, 0))
    grass(m, rng, np.c_[np.clip(rng.normal(0, .20, 200), -.42, .42), rng.uniform(-.24, .12, 200)], .17, .8, .1, (.0045, .008), .5, (.3, 2))
    grass(m, rng, np.c_[rng.normal(0, .14, 26), rng.normal(0, .07, 26)], rng.uniform(.40, .62, 26), .3, .25, (.005, .008), .3, (.3, 1.5), .8, 10)
    if k in (1, 4):
        stalks(m, rng, rng.normal(0, .10, (4, 2)), rng.uniform(.45, .60, 4))


def dry(k, rng, m):
    tuft(m, rng, 300, .15, .09, .24, .3, .3, 1.2)
    stalks(m, rng, rng.normal(0, .13, (11, 2)) * [1, .5], rng.uniform(.36, .62, 11))


def poppies(k, rng, m):
    flowers = Mesh()
    tuft(m, rng, 300, .17, .10, .22, .6, .08, 1.3)
    # Folhagem cinzenta e miúda, mais alta que o capim.
    for _ in range(7):
        x, y = rng.normal(0, .13), rng.normal(0, .07)
        top, _d = stem(m, rng, x, y, rng.uniform(.16, .34), GREY, .004)
        at = rng.uniform(.1, 1, 26)
        m.add(*ribbons(rng, np.c_[x + (top[0] - x) * at, y + (top[1] - y) * at, top[2] * at], rng.uniform(.03, .085, 26), rng.uniform(.005, .010, 26), rng.uniform(0, 6.28, 26),
                       rng.uniform(.5, 1.2, 26), rng.uniform(.2, .9, 26), np.tile(GREY, (26, 1)) * rng.uniform(.7, 1.4, (26, 1)), np.zeros(26), 4, None, .5, .35, basemix=0))
    n = [5, 3, 6, 4][k]
    for x, h in zip(np.linspace(-.24, .24, n) + rng.normal(0, .03, n), rng.permutation(np.linspace(.34, .60, n))):
        poppy(flowers, rng, x * .8, rng.uniform(-.06, .06), h, rng.uniform(.038, .048))
    for _ in range(3):
        top, _d = stem(m, rng, rng.uniform(-.2, .2), rng.uniform(-.06, .06), rng.uniform(.3, .5), GREY * .9)
        ball(m, top + [.006, 0, -.008], .010, [.3, .1, 1], GREY * 1.1, 1.8)
    return flowers


def daisies(k, rng, m):
    flowers = Mesh()
    tuft(m, rng, 300, .16, .10, .20, .6, .08, 1.3)
    leafy(m, rng, rng.normal(0, .10, (5, 2)) * [1, .5], rng.uniform(.06, .11, 5), MID)
    n = [9, 6, 11, 7][k]
    for x, h in zip(np.linspace(-.22, .22, n) + rng.normal(0, .02, n), rng.permutation(np.linspace(.22, .50, n))):
        daisy(flowers, rng, x * .85, rng.uniform(-.06, .06), h, rng.uniform(.027, .036))
    return flowers


def skirt(m, rng, wide, near, n=420):
    """Capim alto encostado no pé do arbusto e da pedra."""
    p = np.c_[np.clip(rng.normal(0, wide * .55, n), -.88, .88), rng.uniform(near - .16, near + .10, n)]
    grass(m, rng, p, rng.uniform(.14, .30, n) * (1 - .5 * (np.abs(p[:, 0]) / .9) ** 2), .6, .12, (.007, .012), .35)


def boulder(k, rng, m):
    """Pedra meio enterrada, com musgo por cima."""
    v, f, c = rock(rng, .52, .15, 9, STONE, .62)
    v = v - [0, 0, v[:, 2].min() + .24]
    moss = .6 * np.clip((v[:, 2] - .18) * 4, 0, 1) * (.5 + .5 * np.sin(v[:, 0] * 19 + np.sin(v[:, 1] * 23) * 2))
    c[:, :3] = c[:, :3] * .62 * (1 - moss[:, None]) + np.array([.06, .075, .02]) * moss[:, None]
    m.add(v, f, c)
    skirt(m, rng, .62, -.36, 380)
    skirt(m, rng, .60, .30, 160)


# A folha de cartões: 8 colunas; quatro linhas baixas (1/8 da altura) e duas altas (1/4). A mesma ordem de src/worlds/terra/meadow.ts.
# [o que é, tamanho, quantos, semente, primeira coluna, linha]
SHEET = [(low, LOW, 24, 100, 0, 0), (boulder, SHRUB, 2, 640, 6, 3),
         (clump, CLUMP, 6, 200, 0, 4), (dry, DRY, 2, 300, 6, 4), (poppies, POPPY, 4, 400, 0, 5), (daisies, DAISY, 4, 500, 4, 5)]


def bake_sheet(px=256, samples=28):
    """Cada planta fotografada sozinha, no meio de um campo que só faz sombra, com a câmera um pouco acima dela."""
    dip = math.radians(17)
    sc, mat, flower = studio(), green(), green(.6, .12)
    rng = np.random.default_rng(3)
    xy = rng.uniform(-1.3, 1.3, (9000, 2))
    around = Mesh()
    grass(around, rng, xy[np.hypot(xy[:, 0] / 1.2, xy[:, 1]) > .16], .13, segs=3, width=(.005, .008))
    put(sc, solid(around.done(), mat), seen=False)
    floor(sc, 60, seen=False)
    cam = camera(sc, math.degrees(dip), 1)
    sheet = np.zeros((px * 4, px * 8, 4), 'f4')
    for make, (w, h), count, seed, column, row in SHEET:
        tall = px if row > 3 else px // 2
        y = px * (row - 2) if row > 3 else row * px // 2
        # O pé fica um pouco acima da beirada de baixo do cartão.
        up = h * math.cos(dip) / 2 - .055 * w / .95 * math.cos(dip)
        cam.data.ortho_scale = max(w, h * math.cos(dip))
        cam.location = (0, -math.cos(dip) * 6 + math.sin(dip) * up, math.sin(dip) * 6 + math.cos(dip) * up)
        stretch(sc, w / px, h * math.cos(dip) / tall)
        for k in range(count):
            m = Mesh()
            flowers = make(k, np.random.default_rng(seed + k), m)
            objects = [put(sc, solid(m.done(), mat))] + ([put(sc, solid(flowers.done(), flower))] if flowers else [])
            x = (column + k) % 8 * px
            top = y + (column + k) // 8 * tall
            sheet[top:top + tall, x:x + px] = shoot(sc, px, tall, samples, True)
            clear(objects)
            print(make.__name__, k, flush=True)
    return sheet


# ---------------------------------------------------------------- árvores e arbustos

MODELS = ('island_tree_01', 'tree_small_02', 'searsia_lucida')
OAK, ASH, BUSH = 'island_tree_01_LOD0', 'tree_small_02_LOD0', [f'searsia_lucida_{k}_LOD0' for k in 'abcde']
# Cada grupo do atlas: malha, tamanho, lugar (x, y) e giro. Duas copas encaixadas não deixam ver o céu pelo meio.
bushes = lambda n, x0, x1, size, y=-.9: [(BUSH[i * 7 % 4], size * (1 + .16 * (i * 5 % 4)), x, y + .5 * (i % 3), i * 2.1) for i, x in enumerate(np.linspace(x0, x1, n))]
TREES = [
    [(OAK, 1.8, 0, 0, 0), (OAK, 1.65, .5, 1, 2.6)] + bushes(5, -2.2, 2.3, 1.1),
    [(ASH, 2.0, -.6, 0, .5), (ASH, 1.8, .6, .8, 3.4), (ASH, 1.5, 2.1, .6, 2)] + bushes(7, -2.6, 2.9, 1.5),
    [(OAK, 1.65, 1, 0, 2.3), (OAK, 1.4, 1.6, 1, 5), (ASH, 1.6, -2.2, .5, 4), (ASH, 1.5, -1.6, 1.2, 1)] + bushes(7, -3.2, 3.2, 1.4),
    [(OAK, 1.15, .8, 0, 4.4), (OAK, 1.0, -1, .6, 1.2)] + bushes(8, -3, 3, 1.9, -.6),
]
# Os dois de baixo ocupam o dobro da largura: uma sebe e um capão.
WIDE = [
    bushes(19, -8.8, 8.8, 1.45) + [(OAK, 1.3, 4.6, .8, 4), (OAK, 1.15, 5.2, 1.4, 1), (ASH, 1.2, -4, .8, 1)],
    [(OAK, 1.8, -5.2, 0, 1), (OAK, 1.6, -4.2, 1, 4), (ASH, 2.0, -1.4, .8, 3), (ASH, 1.8, -.4, 1.4, 5), (OAK, 1.6, 2.4, 0, 3.6), (OAK, 1.5, 3.2, 1, .5), (ASH, 1.7, 5.8, .6, 1), (ASH, 1.5, 6.6, 1, 4)] + bushes(17, -8.2, 8.4, 1.5),
]
# Lado de uma árvore do atlas, em metros. O mesmo número de src/worlds/terra/woods.ts.
TREE = 10.0


def fetch(name):
    """Baixa um modelo da Poly Haven (CC0) na primeira vez."""
    root = WORK / 'fontes' / name
    path = root / f'{name}.gltf'
    get = lambda url: subprocess.run(['curl', '-sSf', url], check=True, capture_output=True).stdout
    if not path.exists():
        files = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['gltf']['1k']['gltf']
        for part, file in files['include'].items():
            (root / part).parent.mkdir(parents=True, exist_ok=True)
            (root / part).write_bytes(get(file['url']))
        path.write_bytes(get(files['url']))
    return path


def through(material, tint):
    """Acerta o verde da folha e deixa a luz atravessá-la, como no capim."""
    nt = material.node_tree
    N, L = lambda kind: nt.nodes.new('ShaderNode' + kind), nt.links.new
    leaf = nt.nodes['Principled BSDF']
    color, alpha = (leaf.inputs[k].links[0].from_socket for k in ('Base Color', 'Alpha'))
    for link in list(leaf.inputs['Alpha'].links):
        nt.links.remove(link)
    leaf.inputs['Alpha'].default_value = 1
    front, back = N('Mix'), N('Mix')
    for mix, by in [(front, tint), (back, np.array(tint) * [1.7, 1.55, .6])]:
        mix.data_type, mix.blend_type, mix.inputs[0].default_value, mix.inputs[7].default_value = 'RGBA', 'MULTIPLY', 1, (*by, 1)
        L(color, mix.inputs[6])
    light, both, clear, cut = N('BsdfTranslucent'), N('MixShader'), N('BsdfTransparent'), N('MixShader')
    both.inputs[0].default_value = .4
    for a, b in [(front.outputs[2], leaf.inputs['Base Color']), (back.outputs[2], light.inputs[0]), (leaf.outputs[0], both.inputs[1]), (light.outputs[0], both.inputs[2]),
                 (alpha, cut.inputs[0]), (clear.outputs[0], cut.inputs[1]), (both.outputs[0], cut.inputs[2]), (cut.outputs[0], nt.nodes['Material Output'].inputs[0])]:
        L(a, b)


def nursery(sc):
    """As malhas dos modelos, pelo nome, fora de cena."""
    import bpy
    import addon_utils
    addon_utils.enable('io_scene_gltf2')
    for name in MODELS:
        bpy.ops.import_scene.gltf(filepath=str(fetch(name)))
    found = {o.name: o.data for o in sc.objects if o.type == 'MESH'}
    for o in [o for o in sc.objects if o.type != 'LIGHT']:
        bpy.data.objects.remove(o)
    for m in bpy.data.materials:
        if m.name.endswith('leaves'):
            through(m, {'island_tree_01_leaves': (1.15, 1.45, .8), 'tree_small_02_leaves': (1.7, 1.6, 1)}.get(m.name, (1.05, 1.3, .65)))
    return found


def shoot_grove(sc, models, spots, *photo):
    """Planta um grupo, fotografa e arranca."""
    import bpy
    planted = []
    for name, size, x, y, turn in spots:
        # O arbusto entra no chão: os talos nus de baixo somem no mato.
        planted.append(put(sc, models[name], (x, y, -.45 * size if name in BUSH else 0), turn))
        planted[-1].scale = (size,) * 3
    image = shoot(sc, *photo, True)
    for o in planted:
        bpy.data.objects.remove(o)
    print('grupo', flush=True)
    return image


def side_camera(sc, dip, width, up):
    """De longe, quase de frente, com o meio da foto `up` metros acima do chão."""
    cam = camera(sc, math.degrees(dip), width)
    cam.location = (0, -40 * math.cos(dip) + math.sin(dip) * up, 40 * math.sin(dip) + math.cos(dip) * up)
    return cam


def bake_trees(px=256, samples=40):
    """Quatro árvores em cima, a sebe e o capão embaixo."""
    sc = studio()
    models = nursery(sc)
    floor(sc, 60, seen=False)
    cam = side_camera(sc, math.radians(4), TREE, TREE / 2 - .4)
    top = [shoot_grove(sc, models, spots, px, px, samples) for spots in TREES]
    cam.data.ortho_scale = 2 * TREE
    return np.concatenate([np.concatenate(top, 1), np.concatenate([shoot_grove(sc, models, spots, 2 * px, px, samples) for spots in WIDE], 1)])


def bake_shrubs(px=256, samples=60):
    """Arbustos de pasto, do tamanho do cartão SHRUB, com capim alto encostado no pé."""
    sc, dip = studio(), math.radians(17)
    models, mat = nursery(sc), green()
    floor(sc, 60, seen=False)
    w, h = SHRUB
    side_camera(sc, dip, w, h * math.cos(dip) / 2 - .055 * w / .95 * math.cos(dip))
    row = []
    for k in range(6):
        rng = np.random.default_rng(600 + k)
        m = Mesh()
        skirt(m, rng, .80, -.34)
        grass(m, rng, np.c_[rng.uniform(-.6, .6, 14), rng.uniform(-.2, .1, 14)], rng.uniform(.4, .75, 14), .2, .5, (.006, .010), .25, (.2, .9), segs=8)
        o = put(sc, solid(m.done(), mat))
        n = 3 + k % 3
        spots = [(BUSH[int(rng.integers(5))], rng.uniform(.30, .44) * (1 - .3 * abs(x)), x * .62, rng.uniform(-.1, .15), rng.uniform(0, 6)) for x in np.linspace(-1, 1, n) + rng.uniform(-.2, .2, n)]
        row.append(shoot_grove(sc, models, spots, px, px // 2, samples))
        clear([o])
    return np.concatenate(row, 1)


def clear(objects):
    import bpy
    for o in objects:
        bpy.data.meshes.remove(o.data)


def loose(m, rng, root, *a, **k):
    """Folhas soltas no ar: `ribbons` não deixa nada abaixo do chão, então elas nascem no alto e descem."""
    v, f, c = ribbons(rng, root + [0, 0, 2], *a, **k)
    m.add(v - [0, 0, 2], f, c)


def around_ball(rng, n):
    a = rng.normal(0, 1, (n, 3))
    return a / np.linalg.norm(a, axis=1)[:, None]


def clod(k, m):
    """Torrão com raízes e um resto de capim."""
    rng = np.random.default_rng(k)
    m.add(*rock(rng, .33, .34, 2, SOIL, .8))
    n = 30
    loose(m, rng, around_ball(rng, n) * .27, rng.uniform(.1, .3, n), np.full(n, .012), rng.uniform(0, 6.3, n), rng.uniform(.2, 2.4, n), rng.uniform(.2, 1.5, n), np.tile([.20, .14, .07], (n, 1)), np.zeros(n), 5, basemix=0)
    n = 14
    loose(m, rng, np.c_[rng.normal(0, .12, (n, 2)), np.full(n, .15)], rng.uniform(.2, .42, n), rng.uniform(.018, .03, n), rng.uniform(0, 6.3, n), rng.uniform(.1, .9, n), rng.uniform(.3, 1.5, n), tones(rng, n, .5, .2), np.zeros(n), 6)


def torn(k, m):
    """Touceira arrancada, com a terra presa na raiz."""
    rng = np.random.default_rng(20 + k)
    v, f, c = rock(rng, .17, .4, 1, SOIL, .8)
    m.add(v - [0, 0, .27], f, c)
    n = 52
    loose(m, rng, np.c_[rng.normal(0, .07, (n, 2)), np.full(n, -.2)], rng.uniform(.35, .72, n), rng.uniform(.016, .030, n), rng.uniform(0, 6.3, n), np.abs(rng.normal(0, .35, n)), rng.uniform(.2, 1.5, n), tones(rng, n, .5, .15), rng.uniform(0, .5, n), 7)
    n = 24
    loose(m, rng, around_ball(rng, n) * .12 - [0, 0, .28], rng.uniform(.1, .24, n), np.full(n, .009), rng.uniform(0, 6.3, n), rng.uniform(1.4, 2.5, n), rng.uniform(.2, .8, n), np.tile([.22, .16, .09], (n, 1)), np.zeros(n), 5, basemix=0)


def ivy(k, m):
    """Folha de hera: cinco pontas, nervuras claras, um pouco dobrada no meio."""
    rng = np.random.default_rng(40 + k)
    R, T = 26, 120
    a = np.linspace(0, 2 * math.pi, T, endpoint=False)
    tips = [(math.pi / 2, 1, .34), (math.pi / 2 + 1.05, .80, .30), (math.pi / 2 - 1.05, .80, .30), (math.pi / 2 + 2.05, .52, .32), (math.pi / 2 - 2.05, .52, .32)]
    away = lambda x: (x + math.pi) % (2 * math.pi) - math.pi
    edge = np.max([.36 + (h - .36) * np.exp(-np.abs(away(a - t) / w) ** 1.35) for t, h, w in tips], 0)
    edge *= 1 - .30 * np.exp(-(away(a + math.pi / 2) / .25) ** 2)
    s = np.linspace(0, 1, R)[:, None]
    x, z = np.cos(a) * edge * s * .5, np.sin(a) * edge * s * .5
    fold = -.22 * np.abs(x) + .10 * np.sin(z * 7 + k) + .05 * np.sin(x * 17 + k)
    vein = .55 * np.max([np.exp(-(away(a - t) * s * 12) ** 2) * (s < .95) for t, _h, _w in tips], 0)[..., None]
    color = np.array([[.026, .062, .012], [.052, .100, .019], [.036, .078, .015]][k]) * (1 + .25 * np.sin(z * 23) * np.sin(x * 19))[..., None]
    color = color * (1 - vein) + np.array([.14, .19, .07]) * vein
    tilt = rng.uniform(-.5, .5)
    y, z = fold * math.cos(tilt) - (z - .12) * math.sin(tilt), fold * math.sin(tilt) + (z - .12) * math.cos(tilt)
    i = (np.arange(R - 1)[:, None] * T + np.arange(T)[None]).ravel()
    j = (np.arange(R - 1)[:, None] * T + (np.arange(T)[None] + 1) % T).ravel()
    m.add(np.stack([x, y, z], -1), np.concatenate([np.c_[i, j, i + T], np.c_[j, j + T, i + T]]), np.concatenate([color, np.full((R, T, 1), .3)], -1))
    m.add([[-.008, 0, -.17], [.008, 0, -.17], [-.006, .05, -.44], [.006, .05, -.44]], [[0, 1, 2], [1, 3, 2]], np.tile([.14, .10, .05, .1], (4, 1)))


def chip(k, m):
    """Lasca da muralha: a pedra dela é velha, bem mais escura que a do campo."""
    m.add(*rock(np.random.default_rng(60 + k), .40, .13, 9, np.array(STONE) * .45, .62))


def blades(k, m):
    """Folhas de capim soltas: três compridas e curvas, verdes ou secas."""
    rng, n = np.random.default_rng(80 + k), 3
    a = np.array([.5, 2.3, 4.1]) + rng.normal(0, .4, n)
    loose(m, rng, np.c_[-np.cos(a) * .30 + rng.uniform(-.12, .12, n), rng.normal(0, .05, n), -np.sin(a) * .30 + rng.uniform(-.12, .12, n)], rng.uniform(.6, .8, n), rng.uniform(.045, .065, n),
          np.where(np.cos(a) > 0, 0, math.pi), np.abs(np.arctan2(np.cos(a), np.sin(a))), rng.uniform(-1.1, 1.1, n), tones(rng, n, .2, .1 + .6 * k) * 1.5, np.full(n, .3), 12, basemix=.1)


def dust(k, px):
    """Pó: bola de ruído macio, clara da pedra (0) ou parda da terra (1)."""
    r = np.random.default_rng(90 + k)
    g = np.mgrid[0:px, 0:px] / px * 2 - 1
    far = np.hypot(*g)
    q = sum(nd.gaussian_filter(r.normal(0, 1, (px, px)), px * w) * px * w * a for w, a in [(.10, 1.2), (.05, .8), (.02, .45)])
    a = np.clip(1.05 - far * 1.15 + .30 * q, 0, 1) ** 1.6 * np.clip((1 - far) * 4, 0, 1)
    lit = .85 + .28 * np.clip(-g[1] * .5 - g[0] * .6 + .5 * q, -1, 1)
    return np.dstack([np.array([[.66, .61, .53], [.28, .22, .135]][k]) * (lit * a)[..., None], a])


def bake_bits(px=128, samples=32):
    """Uma folha de 4 x 4, na ordem de src/worlds/terra/bits.ts."""
    sc, mat = studio(), green(.6, .25)
    camera(sc, 0, 1).location = (0, -8, 0)
    sheet = []
    for make, k in [(clod, 0), (clod, 1), (clod, 2), (torn, 0), (torn, 1), (torn, 2), (ivy, 0), (ivy, 1), (ivy, 2), (chip, 0), (chip, 1), (chip, 2), (None, 0), (None, 1), (blades, 0), (blades, 1)]:
        if make is None:
            sheet.append(dust(k, px))
            continue
        m = Mesh()
        make(k, m)
        o = put(sc, solid(m.done(), mat))
        sheet.append(shoot(sc, px, px, samples, True) * [1.8, 1.8, 1.8, 1])
        clear([o])
    # As beiradas de cada desenho somem: um não vaza no outro.
    e = np.clip((np.minimum(np.arange(px), np.arange(px)[::-1]) - .5) / 3, 0, 1)
    return np.concatenate([np.concatenate(sheet[i:i + 4], 1) for i in range(0, 16, 4)]) * np.tile(np.minimum(e[:, None], e[None]), (4, 4))[..., None]


# ---------------------------------------------------------------- mapa do campo

def noise(n, size, high, low, seed, slope=1.6):
    """Ruído que se repete a cada `size` metros, com manchas de `low` a `high` metros."""
    f = np.fft.fftfreq(n, size / n)
    k = np.hypot(f[:, None], f[None])
    k[0, 0] = 1
    a = np.where((k > 1 / high) & (k < 1 / low), k ** -slope, 0)
    a[0, 0] = 0
    v = np.fft.ifft2(a * np.exp(2j * np.pi * np.random.default_rng(seed).random((n, n))) * n * n).real
    return v / v.std()


def field_map(n=1024):
    """Altura do capim, de 0 a 1, e quanto sol chega em cada ponto (1 = pleno sol, em média). Linha = z do jogo, coluna = x."""
    step, half = CLUMPS / n, CLUMPS / 2
    wave = lambda *a: noise(n, CLUMPS, *a)
    wrap = lambda d: (d + half) % CLUMPS - half
    rng = np.random.default_rng(7)
    z, x = np.mgrid[0:n, 0:n] * step - half + step / 2
    tufts, shrubs = np.zeros((n, n)), np.zeros((n, n))

    def stamp(on, x, z, r, h, sharp=2.4):
        k = int(r * 2.2 / step) + 1
        j, i = np.meshgrid(np.arange(-k, k + 1), np.arange(-k, k + 1))
        d = np.hypot(j, i) * step / r
        i, j = (int((z + half) / step) + i) % n, (int((x + half) / step) + j) % n
        on[i, j] = np.maximum(on[i, j], h * np.exp(-d ** sharp))

    # Onde o capim é alto e cheio de touceiras, e onde ele foi pastado e é quase liso.
    wild = smooth(-.9, .9, wave(46, 6, 2) + .35 * wave(6, 1.5, 22, .8))
    at = lambda x, z: wild[int((z + half) / step) % n, int((x + half) / step) % n]
    for a, b in rng.uniform(-half, half, (25000, 2)):
        w = at(a, b)
        if rng.random() < .22 + .78 * w:
            stamp(tufts, a, b, rng.uniform(.20, .52) * (1 + .25 * w), (.22 + .44 * rng.random() ** 1.3) * (.64 + .5 * w))
    # Moitas: três a oito touceiras altas encostadas, mais juntas nos lugares viçosos.
    count = 0
    while count < 620:
        a, b = rng.uniform(-half, half, 2)
        if rng.random() > .10 + .9 * at(a, b) ** 2:
            continue
        count += 1
        r, h = rng.uniform(.34, .85), rng.uniform(.55, .92)
        for _ in range(rng.integers(3, 9)):
            stamp(tufts, a + rng.normal(0, r * 1.2), b + rng.normal(0, r * .8), r * rng.uniform(.5, 1), h * rng.uniform(.6, 1))
    turf = .13 + .045 * wave(8, .9, 1, .9).clip(-1.8, 2.2) + .13 * wild * (1 + .3 * wave(1.6, .35, 16, .6)).clip(.3, 1.7)
    high = np.maximum(turf, tufts * (1 + .14 * wave(1.8, .4, 3, .6).clip(-2, 2))).clip(0, .80)
    # Trilhas de bicho: capim baixo e mais claro, serpenteando ao longo do voo.
    path = np.zeros((n, n))
    for x0, a, b, p in [(-21, 5, 2.2, .4), (27, 7, 1.6, 2.1)]:
        u = z / CLUMPS * 2 * math.pi
        c = x0 + a * np.sin(u + p) + b * np.sin(3 * u + p * 2) + .35 * wave(9, 2, int(x0 + 50))
        path = np.maximum(path, np.exp(-(wrap(x - c) / .34) ** 2) * (.55 + .25 * wave(16, 3, 9).clip(-1.5, 1.5)).clip(0, 1))
    high *= 1 - .8 * path
    # Arbustos: só fora do caminho da nave. No mapa eles valem 1; o capim nunca passa de 0,8.
    spots = []
    while len(spots) < 34:
        a, b = rng.uniform(-half, half, 2)
        if abs(a) < 17 or any(math.hypot(wrap(a - c), wrap(b - d)) < 5 for c, d in spots):
            continue
        spots.append((a, b))
        for _ in range(rng.integers(1, 4)):
            stamp(shrubs, a + rng.normal(0, .9), b + rng.normal(0, .6), rng.uniform(.55, 1), 1, 4)
    high = np.where(shrubs > .25, np.maximum(high, .45 + .55 * smooth(.25, .7, shrubs)), high)
    # Marcha até o sol, com a borda mole de quem é feito de folha.
    metres = .03 + .86 * high + .75 * smooth(.3, .9, shrubs)
    to = np.array([-math.sin(AZ), -math.cos(AZ)])
    sun = np.zeros((n, n))
    turns = [(-.16, .86), (-.07, 1), (0, 1.12), (.08, .94), (.17, 1.05)]
    for t, k in turns:
        d = to @ [[math.cos(t), math.sin(t)], [-math.sin(t), math.cos(t)]]
        lit = np.ones((n, n))
        for m in np.r_[np.arange(.14, 2.2, .13), np.arange(2.3, 3.8, .25)]:
            h = nd.shift(metres, (-d[1] * m / step, -d[0] * m / step), order=1, mode='grid-wrap')
            lit = np.minimum(lit, 1 - smooth(-.03, .17, h - metres - m * math.tan(EL) * k))
        sun += lit / len(turns)
    g = np.stack(np.gradient(nd.gaussian_filter(metres, 1.5, mode='wrap'), step)[::-1], -1)
    # A encosta da touceira que olha para o sol brilha mais, e o fundo entre duas recebe menos céu.
    light = (.06 + .94 * sun) * (1 - .85 * (g @ to)).clip(.40, 1.60)
    light *= (1 - 1.9 * (nd.gaussian_filter(metres, 4.5, mode='wrap') - metres)).clip(.42, 1.30)
    light *= 1 + .08 * wave(1.2, .3, 12, .5).clip(-2, 2)
    # O arbusto escurece o chão: de longe, quando ele já não está em pé, a mancha continua no lugar.
    light *= 1 - .72 * smooth(.2, .7, shrubs)
    return high, light / light.mean() * (1 + .35 * path)


def patch_map(n=512):
    """O tom do capim, do verde fundo ao palha, e as flores: margaridas abaixo de 0,5, papoulas acima."""
    half = PATCHES / 2
    wave = lambda *a: noise(n, PATCHES, *a)
    wrap = lambda d: (d + half) % PATCHES - half
    tone = .5 + .15 * wave(90, 10, 4) + .085 * wave(10, 1.5, 5, 1)
    z, x = (np.mgrid[0:n, 0:n] + .5) * PATCHES / n - half
    rng = np.random.default_rng(21)
    red, white = np.zeros((n, n)), np.zeros((n, n))
    grain = wave(6, 1.2, 31, .5)
    for m, amount, radius in [(red, 62, (1.3, 4.6)), (white, 74, (1.5, 5.4))]:
        for _ in range(amount):
            cx, cz = rng.uniform(-half, half, 2)
            a, b = rng.uniform(*radius, 2)
            np.maximum(m, rng.uniform(.3, .75) * np.exp(-(wrap(x - cx) / a) ** 2 - (wrap(z - cz) / b) ** 2), out=m)
    return tone, .5 + .5 * ((red * (1 + .45 * grain)).clip(0, .8) - (white * (1 - .45 * grain)).clip(0, .8))


# ---------------------------------------------------------------- do estúdio para o jogo

def srgb(v):
    v = np.clip(v, 0, 1)
    return np.where(v <= .0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - .055)


def half(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


def save(name, a, **options):
    Image.fromarray((np.clip(a, 0, 1) * 255).round().astype('u1')).save(OUT / f'{name}.webp', method=6, **options)
    print(f'{name}.webp', a.shape, (OUT / f'{name}.webp').stat().st_size // 1024, 'KB')


def baked(name, bake):
    path = WORK / f'{name}.npy'
    if not path.exists():
        np.save(path, bake().astype('f2'))
    return np.load(path).astype('f4')


def capim():
    a = baked('capim', bake_grass)
    # Tira as manchas largas: quem manda nelas é o mapa do campo, que não se repete a cada 16 m.
    light = a.mean(-1)
    a *= (light.mean() / nd.gaussian_filter(light, (64, 128), mode='wrap'))[..., None] ** .8
    a *= MEAN / a.reshape(-1, 3).mean(0)
    a /= 1 + np.maximum(0, a - .55) * .6
    square = (a[:, 0::2] + a[:, 1::2]) / 2
    save('capim-2', srgb(a), quality=60)
    save('capim-1', srgb(square), quality=57)
    save('capim-0', srgb(half(square)), quality=54)


def folhas():
    a, shrubs = baked('folhas', bake_sheet), baked('arbustos', bake_shrubs)
    px = a.shape[1] // 8
    a[px * 3 // 2:px * 2, :px * 6] = shrubs
    grassy = a[:px * 3 // 2].reshape(-1, 4).sum(0)
    a[..., :3] *= MEAN * 1.06 / (grassy[:3] / grassy[3])
    # As beiradas do cartão somem, e o pé acaba desigual: nenhuma folha termina em linha reta.
    ramp = lambda n, k: np.clip((np.arange(n) + .5) / k, 0, 1)
    for row, (y, h) in enumerate([(i * px // 2, px // 2) for i in range(4)] + [(2 * px, px), (3 * px, px)]):
        for c in range(8):
            foot = h * (.055 + .06 * np.interp(np.linspace(0, 1, px), np.linspace(0, 1, 14), np.random.default_rng(row * 8 + c).random(14)))
            bottom = np.clip((h - .5 - np.arange(h)[:, None] - foot * .35) / foot, 0, 1)
            a[y:y + h, c * px:c * px + px] *= (np.minimum(ramp(h, h * .03)[:, None], bottom) * np.minimum(ramp(px, px * .05), ramp(px, px * .05)[::-1]))[..., None]
    a[..., :3] /= 1 + np.maximum(0, a[..., :3] - .75) * .5
    # A cor fica multiplicada pelo recorte ainda em luz linear: a média de longe sai certa.
    for tier, quality, alpha in [(2, 66, 60), (1, 72, 70), (0, 66, 70)]:
        save(f'folhas-{tier}', np.dstack([srgb(a[..., :3]), a[..., 3]]), quality=quality, alpha_quality=alpha, exact=True)
        a = half(a)


def arvores():
    a = baked('arvores', bake_trees)
    h, w = len(a) // 2, a.shape[1]
    # O pé se perde no capim, mais alto aqui, mais baixo ali.
    foot = h * (.04 + .07 * np.interp(np.arange(w), np.linspace(0, w, 90), np.random.default_rng(5).random(90)))
    a *= np.tile(np.clip((h - 2 - np.arange(h)[:, None] - foot * .4) / foot, 0, 1), (2, 1))[..., None]
    for tier, quality in [(2, 70), (1, 70), (0, 66)]:
        save(f'arvores-{tier}', np.dstack([srgb(a[..., :3]), a[..., 3]]), quality=quality, alpha_quality=80, exact=True)
        a = half(a)


def pedacos():
    a = baked('pedacos', bake_bits)
    save('pedacos', np.dstack([srgb(a[..., :3]), a[..., 3]]), quality=66, alpha_quality=70, exact=True)


def campo():
    high, light = field_map()
    save('luz-2', light / 2, quality=66)
    save('luz-1', light / 2, quality=40)
    save('luz-0', half(light / 2), quality=50)
    # Sem perda, mas em poucos degraus: o filtro da placa de vídeo alisa, e o arquivo pesa a metade.
    steps = np.array([63, 31, 31])
    save('campo', (np.dstack([half(half(high)), *map(half, patch_map())]) * steps).round() / steps, lossless=True)


OUT.mkdir(parents=True, exist_ok=True)
for stage in sys.argv[2:]:
    {'capim': capim, 'folhas': folhas, 'arvores': arvores, 'pedacos': pedacos, 'campo': campo}[stage]()
