"""
Prepara os vídeos e as imagens das cenas fora do voo (src/scenes).

  python scripts/cenas.py <pasta com os originais> violet|conversa|espaco|cabine|planetas|vitoria

Originais, nenhum deles vai para o jogo:
  <pasta>/cenas: flutua.mp4, a Violet flutuando sobre fundo preto; ouve, capacete, olha e emburra.mp4, os clipes da
  conversa, que começam e acabam no mesmo quadro; cabine.png e cabine-retrato.png, com as janelas pretas
  <pasta>/planetas: mapas do Solar System Scope, CC BY 4.0,
  https://www.solarsystemscope.com/textures/download/<arquivo>
Precisa de numpy, scipy, opencv e pillow, e do ffmpeg com libx264.
"""
import subprocess, sys
from functools import partial
from multiprocessing import Pool
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import binary_fill_holes, distance_transform_edt, gaussian_filter1d, label, median_filter

Image.MAX_IMAGE_PIXELS = None
cv2.setNumThreads(2)
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/cenas'
SRC = Path(sys.argv[1])


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(image, s):
    return cv2.GaussianBlur(image, (0, 0), s)


def frames(path):
    """Todos os quadros de um vídeo, de 0 a 255."""
    probe = ['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', path]
    w, h = map(int, subprocess.run(probe, capture_output=True, text=True, check=True).stdout.split(','))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, 3)


def encode(path, pictures, crf):
    """H.264 que o iPhone toca sozinho: 4:2:0, sem som, com o índice na frente do arquivo. Até quatro quadros de referência:
    com mais que isso, neste tamanho, muito celular não consegue abrir o vídeo na placa."""
    h, w = pictures[0].shape[:2]
    cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', '24', '-i', '-', '-an',
           '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow',
           '-crf', str(crf), '-refs', '4', '-level', '4.1', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-movflags', '+faststart', path]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as p:
        for picture in pictures:
            p.stdin.write(picture.tobytes())
    assert p.returncode == 0
    print(Path(path).name, f'{w}x{h}', len(pictures), 'quadros', Path(path).stat().st_size // 1024, 'KB')


def still(picture, name, quality):
    Image.fromarray(picture).save(OUT / name, quality=quality, method=6)
    print(name, picture.shape, (OUT / name).stat().st_size // 1024, 'KB')


# A Violet ocupa este pedaço do vídeo no laço inteiro; o resto é fundo. O par está em src/scenes/room.ts.
X, Y, W, H = 0, 112, 976, 848
# O capacete não sai do lugar no vídeo: centro e raio do vidro, e as beiradas de cima e de baixo do colar.
GLASS = (720, 341, 191)
RIM = [(537, 396), (545, 403), (570, 414), (600, 430), (640, 445), (690, 463), (740, 479), (790, 493), (815, 499), (829, 498)]
HEM = [(535, 420), (540, 438), (552, 448), (590, 468), (640, 489), (700, 508), (770, 530), (804, 538), (817, 530), (829, 506)]


def backdrop(clip):
    """O fundo não é preto de verdade: tem um azul muito escuro que varia devagar. Ajustado longe dela e do clarão."""
    part = clip[::4].astype('f4') / 255
    n = part.shape[1]
    y, x = np.mgrid[0:n, 0:n] / n
    far = cv2.dilate((part.max((0, 3)) > 0.06).astype('u1'), np.ones((61, 61))) == 0
    far &= np.hypot(x - 0.79, y - 0.2) > 0.2
    powers = np.stack([x ** i * y ** j for i in range(4) for j in range(4 - i)], -1)
    middle = np.median(part, 0)
    return np.stack([powers @ np.linalg.lstsq(powers[far], middle[far][:, c], rcond=None)[0] for c in range(3)], -1).astype('f4')


def biggest(mask):
    parts, n = label(mask)
    return parts == 1 + np.argmax(np.bincount(parts.ravel())[1:]) if n else mask


def disk(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def cutout(rgb, base):
    """
    Cor e cobertura de um quadro. A cor sai já multiplicada pela cobertura, que é o que a câmera viu sobre o preto:
    somada ao fundo novo, a beirada do pelo fica igual à do vídeo, sem contorno escuro.
    """
    light = np.clip(rgb - base, 0, 1)
    l = light.max(-1)
    y, x = np.mgrid[0:l.shape[0], 0:l.shape[1]]
    dome = smooth(2, -2, np.hypot(x - GLASS[0], y - GLASS[1]) - GLASS[2]) * smooth(1.5, -1.5, y - np.interp(x, *zip(*RIM)))
    collar = cv2.fillPoly(np.zeros(l.shape, 'u1'), [np.array(RIM + HEM[::-1])], 1)

    # Fora dele, tudo que passa do fundo é pelo ou colar. Dentro, a cor decide: pelo é quente, vidro é azulado.
    body = biggest(cv2.morphologyEx(((l > 0.05) & (dome < 0.5)).astype('u1'), cv2.MORPH_OPEN, disk(2)))
    warm = blur((rgb[..., 0] - rgb[..., 2]) / np.maximum(rgb.max(-1), 0.04), 1.2)
    head = biggest(cv2.morphologyEx(((warm > 0.045) & (l > 0.07) & (dome > 0.5)).astype('u1'), cv2.MORPH_OPEN, disk(3)))
    solid = cv2.morphologyEx((body | head).astype('u1') | collar, cv2.MORPH_CLOSE, disk(4))
    # Os olhos são buracos da cabeça; o vão entre a cabeça e o vidro não é.
    holes = binary_fill_holes(solid) & (solid == 0)
    parts, n = label(holes)
    small = np.bincount(parts.ravel()) < 6000
    solid |= (holes & small[parts]).astype('u1')

    # Cobertura da beirada: quanto da claridade do pelo mais próximo, medida um pouco para dentro, chega neste ponto.
    near = distance_transform_edt(cv2.erode(solid, disk(5)) == 0, return_distances=False, return_indices=True)
    soft = blur(l, 2.5)
    fur = blur(soft[near[0], near[1]], 2)
    dark = 0.02 + 0.1 * dome
    edge = np.clip((l - dark) / np.maximum(fur * 0.95 - dark, 0.05), 0, 1)
    reach = [blur(cv2.dilate(solid, disk(r)).astype('f4'), r / 3) for r in (14, 4)]
    edge *= reach[0] * (1 - dome) + reach[1] * dome
    # Na franja, um ponto escuro ao lado de um pelo aceso é o vão entre dois pelos, não pelo na sombra. Só conta o que
    # se liga ao fundo: um vinco no meio do corpo não é vão.
    rim = cv2.dilate(soft, disk(8))
    gap = np.clip((l - 0.015) / np.maximum(rim * 0.75 - 0.015, 0.04), 0, 1)
    gap = np.maximum.reduce([gap, smooth(5, 12, distance_transform_edt(solid)), dome, collar.astype('f4')])
    gap[cv2.dilate(biggest((gap < 0.6) | (solid == 0)).astype('u1'), disk(2)) == 0] = 1
    edge *= gap
    full = binary_fill_holes(((edge > 0.5) & (solid > 0)) | (collar > 0)).astype('u1')
    full = blur(cv2.erode(cv2.morphologyEx(full, cv2.MORPH_CLOSE, disk(2)), disk(1)).astype('f4'), 0.9)
    cover = np.maximum(full * gap, edge)
    # O vidro quase não cobre no meio, e cobre mais onde brilha; fora dele, só os bigodes e o clarão.
    cover = np.maximum(cover, dome * np.minimum(0.07 + 0.6 * l, 0.8))
    cover = np.maximum(cover, smooth(0.03, 0.1, l) * l)
    color = np.clip(rgb - base * (1 - cover[..., None]), 0, 1)
    # O ruído do fundo some.
    color *= smooth(0.006, 0.022, np.maximum(l, cover))[..., None]
    return color, cover


def pack(picture, base):
    """Um quadro do jeito que o shader lê: a cor em cima e a cobertura embaixo. O clarão do capacete se apaga antes da borda."""
    color, cover = cutout(picture.astype('f4') / 255, base)
    y, x = np.mgrid[0:H, 0:W]
    fade = smooth(0, 1, np.minimum.reduce([x + 30, W - x, y, H - y]) / 40)[..., None]
    both = [v[Y:Y + H, X:X + W] * fade for v in (color, np.repeat(cover[..., None], 3, -1))]
    return (np.vstack(both) * 255 + 0.5).astype('u1')


# Quadros em que um clipe se transforma no quadro comum, antes de acabar.
TAIL = 9


def settle(clip, end):
    """O último quadro de cada clipe quase repete o primeiro: o pelo está um ponto para o lado, e a troca daria um estalo.
    No fim ela já está parada; ali o clipe vai virando o quadro `end` aos poucos, e a troca não se vê."""
    clip = clip.copy()
    for i in range(TAIL):
        k = smooth(0, TAIL, i + 1)
        clip[i - TAIL] = clip[i - TAIL] * (1 - k) + end * k + 0.5
    return clip


def between(a, b):
    """O quadro do meio do caminho entre dois, pelo movimento de cada ponto, e quanto as duas pontas discordam dele."""
    flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    flow.setFinestScale(1)
    gray = [cv2.cvtColor(x, cv2.COLOR_RGB2GRAY) for x in (a, b)]
    y, x = np.mgrid[:a.shape[0], :a.shape[1]].astype('f4')
    half = []
    for picture, pair in ((a, gray), (b, gray[::-1])):
        move = flow.calc(*pair, None) / 2
        half.append(cv2.remap(picture, x - move[..., 0], y - move[..., 1], cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype('f4'))
    return (half[0] + half[1]) / 2 + 0.5, cv2.blur(np.abs(half[0] - half[1]).mean(2), (25, 25)).max()


def fluid(clip):
    """Em olha.mp4 quase um terço dos quadros repete o anterior, e a cabeça vira aos trancos. Cada repetido vira o meio do
    caminho entre os vizinhos; no piscar de olhos não há meio do caminho, e ele fica."""
    clip = clip.copy()
    step = np.abs(np.diff(clip[:, ::2, ::2].astype('i2'), axis=0)).mean((1, 2, 3))
    for i in range(2, len(step)):
        around = min(step[i - 2], step[i])
        if around > 0.3 and step[i - 1] < around / 4:
            middle, doubt = between(clip[i - 1], clip[i + 1])
            if doubt < 80:
                clip[i] = np.clip(middle, 0, 255)
    return clip


def violet():
    clip = frames(SRC / 'cenas/flutua.mp4')[:-1]  # o último quadro repete o primeiro
    clip = settle(clip, clip[0])
    with Pool(2) as pool:
        packed = list(pool.imap(partial(pack, base=backdrop(clip)), clip))
    encode(OUT / 'violet.mp4', packed, 21)
    still(packed[0], 'violet.webp', 86)


def talk():
    """Os clipes da conversa começam e acabam no mesmo quadro. No que repete, o último sairia duas vezes."""
    for name in ('ouve', 'capacete', 'olha', 'emburra'):
        clip = frames(SRC / f'cenas/{name}.mp4')
        if name == 'ouve':
            common = clip[0]
            clip = clip[:-1]
            still(common, 'conversa.webp', 84)
        encode(OUT / f'{name}.mp4', settle(fluid(clip), common), 24)


# Dos mapas só vai a metade que a viagem mostra, com uma folga para o giro: fração da volta. O par está em src/scenes/planet.ts.
ARC = 0.5625
# Altura dos mapas do computador; os do celular têm metade.
TALL = 2048


def source(name, tall=4096):
    """Mapa original, de 0 a 1, em luz de tela."""
    picture = Image.open(SRC / 'planetas' / name).convert('RGB')
    if picture.height > tall:
        picture = picture.resize((tall * 2, tall), Image.LANCZOS)
    return np.asarray(picture).astype('f4') / 255


def face(image, middle):
    """Meia volta e um pouco, com a longitude `middle` (fração da volta) no centro."""
    w = image.shape[1]
    half = int(w * ARC / 2)
    return np.take(image, np.arange(int(w * middle) - half, int(w * middle) + half), axis=1, mode='wrap')


def squeeze(image, name, limit, best=86):
    """A melhor qualidade que cabe em `limit` KB."""
    picture = Image.fromarray((np.clip(image, 0, 1) * 255 + 0.5).astype('u1'))
    for quality in range(best, 30, -6):
        picture.save(OUT / name, quality=quality, method=6)
        if (OUT / name).stat().st_size <= limit * 1024:
            break
    print(name, picture.size, 'qualidade', quality, (OUT / name).stat().st_size // 1024, 'KB')


def resized(image, tall):
    return cv2.resize(image, (round(image.shape[1] * tall / image.shape[0]), tall), interpolation=cv2.INTER_AREA)


def grade(image, tint=(1, 1, 1), color=1.0, gamma=1.0, contrast=1.0):
    gray = image @ np.array([0.3, 0.59, 0.11], 'f4')
    out = gray[..., None] + (image - gray[..., None]) * color
    middle = gray.mean()
    out = np.clip(middle + (out - middle) * contrast, 0, 1)
    return np.clip(out ** gamma * np.array(tint, 'f4'), 0, 1)


def earth():
    """O dia já com as nuvens e a sombra delas. À parte, em cinza, as cidades acesas."""
    day, night = source('8k_earth_daymap.jpg', 2048), source('8k_earth_nightmap.jpg', 2048)
    cloud = smooth(0.12, 0.95, source('8k_earth_clouds.jpg', 2048)[..., 0])[..., None]
    sea = smooth(0.05, 0.16, day[..., 2] - np.maximum(day[..., 0], day[..., 1]))[..., None]
    # O mar do mapa é azul de atlas: visto de fora ele é quase preto, e o azul vem do ar.
    ground = grade(day, gamma=1.12, color=0.92) * (1 - sea) + day * np.array([0.42, 0.52, 0.62]) * sea
    shade = np.roll(blur(cloud[..., 0], 2.5), (3, -5), (0, 1))[..., None]
    lit = ground * (1 - 0.45 * shade * (1 - cloud))
    lit = lit * (1 - cloud * 0.94) + np.array([0.97, 0.98, 1.0]) * cloud * 0.94
    towns = np.clip(night.max(-1, keepdims=True) * 1.3 - 0.28, 0, 1) * (1 - 0.7 * cloud)
    return lit, np.repeat(towns, 3, -1)


def uranus():
    """A faixa lisa do mapa com o capuz claro do polo e as zonas que o Hubble vê, bem apagadas."""
    flat = source('2k_uranus.jpg')
    y = np.linspace(0, 1, flat.shape[0], dtype='f4')[:, None, None]
    bands = 0.014 * np.sin(y * 31 + 1.2) + 0.010 * np.sin(y * 57) + 0.006 * np.sin(y * 121 + 0.6)
    return grade(flat, color=0.85) * (0.93 + bands + 0.13 * smooth(0.34, 0.12, y))


def neptune():
    """O azul fundo das fotos antigas da Voyager era realçado: o de verdade é mais claro e mais perto do de Urano."""
    return grade(source('2k_neptune.jpg'), (1.02, 1.1, 0.98), color=0.72, gamma=0.86, contrast=1.1)


# Mapa pronto e a longitude que fica de frente, em fração da volta a partir da esquerda do mapa.
PLANETS = {
    'terra': (earth, 0.375),  # o Brasil
    'mercurio': (lambda: grade(source('8k_mercury.jpg'), (1.0, 0.95, 0.88), contrast=1.25, gamma=1.1), 0.5),
    'venus': (lambda: grade(source('4k_venus_atmosphere.jpg'), (1.0, 0.985, 0.95), color=0.72, contrast=0.9, gamma=0.85), 0.36),
    'marte': (lambda: grade(source('8k_mars.jpg'), (0.98, 1.06, 1.1), color=0.62, gamma=0.95), 0.27),  # Valles Marineris
    'jupiter': (lambda: grade(source('8k_jupiter.jpg'), color=1.05, contrast=1.12), 0.385),  # a Grande Mancha Vermelha
    'saturno': (lambda: grade(source('8k_saturn.jpg'), (1.0, 0.97, 0.9), color=0.95, contrast=1.1), 0.5),
    'lua': (lambda: grade(source('8k_moon.jpg'), (1.0, 0.985, 0.95), color=0.45, contrast=1.15, gamma=1.15), 0.5),  # a face que vemos da Terra
    'urano': (uranus, 0.5),
    'netuno': (neptune, 0.5),
}


def strip(rgba, name):
    """Perfil de um anel, de dentro para fora: uma linha só. O vão leva a cor do anel mais perto: de longe a placa de vídeo
    tira a média das cores sem olhar a transparência, e o branco do vão viraria uma risca na beirada."""
    x, seen = np.arange(len(rgba)), rgba[:, 3] > 0.01
    rgba = np.stack([*(np.interp(x, x[seen], rgba[seen, c]) for c in range(3)), rgba[:, 3]], -1)
    Image.fromarray((np.clip(rgba, 0, 1) * 255 + 0.5).astype('u1')[None], 'RGBA').save(OUT / name, lossless=True, exact=True, method=6)
    print(name, rgba.shape, (OUT / name).stat().st_size, 'bytes')


def saturn_ring():
    ring = np.asarray(Image.open(SRC / 'planetas/8k_saturn_ring_alpha.png').convert('RGBA')).astype('f4')[250] / 255
    ring = ring.reshape(2048, 4, 4).mean(1)
    # O mapa tem um véu azulado onde não há anel, e ele riscaria a beirada.
    ring[:, :3] = np.minimum(ring[:, :3], ring[:, :1] * [1, 0.97, 0.93])
    ring[:, 3] *= smooth(0.03, 0.1, ring[:, 3])
    return ring


def uranus_ring():
    """Os dez anéis principais, nos raios medidos pela Voyager 2, em raios do planeta. De verdade têm poucos quilômetros: aqui, o bastante para aparecer."""
    line = np.zeros((2048, 4), 'f4')
    line[:, :3] = [0.72, 0.74, 0.78]
    r = np.linspace(*URANUS_RING, 2048)
    for at, wide, force in [(1.637, 1, 0.16), (1.652, 1, 0.16), (1.666, 1, 0.16), (1.750, 1.4, 0.3), (1.786, 1.4, 0.3), (1.846, 1, 0.2), (1.863, 1.2, 0.26), (1.890, 1.4, 0.3), (1.957, 1, 0.1), (2.001, 3.4, 0.75)]:
        line[:, 3] = np.maximum(line[:, 3], force * np.exp(-((r - at) / (0.0016 * wide)) ** 2))
    return line


URANUS_RING = 1.6, 2.04


def maps(name):
    """Longitude do meio, o mapa do dia e, na Terra, o da noite."""
    make, middle = PLANETS[name]
    made = make()
    day, *more = made if isinstance(made, tuple) else (made,)
    return middle, day, more


def planets():
    for name in PLANETS:
        middle, day, more = maps(name)
        # Cheios de crateras e nuvens: menos pontos e mais nítidos cabem no mesmo arquivo.
        tall = min(day.shape[0], 1536 if name in ('terra', 'mercurio', 'lua') else TALL)
        squeeze(resized(face(day, middle), tall), f'{name}.webp', 430)
        squeeze(resized(face(day, middle), tall // 2), f'{name}-leve.webp', 150)
        for extra in more:
            squeeze(resized(face(extra, middle), 1024), f'{name}-noite.webp', 90)
    strip(saturn_ring(), 'saturno-aneis.webp')
    strip(uranus_ring(), 'urano-aneis.webp')


def system():
    """Os oito planetas pequenos da vitória numa imagem só, duas colunas por quatro linhas. Netuno, que está perto, usa o mapa dele.
    A ordem é a da viagem, igual em src/scenes/victory.ts."""
    cells = []
    for name in ('terra', 'mercurio', 'venus', 'marte', 'jupiter', 'saturno', 'lua', 'urano'):
        middle, day, _ = maps(name)
        day = resized(day, 256)
        cells.append(np.roll(day, int((0.5 - middle) * day.shape[1]), 1))
    squeeze(np.vstack([np.hstack(cells[i:i + 2]) for i in range(0, 8, 2)]), 'sistema.webp', 160)


def crimson():
    """O planeta da abertura não existe: são as nuvens de Júpiter e os anéis de Saturno, torcidos e tingidos de carmesim."""
    clouds = source('8k_jupiter.jpg', 1024)
    h, w = clouds.shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype('f4')
    # Ondas largas desfazem as faixas retas; a volta fecha porque todas têm um número inteiro de ciclos.
    turn = 2 * np.pi * x / w
    calm = np.sin(np.pi * y / h)
    bend = calm * (13 * np.sin(turn * 3 + y / 61) + 7 * np.sin(turn * 7 - y / 37 + 1) + 3 * np.sin(turn * 17 + y / 19 + 2))
    slide = calm * (30 * np.sin(turn * 2 + y / 43) + 12 * np.sin(turn * 9 - y / 23))
    clouds = cv2.remap(clouds[::-1], (x + slide) % w, np.clip(y + bend, 0, h - 1), cv2.INTER_CUBIC, borderMode=cv2.BORDER_WRAP)
    l = clouds @ np.array([0.3, 0.5, 0.2], 'f4')
    # As faixas largas de Júpiter quase somem: ficam as nuvens miúdas.
    l = blur(l, 0.8) + (l - blur(l, 9)) * 0.6 - 0.7 * blur(l, 50)
    l = np.clip((l - np.percentile(l, 0.5)) / np.ptp(np.percentile(l, [0.5, 99.5])), 0, 1)
    stops = np.array([0, 0.3, 0.55, 0.78, 1])
    colors = np.array([[62, 18, 20], [104, 38, 38], [142, 62, 61], [182, 108, 102], [230, 174, 164]]) / 255
    map = np.stack([np.interp(l, stops, colors[:, c]) for c in range(3)], -1)
    squeeze(map, 'carmesim.webp', 220)
    squeeze(resized(map, 512), 'carmesim-leve.webp', 80)

    ring = saturn_ring()
    light, cover = ring[:, :3].mean(-1), ring[:, 3]
    # Os sulcos finos de Saturno, quatro vezes mais fundos.
    light = np.clip(light + 3 * (light - gaussian_filter1d(light, 30)), 0.1, 0.62)
    tones = np.array([[58, 36, 41], [104, 42, 46], [134, 50, 53]]) / 255
    color = np.stack([np.interp(light, [0.15, 0.34, 0.52], tones[:, c]) for c in range(3)], -1)
    strip(np.concatenate([color, cover[:, None] ** 0.6 * 0.96], -1), 'carmesim-aneis.webp')


# As janelas da cabine, marcadas à mão em pontos da arte, no sentido do relógio. `snap` encosta cada contorno na beirada
# de verdade. Os pontos fora da arte só fecham a volta.
WINDOWS = {
    'cabine': (
        [(-60, -60), (3900, -60), (3900, 802), (3840, 742), (3800, 700), (3700, 583), (3600, 492), (3500, 421), (3400, 373), (3300, 344),
         (3200, 332), (3000, 322), (2800, 314), (1900, 303), (1000, 315), (800, 322), (600, 332), (500, 348), (400, 379), (300, 437),
         (200, 525), (100, 629), (0, 742), (-60, 812)],
        [(-60, 1000), (0, 933), (100, 810), (200, 689), (300, 560), (350, 517), (400, 492), (500, 443), (600, 423), (700, 413), (800, 409),
         (1000, 402), (1900, 392), (2800, 403), (3000, 410), (3200, 422), (3300, 443), (3400, 479), (3500, 546), (3600, 642), (3700, 750),
         (3800, 871), (3840, 927), (3900, 1000), (3900, 1185), (3840, 1143), (3800, 1117), (3700, 1052), (3600, 987), (3550, 967),
         (3500, 954), (3400, 947), (3200, 941), (2800, 935), (2560, 937), (1240, 937), (1000, 938), (600, 943), (400, 950), (300, 957),
         (250, 973), (200, 1010), (100, 1077), (0, 1139), (-60, 1180)],
    ),
    'cabine-pe': (
        [(80, -60), (2095, -60), (2079, 0), (2000, 350), (1900, 771), (1800, 1186), (1700, 1614), (1679, 1707), (1643, 1760), (1593, 1786),
         (1090, 1787), (579, 1789), (543, 1774), (500, 1736), (471, 1671), (400, 1400), (279, 879), (200, 500), (96, 0)],
        [(-60, 340), (0, 393), (29, 443), (50, 529), (100, 743), (143, 929), (200, 1200), (250, 1429), (286, 1629), (290, 1690), (282, 1740),
         (267, 1780), (260, 1799), (220, 1806), (180, 1819), (140, 1838), (100, 1862), (60, 1869), (0, 1888), (-60, 1907)],
        [(2220, 1905), (2160, 1889), (2100, 1873), (2060, 1863), (2040, 1856), (2020, 1842), (1980, 1822), (1940, 1809), (1907, 1801),
         (1898, 1780), (1882, 1740), (1874, 1700), (1874, 1614), (1907, 1471), (1964, 1200), (2007, 1000), (2046, 800), (2100, 600),
         (2129, 471), (2160, 429), (2220, 380)],
    ),
}
# Cor do que o vidro reflete, e quanta luz ela tem.
HAZE = np.array([122, 132, 152], 'f4')
HAZE_LIGHT = 0.23
# A ponta da nave aparece desfocada na janela, na frente do painel: ali quem manda é o brilho.
NOSE = 1240, 860, 2560, 945


def snap(light, line, far=12):
    """Anda de 4 em 4 pontos pelo contorno e leva cada um até onde a moldura começa a clarear, vindo do vidro."""
    line = np.array(line + line[:1], 'f4')
    along = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
    at = PchipInterpolator(along, line)(np.arange(0, along[-1], 4))
    way = gaussian_filter1d(np.roll(at, -2, 0) - np.roll(at, 2, 0), 3, axis=0, mode='wrap')
    out = np.stack([way[:, 1], -way[:, 0]], -1) / np.hypot(*way.T)[:, None]
    reach = np.arange(-far, far + 1, 0.5, 'f4')
    spots = at[:, None] + out[:, None] * reach[None, :, None]
    seen = cv2.remap(light, spots[..., 0].astype('f4'), spots[..., 1].astype('f4'), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    glass = np.median(seen[:, :16], 1, keepdims=True)
    half = (glass + np.minimum(seen.max(1, keepdims=True), glass + 60)) / 2
    first = np.argmax(seen > half, 1)
    shift = np.where(seen.max(1) > glass[:, 0] + 12, reach[first], np.nan)
    h, w = light.shape
    x, y = at.T
    shift[(x < 0) | (y < 0) | (x >= w) | (y >= h)] = np.nan
    if w > h:
        shift[(x > NOSE[0]) & (x < NOSE[2]) & (y > NOSE[1])] = np.nan
    good = np.flatnonzero(~np.isnan(shift))
    shift = np.interp(np.arange(len(at)), good, shift[good])
    shift = gaussian_filter1d(median_filter(shift, 31, mode='wrap'), 3, mode='wrap')
    return at + out * shift[:, None]


def cabin():
    """A cabine com as janelas abertas. O vidro fica com a poeira e os reflexos dele, finos, por cima do espaço."""
    for name, art in (('cabine', 'cabine.png'), ('cabine-pe', 'cabine-retrato.png')):
        picture = np.asarray(Image.open(SRC / 'cenas' / art).convert('RGB')).astype('f4')
        light = blur(picture.max(-1), 1)
        h, w = light.shape
        glass = np.zeros((h, w), 'u1')
        for window in WINDOWS[name]:
            cv2.fillPoly(glass, [np.round(snap(light, window) * 256).astype('i4')], 255, cv2.LINE_AA, 8)
        cover = 1 - glass.astype('f4') / 255
        if w > h:
            x0, y0, x1, y1 = NOSE
            nose = smooth(20, 70, blur(picture.max(-1), 3)[y0:y1, x0:x1])
            # Da beirada de cima para baixo é tudo nave, até onde ela é escura.
            cover[y0:y1, x0:x1] = np.maximum(cover[y0:y1, x0:x1], np.maximum.accumulate(nose, 0))
        # Na beirada, a cor é a da moldura logo ao lado: a mistura com o que estiver atrás é do jogo.
        solid = cover > 0.97
        near = distance_transform_edt(~solid, return_distances=False, return_indices=True)
        frame = picture[near[0], near[1]]
        # Poeira e reflexos: claros e frios, e quase transparentes. Sem o chiado da foto, que custaria caro no arquivo.
        calm = blur(cv2.medianBlur(picture.max(-1).astype('u1'), 7).astype('f4'), 3)
        specks = np.maximum(picture.max(-1) - calm - 14, 0)
        film = np.maximum(calm - 7, 0) + specks
        film = ((film / 255 + 0.055) / 1.055) ** 2.4 - (0.055 / 1.055) ** 2.4
        alpha = np.clip(film / HAZE_LIGHT, 0, 0.5)
        whole = cover + (1 - cover) * alpha
        color = (frame * cover[..., None] + HAZE * ((1 - cover) * alpha)[..., None]) / np.maximum(whole, 1e-4)[..., None]
        color[whole < 1e-3] = HAZE
        for suffix, side in (('', 2880), ('-leve', 1920)):
            size = (side, side * h // w) if w > h else (side * w // h, side)
            # Reduz já multiplicado: a cor do vidro não vaza para a moldura.
            small = cv2.resize(np.dstack([color * whole[..., None], whole]), size, interpolation=cv2.INTER_AREA)
            small[..., :3] /= np.maximum(small[..., 3:], 1e-3)
            # A cobertura vai pela raiz, e o shader eleva ao quadrado: no vidro quase transparente, cada degrau de 1 em 255
            # apareceria como uma mancha no escuro.
            small[..., 3] = np.sqrt(small[..., 3]) * 255
            file = OUT / f'{name}{suffix}.webp'
            Image.fromarray(np.clip(small + 0.5, 0, 255).astype('u1')).save(file, quality=90, method=6, exact=True)
            print(file.name, size, file.stat().st_size // 1024, 'KB')


STEPS = {'violet': violet, 'conversa': talk, 'planetas': planets, 'vitoria': system, 'espaco': crimson, 'cabine': cabin}
if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    for step in sys.argv[2:]:
        STEPS[step]()
