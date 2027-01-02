"""
Constrói a NOVA-22 do zero: malha limpa de superfície dura e as duas texturas.
  python scripts/nave.py <pasta com as fotos de estúdio> <pasta de saída>
Precisa de numpy, scipy, pillow e mathutils (vem com o bpy). Quem chama é scripts/modelos.sh.

Medidas em metros, no espaço do jogo: x para a direita, y para cima, z para trás (nariz em -Z).
A planta e o perfil foram lidos das fotos, com a nave inteira em 3,4 x 1,25 x 4,2 m.
"""
import io
import json
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_erosion, gaussian_filter, map_coordinates, zoom
from scipy.interpolate import Akima1DInterpolator, CubicSpline, LinearNDInterpolator, NearestNDInterpolator, PchipInterpolator, RegularGridInterpolator

lin = lambda pts: (lambda t, a=np.array(pts, float): np.interp(t, a[:, 0], a[:, 1]))
pch = lambda pts: (lambda t, f=PchipInterpolator(*np.array(pts, float).T): f(np.clip(t, pts[0][0], pts[-1][0])))

# ---------------------------------------------------------------- casco de cima

# Cada linha: z e sete pontos da meia seção (x, y), do meio do dorso até a quina do lado.
SECOES = [
    (-1.50, (0, -.095), (.050, -.110), (.095, -.155), (.130, -.190), (.165, -.232), (.190, -.272), (.205, -.308)),
    (-1.40, (0, -.030), (.066, -.056), (.128, -.140), (.160, -.180), (.190, -.225), (.210, -.265), (.220, -.300)),
    (-1.30, (0, .020), (.078, -.010), (.147, -.126), (.174, -.170), (.202, -.217), (.221, -.260), (.232, -.294)),
    (-1.20, (0, .060), (.083, .026), (.155, -.112), (.183, -.160), (.210, -.210), (.230, -.255), (.242, -.287)),
    (-1.10, (0, .084), (.085, .049), (.156, -.098), (.186, -.152), (.215, -.204), (.237, -.248), (.252, -.280)),
    (-1.03, (0, .092), (.085, .058), (.154, -.088), (.186, -.147), (.217, -.201), (.241, -.244), (.258, -.277)),
    (-.95, (0, .092), (.083, .058), (.150, -.078), (.187, -.143), (.233, -.205), (.290, -.246), (.346, -.280)),
    (-.87, (0, .084), (.080, .051), (.142, -.066), (.188, -.139), (.245, -.208), (.345, -.257), (.440, -.292)),
    (-.81, (0, .071), (.077, .041), (.138, -.057), (.189, -.138), (.250, -.206), (.385, -.260), (.515, -.305)),
    (-.70, (0, .045), (.071, .024), (.132, -.045), (.190, -.137), (.250, -.196), (.400, -.248), (.528, -.312)),
    (-.60, (0, .025), (.068, .007), (.131, -.064), (.190, -.135), (.255, -.180), (.410, -.230), (.540, -.312)),
    (-.50, (0, -.002), (.067, -.015), (.130, -.083), (.190, -.134), (.260, -.166), (.420, -.216), (.552, -.311)),
    (-.25, (0, -.053), (.070, -.065), (.130, -.112), (.190, -.139), (.270, -.162), (.430, -.212), (.580, -.300)),
    (.00, (0, -.085), (.070, -.093), (.130, -.119), (.190, -.137), (.280, -.162), (.425, -.215), (.600, -.290)),
    (.45, (0, -.110), (.080, -.115), (.150, -.127), (.220, -.143), (.300, -.172), (.420, -.228), (.600, -.290)),
    (.75, (0, -.121), (.080, -.122), (.150, -.127), (.220, -.141), (.300, -.170), (.410, -.229), (.580, -.290)),
    (1.05, (0, -.154), (.075, -.145), (.150, -.134), (.230, -.141), (.310, -.168), (.400, -.229), (.540, -.290)),
    (1.33, (0, -.196), (.065, -.184), (.140, -.163), (.220, -.163), (.300, -.186), (.385, -.240), (.515, -.288)),
]
# Nariz: uma superelipse que cresce da ponta até o começo da cabine.
for z, x, topo, quina in [(-2.10, .0005, -.3445, -.345), (-2.06, .029, -.318, -.344), (-2.00, .061, -.286, -.341), (-1.90, .106, -.244, -.335), (-1.80, .140, -.211, -.328), (-1.70, .166, -.180, -.321), (-1.60, .188, -.148, -.314)]:
    f = np.array([0, .25, .48, .68, .84, .95, 1])
    SECOES.append((z, *zip(f * x, quina + (topo - quina) * (1 - f**1.9) ** .72)))
SECOES.sort(key=lambda s: s[0])
_z = np.array([s[0] for s in SECOES])
_c = np.array([s[1:] for s in SECOES], float)
_em = Akima1DInterpolator(_z, _c, method='makima')
_lado = pch([(s[0], s[7][0]) for s in SECOES])
quina = lambda z: (_em(np.clip(z, -2.1, 1.33))[..., 6, 0], _em(np.clip(z, -2.1, 1.33))[..., 6, 1])


def _tabela():
    zs, us = np.linspace(-2.1, 1.33, 800), np.linspace(0, 1, 241)
    t = np.arange(-6, 7)
    fino = np.linspace(0, 6, 1201)
    out = np.empty((len(zs), len(us)))
    for i, c in enumerate(_em(zs)):
        m = np.vstack([c[:0:-1] * [-1, 1], c])
        s = CubicSpline(t, m)(fino)
        out[i] = np.interp(us * c[6, 0], np.maximum.accumulate(s[:, 0]), s[:, 1])
    return RegularGridInterpolator((zs, us), out, bounds_error=False, fill_value=None)


_dorso = _tabela()


def dorso(x, z):
    """Altura do casco de cima, cabine incluída."""
    x, z = np.broadcast_arrays(np.abs(np.asarray(x, float)), np.asarray(z, float))
    return _dorso(np.stack([z, np.clip(x / np.maximum(quina(z)[0], 1e-6), 0, 1)], -1))


def normal_dorso(x, z):
    e = .004
    lim = quina(z)[0]
    a, b = np.maximum(x - e, -lim), np.minimum(x + e, lim)
    dx = (dorso(b, z) - dorso(a, z)) / np.maximum(b - a, 1e-6)
    za, zb = np.maximum(z - e, -2.099), np.minimum(z + e, 1.33)
    dz = (dorso(x, zb) - dorso(x, za)) / (zb - za)
    n = np.stack([-dx, np.ones_like(dx), -dz], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


# Contorno do vidro visto de cima: meia largura em cada z, com bico na frente e atrás.
CABINE = (-1.555, -.765)
vidro = lin([(-1.555, 0), (-1.49, .098), (-1.44, .118), (-1.36, .139), (-1.25, .152), (-1.13, .156), (-1.0, .152), (-.91, .143), (-.865, .136), (-.765, 0)])

# ---------------------------------------------------------------- malha


class Malha:
    """
    Junta grades de pontos, sempre aos pares: o lado direito e o espelho dele.
    Cada grade guarda as próprias bordas, e por isso as quinas ficam vivas.
    """

    def __init__(self):
        self.p, self.n, self.uv, self.extra, self.f, self.total = [], [], [], [], [], 0

    def grade(self, p, mapa, uv, *, centro, oco=False, n=None, metal=0., calor=0., vidro=0.):
        """
        `p` é (linhas, colunas, 3). `mapa` e `uv`: o recorte da textura e a posição nele, em metros.
        O lado de fora é o que dá as costas a `centro`; com `oco`, o que olha para ele.
        """
        p = np.asarray(p, float)
        uv = np.broadcast_to(np.asarray(uv, float), (*p.shape[:2], 2))
        l, c = p.shape[:2]
        i = np.arange(l * c).reshape(l, c)
        a, b, d, e = i[:-1, :-1].ravel(), i[:-1, 1:].ravel(), i[1:, 1:].ravel(), i[1:, :-1].ravel()
        f = np.vstack([np.c_[a, b, d], np.c_[a, d, e]])
        q = p.reshape(-1, 3)
        k = np.cross(q[f[:, 1]] - q[f[:, 0]], q[f[:, 2]] - q[f[:, 0]])
        if (k.sum(0) @ (q.mean(0) - centro) < 0) != oco:
            f, k = f[:, ::-1], -k
        f, k = f[np.linalg.norm(k, axis=1) > 1e-9], k[np.linalg.norm(k, axis=1) > 1e-9]
        if not len(f):
            return  # Parede de um fio que virou gume.
        if n is None:
            n = np.zeros_like(q)
            for j in range(3):
                np.add.at(n, f[:, j], k)
            n[np.abs(q[:, 0]) < 1e-6, 0] = 0
        n = np.asarray(n, float).reshape(-1, 3)
        tam = np.linalg.norm(n, axis=1, keepdims=True)
        n = np.where(tam > 1e-9, n, k.sum(0))
        n = n / np.linalg.norm(n, axis=1, keepdims=True)
        extra = np.stack([np.broadcast_to(np.asarray(v, float), (l, c)).ravel() for v in (metal, calor, vidro)], 1)
        for lado in (1, -1):
            s = np.array([lado, 1, 1])
            self.p.append(q * s)
            self.n.append(n * s)
            m = mapa(lado) if callable(mapa) else mapa
            self.uv.append((m, uv.reshape(-1, 2)))
            self.extra.append(extra)
            self.f.append((f if lado > 0 else f[:, ::-1]) + self.total)
            self.total += len(q)

    def placa(self, s, frente, tras, ponto, mapa, uv, corda, *, tampas=(1, 1), bordas=(1, 1), **k):
        """
        Asa, cauda ou leme: `s` são as posições ao longo da envergadura, `frente` e `tras` dão o começo e o
        fim da corda em cada uma, `ponto(s, c, lado)` a superfície de cada face. `tampas` fecha as duas pontas da
        envergadura e `bordas` a frente e o fundo: a parte móvel fica aberta na dobradiça, onde usa os mesmos pontos.
        """
        S = np.repeat(np.asarray(s, float)[:, None], len(corda), 1)
        z = frente(S) + (tras(S) - frente(S)) * np.asarray(corda)[None]
        faces = [ponto(S, z, lado) for lado in (1, -1)]
        u = uv(S, z)
        a, b = faces
        k['centro'] = (a.reshape(-1, 3).mean(0) + b.reshape(-1, 3).mean(0)) / 2
        for g, recorte in zip(faces, mapa):
            self.grade(g, recorte, u, **k)
        todas = slice(None)
        for i in [(todas, j) for j, usa in zip((0, -1), bordas) if usa] + [(j, todas) for j, usa in zip((0, -1), tampas) if usa]:
            self.grade(np.stack([a[i], b[i]], 1), mapa[0], np.stack([u[i], u[i]], 1), **k)


def entre(a, b, n, forca=0.):
    """`n` posições entre a e b; `forca` junta mais pontos nas pontas."""
    t = np.linspace(0, 1, n)
    return a + (b - a) * (t + forca * (t * t * (3 - 2 * t) - t))


planta = lambda x, z: np.stack([z, np.abs(x)], -1)


# De dentro da fuselagem, para saber qual lado de cada chapa é o de fora.
MIOLO = np.array([0, -.35, 0])


def casco(m, r):
    n = lambda v: max(2, round(v * r))

    def folha(zs, col, **k):
        z = np.repeat(zs[:, None], col(zs[:1]).shape[1], 1)
        x = col(zs)
        m.grade(np.stack([x, dorso(x, z), z], -1), 'cima', planta(x, z), n=normal_dorso(x, z), centro=MIOLO, **k)

    borda = lambda a, b, t: a[:, None] + (b - a)[:, None] * t[None]
    fora = entre(0, 1, n(26))
    # Nariz, cabine (vidro, moldura, lado) e dorso.
    frente = np.r_[-2.1, -2.085, -2.06, entre(-2.03, CABINE[0], n(16))]
    folha(frente, lambda z: borda(0 * z, quina(z)[0], fora))
    meio = np.unique(np.r_[entre(*CABINE, n(34)), -1.49, -.865, -1.03, -.81])
    aro = lambda z: vidro(z) + .017 * np.minimum(1, np.minimum(z - CABINE[0], CABINE[1] - z) / .03)
    folha(meio, lambda z: borda(0 * z, vidro(z), entre(0, 1, n(13))), vidro=1, metal=1)
    folha(meio, lambda z: borda(vidro(z), aro(z), np.array([0, 1.])), vidro=.5)
    folha(meio, lambda z: borda(aro(z), quina(z)[0], fora))
    folha(np.r_[entre(CABINE[1], 1.31, n(52))], lambda z: borda(0 * z, quina(z)[0], fora))

    # Barriga do nariz: da quina até o meio, por baixo.
    fundo = pch([(-2.1, -.3455), (-2.06, -.366), (-2, -.392), (-1.9, -.426), (-1.8, -.452), (-1.65, -.483), (-1.5, -.508), (-1.3, -.537), (-1.1, -.560), (-.9, -.573), (-.7, -.580), (-.5, -.586), (-.4, -.588)])
    zs = np.r_[-2.1, -2.085, -2.06, entre(-2.03, -.45, n(36))]
    t = np.linspace(0, 1, n(15))
    g, arco = [], []
    for z in zs:
        xc, yc = quina(min(z, -1.03))
        h = yc - fundo(z)
        cheio = np.interp(z, [-1.4, -.8], [0, 1])
        pts = np.array([(1, 0), (.985 + .03 * cheio, .28), (.86 + .13 * cheio, .62), (.52 + .3 * cheio, .9), (0, 1)])
        s = CubicSpline(np.arange(-4, 5), np.vstack([pts, pts[-2::-1] * [-1, 1]]))(-4 + 4 * t)
        l = np.stack([s[:, 0] * xc, yc - s[:, 1] * h, 0 * t + z], -1)
        g.append(l)
        arco.append(np.r_[0, np.cumsum(np.linalg.norm(np.diff(l, axis=0), axis=1))])
    g, arco = np.array(g), np.array(arco)
    m.grade(g, 'lado', np.stack([g[..., 2], arco], -1), centro=MIOLO)

    # Caixa da tomada de ar e do motor: parede de fora e fundo.
    canto = Akima1DInterpolator([-.8, -.62, -.5, 0, .3, .6, .9, 1.2, 1.36], [(.462, -.598), (.458, -.603), (.454, -.606), (.425, -.612), (.372, -.598), (.335, -.573), (.315, -.543), (.297, -.503), (.288, -.478)], method='makima')
    canto = lambda z, f=canto: f(np.clip(z, -.8, 1.36))
    meio_y = pch([(-.8, -.585), (-.5, -.588), (0, -.580), (.3, -.566), (.6, -.547), (.9, -.521), (1.2, -.484), (1.36, -.458)])
    v = np.linspace(0, 1, n(8))
    fim = entre(0, 1, n(40))
    ini = -.81 + .19 * v
    z = ini[None] + (1.36 - ini)[None] * fim[:, None]
    qx, qy = quina(z)
    c = canto(z)
    barriga = .018 * np.sin(np.pi * v)[None] * np.clip((z + .6) / .5, 0, 1)
    x = qx + (c[..., 0] - qx) * v + barriga
    y = qy + (c[..., 1] - qy) * v - barriga * .4
    m.grade(np.stack([x, y, z], -1), 'parede', np.stack([z, v * np.linalg.norm(np.stack([qx - c[..., 0], qy - c[..., 1]]), axis=0)], -1), centro=MIOLO)
    w = entre(0, 1, n(11))
    z = -.45 + (1.36 + .45) * fim[:, None] + 0 * w[None]
    c = canto(z)
    m.grade(np.stack([c[..., 0] * (1 - w), c[..., 1] + (meio_y(z) - c[..., 1]) * (w * w * (3 - 2 * w)), z], -1), 'baixo', np.stack([z, c[..., 0] * (1 - w)], -1), centro=MIOLO)
    # Trecho da frente do fundo, entre o canto e a parede de dentro, com o lábio em diagonal.
    w = np.linspace(0, 1, 4)
    ini = -.62 - .1 * w
    z = ini[None] + (-.45 - ini)[None] * np.linspace(0, 1, 4)[:, None]
    c = canto(z)
    m.grade(np.stack([c[..., 0] + (.285 - c[..., 0]) * w, c[..., 1] + .004 * w, z], -1), 'baixo', np.stack([z, c[..., 0] + (.285 - c[..., 0]) * w], -1), centro=MIOLO)

    # Boca da tomada: um túnel escuro que afina para dentro.
    boca = np.array([(.262, -.282, -1.015), (.505, -.312, -.812), (.452, -.598, -.625), (.288, -.580, -.720)])
    dentro = np.array([(.272, -.312, -.99), (.494, -.332, -.80), (.445, -.585, -.625), (.298, -.568, -.712)])
    garganta = np.array([(.30, -.33, -.25), (.42, -.34, -.25), (.40, -.56, -.25), (.30, -.55, -.25)])
    for a, b, k in ((boca, dentro, 0.), (dentro, garganta, 1.)):
        for i in range(4):
            j = (i + 1) % 4
            q = np.array([[a[i], a[j]], [b[i], b[j]]])
            m.grade(q, 'duto' if k else 'parede', np.array([[[0, 0], [0, .25]], [[.5 * k, 0], [.5 * k, .25]]]) + ([0, .02] if k else [-.7, .1]), centro=boca.mean(0) + [0, 0, 0 if k else .5], oco=bool(k))
    m.grade(garganta[[0, 1, 3, 2]].reshape(2, 2, 3), 'duto', np.array([[[.5, 0], [.5, .1]], [[.55, 0], [.55, .1]]]), centro=(.35, -.45, 0), oco=False)
    # Parede de dentro, colada na fuselagem por um vão estreito.
    q = np.array([[boca[0], boca[3]], [(.285, -.3, -.45), (.285, -.588, -.45)]])
    m.grade(q, 'parede', np.array([[[-.9, 0], [-.7, .28]], [[-.45, 0], [-.45, .28]]]), centro=(.5, -.44, -.7))


def perfil(c, t, borda=.004):
    """Meia espessura de um perfil fino: bordo de ataque afiado, cheio a 40% da corda."""
    c = np.clip(c, 0, 1)
    return borda + (t - borda) * np.where(c < .4, 1 - (1 - c / .4) ** 2, 1 - (np.maximum(c - .4, 0) / .6) ** 1.7)


# A malha leve é desenhada sem suavização de serrilhado: ali, parede mais fina que um ponto da tela vira tracejado que
# pisca. Por isso, abaixo deste detalhe, as bordas terminam em gume e as frestas somem.
FINO = .5
# Abaixo deste só a silhueta interessa: é o contorno que faz a sombra no chão.
ESBOCO = .2


def corda(r, n, a, b):
    """Posições do bordo de ataque (0) ao de fuga (1), mais juntas na frente, onde o perfil engorda depressa."""
    return np.r_[0, a, b, entre(2 * b, 1, round(n * r))] if r > ESBOCO else (0, 1)


def tapume(m, s, frente, tras, ponto, **k):
    """
    Chapa escondida no meio da asa ou da cauda, virada para os dois lados. O mapa de sombra da nave só guarda o lado de
    trás das peças, que encosta no casco: sem ela, um fio de luz passaria junto da raiz.
    """
    S = np.repeat(np.array(s, float)[:, None], 5, 1)
    p = ponto(S, frente(S) + (tras(S) - frente(S)) * np.linspace(.03, .97, 5), 0)
    for oco in (False, True):
        m.grade(p, 'duto', (0, 0), centro=MIOLO, oco=oco, **k)


def asas(m, r):
    n = lambda v: max(2, round(v * r))
    fio = .0022 if r > FINO else 0
    ataque = lin([(.45, -.352), (.58, -.25), (1.70, .630)])
    fuga = lin([(.45, 1.4065), (1.50, 1.102), (1.70, .925)])

    # As partes móveis encostam no painel: a fresta é só pintada, porque de longe uma fenda real viraria um tracejado.
    def ponto(x, z, lado, giro=None):
        c = (z - ataque(x)) / (fuga(x) - ataque(x))
        y = -.279 - .05 * (x - .5) + lado * perfil(c, np.interp(x, [.5, 1.7], [.032, .008]), fio)
        if giro:
            eixo, ang = giro
            y = y - np.maximum(z - eixo(x), 0) * ang
        return np.stack([x, y, z], -1)

    uv = lambda x, z: planta(x, z)
    mapas = ('cima', 'cima')
    # Painel principal inteiro, com os dois recortes de trás, e uma parte móvel em cada recorte.
    eixo = lin([(.45, 1.1385), (1.1650, .935), (1.1651, 1.0305), (1.495, .935), (1.4951, 2), (1.8, 2)])
    # A raiz começa bem dentro do casco: rente a ele, o fim da chapa apareceria como um risco.
    dentro, fora = np.r_[.36, entre(.46, 1.165, n(12))], entre(1.1651, 1.495, n(6))
    fim = lambda x: np.minimum(eixo(x), fuga(x))
    m.placa(np.r_[dentro, fora, 1.4951, entre(1.52, 1.70, n(6))], ataque, fim, ponto, mapas, uv, corda(r, 13, .02, .06), bordas=(1, 0))
    tapume(m, (.36, .80), ataque, fuga, lambda x, z, l: ponto(x, z, l, (eixo, .045)))
    # As paredes dos dois degraus do recorte e o fio atrás da ponta da asa.
    for S in ((1.1650, 1.1651), (1.4950, 1.4951), (1.4951, 1.70)):
        m.placa(S, ataque, fim, ponto, mapas, uv, (0, 1), tampas=(0, 0), bordas=(0, 1))
    for S, ang in ((dentro, .045), (fora, .02)):
        m.placa(S, eixo, fuga, lambda x, z, l: ponto(x, z, l, (eixo, ang)), mapas, uv, entre(0, 1, n(7)), bordas=(0, 1))

    # Estabilizador inteiro móvel: o 0,25 no canal do vidro avisa o jogo de que esta peça gira (turnTail em ship.ts).
    frente = lin([(.528, 1.395), (.745, 1.335), (.76, 1.345), (1.145, 1.670)])
    tras = lin([(.528, 1.935), (.73, 2.1), (1.145, 1.975)])
    def estab(x, z, lado):
        c = (z - frente(x)) / (tras(x) - frente(x))
        return np.stack([x, -.290 - .035 * (x - .53) + lado * perfil(c, np.interp(x, [.53, 1.15], [.022, .008]), fio), z], -1)
    m.placa(np.unique(np.r_[entre(.512, .73, n(4)), .745, .76, entre(.80, 1.145, n(8))]), frente, tras, estab, mapas, uv, corda(r, 11, .03, .08), vidro=.25)
    tapume(m, (.512, .76), frente, tras, estab, vidro=.25)


# Cauda: a raiz fica em x = 0,395 e a ponta em 0,76. `h` é a altura no mundo.
INCLINA = (.760 - .395) / (.625 + .240)
CAUDA = {'ataque': ((-.30, .712), (.625, 1.110)), 'fuga': ((-.30, 1.697), (.625, 1.435)), 'leme': ((-.30, 1.505), (.625, 1.225))}


def caudas(m, r):
    n = lambda v: max(2, round(v * r))
    fio = .0022 if r > FINO else 0
    ataque, fuga, leme = (lin(CAUDA[k]) for k in ('ataque', 'fuga', 'leme'))
    nx, ny = np.array([1, -INCLINA]) / np.hypot(1, INCLINA)

    def ponto(h, z, lado):
        c = (z - ataque(h)) / (fuga(h) - ataque(h))
        e = lado * perfil(c, np.interp(h, [-.3, .625], [.026, .009]), fio)
        return np.stack([.395 + (h + .24) * INCLINA + e * nx, h + e * ny, z], -1)

    uv = lambda h, z: np.stack([z, h * np.hypot(1, INCLINA)], -1)
    # A face de fora de cada lado tem recorte próprio, por causa do "N".
    mapas = (lambda lado: 'cauda-d' if lado > 0 else 'cauda-e', 'cauda-i')
    S = np.r_[-.30, -.24, entre(-.186, .625, n(12))]
    m.placa(S, ataque, leme, ponto, mapas, uv, corda(r, 9, .03, .08), tampas=(0, 1), bordas=(1, 0))
    m.placa(S, leme, fuga, ponto, mapas, uv, entre(0, 1, n(6)), tampas=(0, 1), bordas=(0, 1))
    tapume(m, (-.30, 0), ataque, fuga, ponto)


# Bocais: centro em ±x, y; é daqui que sai o jato.
BOCAL = {'x': .188, 'y': -.325, 'meia': .126}


fundo_motor = lambda x, z: np.interp(x, [0, .288, .324], [-.462, -.482, -.470]) + (z - 1.33) * .16


def motores(m, r):
    n = lambda v: max(2, round(v * r))
    fino = r > FINO
    cx, cy, mx = BOCAL['x'], BOCAL['y'], BOCAL['meia']
    col = np.array([-1, -.55, 0, .55, 1]) * mx + cx
    bico = 1 - np.abs(col - cx) / mx
    metal = dict(metal=.85)
    # Placas de cima e de baixo, com a ponta em V e um vinco no meio, como um telhado.
    for s, comp in ((1, 1.545), (-1, 1.520)):
        # A primeira linha fica por baixo do casco, sem fresta; as outras descem até a ponta fina.
        pele = dorso(col, 1.29) if s > 0 else fundo_motor(col, 1.29)
        linhas = [(1.25, 0, 0), (1.385, .22 * fino, .004), (1.465, .52, .006), (None, 1, .004)]
        fora, dentro = [], []
        for z, desce, teto in linhas:
            zz = (comp + .098 * bico) if z is None else z + .05 * bico * (z > 1.3)
            y = pele - s * (.012 if fino else .001) + (cy + s * .090 - pele) * desce + s * teto * bico
            fora.append(np.stack([col, y, zz + 0 * col], -1))
        fim = fora[-1]
        for k, (z, y) in enumerate([(1.285, .088), (1.42, .080), (None, 0)]):
            q = fim.copy()
            if z is None:
                q[:, 1] -= s * .010
            else:
                q[:, 1], q[:, 2] = cy + s * y, z
            dentro.append(q)
        fora, dentro = np.array(fora), np.array(dentro)
        chapa = (fora.mean((0, 1)) + dentro.mean((0, 1))) / 2
        # Cada faixa é uma grade separada, para o vinco ficar vivo.
        for a in range(3):
            for metade in (slice(0, 3), slice(2, 5)):
                q = fora[a:a + 2, metade]
                m.grade(q, 'bocal', np.stack([q[..., 2], q[..., 0] - cx + (0 if s > 0 else .3)], -1), centro=chapa, **metal)
        m.grade(dentro, 'fogo', np.stack([dentro[..., 2], dentro[..., 0] - cx + (0 if s > 0 else .3)], -1), centro=chapa, calor=np.array([.55, .3, .1])[:, None], **metal)
        ponta = np.stack([fim, dentro[-1]], 0)
        for metade in (slice(0, 3), slice(2, 5)):
            q = ponta[:, metade]
            m.grade(q, 'bocal', np.stack([q[..., 2] * 0 + 1.62 + .01 * (np.arange(2)[:, None]), q[..., 0] - cx + (0 if s > 0 else .3)], -1), centro=chapa, **metal)
        for i in (0, -1):
            q = np.stack([fora[[0, 1, 3], i], dentro[:, i]], 1)
            m.grade(q, 'bocal', np.stack([q[..., 2], q[..., 1] - cy], -1), centro=chapa, **metal)
    # Fim do casco em cima e embaixo: um degrau escuro por trás dos dentes.
    x = np.linspace(.05, .33, 9)
    for s, y, z in ((1, dorso(x, 1.31), 1.31), (-1, fundo_motor(x, 1.36), 1.358)):
        q = np.array([np.stack([x, y - s * d, 0 * x + z], -1) for d in (0, .03)])
        m.grade(q, 'bocal', np.stack([q[..., 1] * 0 + 1.3, q[..., 0] - cx], -1), centro=(cx, cy, 1), **metal)
    # Dentes do casco por cima da dobradiça.
    for a, b, c in ((.055, .115, .188), (.188, .261, .322)):
        for s in (1, -1):
            f = (lambda x, z: dorso(x, np.minimum(z, 1.33)) + .001) if s > 0 else fundo_motor
            zb = 1.305 if s > 0 else 1.345
            p = [np.array([x, np.squeeze(f(x, z)), z]) for x, z in ((a, zb), (c, zb), (b, zb + .052), (b, zb + .052))]
            q = np.array([[p[0], p[1]], [p[2], p[3]]])
            miolo = q.mean((0, 1)) - [0, .01 * s, 0]
            m.grade(q, 'cima' if s > 0 else 'baixo', planta(q[..., 0], q[..., 2]), centro=miolo)
            for i in (0, 1) if fino else ():
                e = np.array([q[:, i], q[:, i] - [0, .007 * s, 0]])
                m.grade(e, 'cima' if s > 0 else 'baixo', planta(e[..., 0], e[..., 2]), centro=miolo)
    # Duto: paredes que fecham até a garganta, onde fica a luz.
    def anel(z, hx, hy):
        return np.array([(cx - hx, cy - hy, z), (cx + hx, cy - hy, z), (cx + hx, cy + hy, z), (cx - hx, cy + hy, z), (cx - hx, cy - hy, z)])
    aneis = [anel(1.512, .137, .082), anel(1.30, .137, .086), anel(1.14, .102, .058), anel(1.00, .098, .052)]
    for a, (p, q) in enumerate(zip(aneis, aneis[1:])):
        for i in range(4):
            if a == 0 and i in (0, 2):
                continue
            g = np.array([[p[i], p[i + 1]], [q[i], q[i + 1]]])
            m.grade(g, 'fogo', np.array([[[p[0, 2], -.1], [p[0, 2], .1]], [[q[0, 2], -.1], [q[0, 2], .1]]]) + [0, .6 * (i % 2)], calor=np.array([(.25, .6, .9)[a], (.6, .9, 1.)[a]])[:, None] * (1 - .3 * (i % 2)), centro=(cx, cy, p[0, 2]), oco=True, **metal)
    g = aneis[-1]
    m.grade(np.array([[g[0], g[1]], [g[3], g[2]]]), 'fogo', np.array([[[.90, -.1], [.90, .1]], [[.99, -.1], [.99, .1]]]), calor=1.6, metal=.5, centro=(cx, cy, 0))

    # Suportes das caudas: saem do casco e afinam até a ponta.
    t = entre(0, 1, n(9))[:, None]
    xs = np.array([.324 if fino else .312, .37, .44, .516])
    fim = np.interp(xs, [.324, .516], [1.772, 1.925])
    z = 1.20 + (fim - 1.20) * t
    cima = np.interp(xs, [.324, .37, .44, .516], [-.196, -.222, -.262, -.283])
    topo = np.where(z < 1.33, cima - .004, cima + ((-.286 if fino else -.2915) - cima) * np.clip((z - 1.33) / (fim - 1.33), 0, 1) ** 1.3)
    chao = np.interp(xs, [.324, .37, .44, .516], [-.455, -.420, -.360, -.312])
    chao = chao + ((-.297 if fino else -.2915) - chao) * np.clip((z - 1.28) / (fim - 1.28), 0, 1) ** 1.15
    X = np.broadcast_to(xs, z.shape)
    cima, baixo = np.stack([X, topo, z], -1), np.stack([X, chao, z], -1)
    eixo = (.42, -.31, 1.5)
    m.grade(cima, 'cima', planta(X, z), centro=eixo)
    m.grade(baixo, 'baixo', planta(X, z), centro=eixo)
    for i in (0, -1):
        q = np.stack([cima[:, i], baixo[:, i]], 1)
        m.grade(q, 'bocal' if i == 0 else 'cima', np.stack([q[..., 2], q[..., 1] - cy + .6], -1) if i == 0 else planta(q[..., 0], q[..., 2]), centro=eixo, metal=.6 if i == 0 else 0)
    q = np.stack([cima[-1], baixo[-1]], 0)
    m.grade(q, 'bocal', np.stack([q[..., 2] - .1, q[..., 1] - cy + .6], -1), centro=eixo, metal=.6)

    # Viga entre os dois bocais: tampo plano, chanfro e lado, com a ponta em V.
    eixo = (0, -.32, 1.5)
    k = lambda z: np.clip((z - 1.28) / .5, 0, 1)
    def linha(x, bisel, chao):
        fim = 1.80 - .7 * x
        z = 1.20 + (fim - 1.20) * t[:, 0]
        y = -.470 + bisel + .125 * k(z) ** 1.2 if chao else -.176 - bisel - .112 * k(z) ** 1.25
        return np.stack([0 * z + x, y, z], -1)
    for chao, recorte in ((False, 'cima'), (True, 'baixo')):
        cantos = [linha(0, 0, chao), linha(.030, 0, chao), linha(.0535 if fino else .064, .022, chao)]
        for a, b in zip(cantos, cantos[1:]):
            q = np.stack([a, b], 1)
            m.grade(q, recorte, planta(q[..., 0], q[..., 2]), centro=eixo)
        if not chao:
            lado = cantos
    q = np.stack([lado[-1], cantos[-1]], 1)
    m.grade(q, 'bocal', np.stack([q[..., 2], q[..., 1] - cy + .6], -1), centro=eixo, metal=.6)
    q = np.array([[c[-1] for c in lado], [c[-1] for c in cantos]])
    m.grade(q, 'bocal', np.stack([q[..., 2] - q[..., 0], q[..., 1] - cy + .6], -1), centro=eixo, metal=.6)


def nave(r):
    m = Malha()
    casco(m, r)
    asas(m, r)
    caudas(m, r)
    motores(m, r)
    return m


# ---------------------------------------------------------------- pintura

# Recorte: começo em metros (u0, v0), tamanho em metros, pontos por metro e canto na folha de 2048 x 1024.
# `u` é sempre o comprimento da nave; por isso o relevo sai certo direto em metros.
LARGO, ALTO = 2048, 1024
MAPA = {
    'cima': (-2.105, 0, 4.21, 1.705, 300, 2, 2),
    'baixo': (-.73, -.002, 2.67, .525, 300, 2, 518),
    'lado': (-2.105, -.005, 1.67, .585, 270, 808, 518),
    'parede': (-.91, -.005, 2.28, .35, 300, 2, 682),
    'bocal': (1.19, -.15, .75, .92, 365, 692, 682),
    'duto': (-.01, 0, .58, .28, 200, 2, 795),
    'cauda-e': (.70, -.335, 1.01, 1.02, 380, 1270, 2),
    'cauda-d': (.70, -.335, 1.01, 1.02, 380, 1659, 2),
    'cauda-i': (.70, -.335, 1.01, 1.02, 380, 1270, 396),
    'fogo': (.89, -.14, .77, .86, 380, 1659, 396),
}
# Claridade da tinta com pó de metal: metade dela sai como brilho largo (ver ship.ts), o resto é fosco.
BASE, MANCHA, BORDA = np.array([.168, .172, .180]), np.array([.096, .099, .105]), np.array([.225, .233, .243])
PORTA = np.array([.046, .043, .037])
suave = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def uv_folha(nome, uv):
    u0, v0, _, _, d, px, py = MAPA[nome]
    return (np.stack([(uv[:, 0] - u0) * d + px, (uv[:, 1] - v0) * d + py], 1)) / [LARGO, ALTO]


class Tela:
    """Um recorte da folha, pintado com folga (3 pontos por ponto) e em metros."""
    FOLGA = 3

    def __init__(self, nome, seme):
        self.nome = nome
        u0, v0, w, h, d, *_ = MAPA[nome]
        self.w, self.h, self.d = int(w * d), int(h * d), d
        k = d * self.FOLGA
        self.u = (u0 + (np.arange(self.w * self.FOLGA) + .5) / k)[None].repeat(self.h * self.FOLGA, 0)
        self.v = (v0 + (np.arange(self.h * self.FOLGA) + .5) / k)[:, None].repeat(self.w * self.FOLGA, 1)
        self.forma = self.u.shape
        self.rng = np.random.default_rng(seme)
        self.cor = np.broadcast_to(BASE, (*self.forma, 3)).copy()
        self.altura = np.zeros(self.forma)
        self.aspero = np.full(self.forma, .46)

    def px(self, pts):
        u0, v0, _, _, d, *_ = MAPA[self.nome]
        return [((u - u0) * d * self.FOLGA, (v - v0) * d * self.FOLGA) for u, v in pts]

    def mascara(self, desenho):
        im = Image.new('L', self.forma[::-1])
        desenho(ImageDraw.Draw(im))
        return np.asarray(im, np.float32) / 255

    def area(self, pts):
        return self.mascara(lambda d: d.polygon(self.px(pts), fill=255))

    def tinta(self, onde, cor):
        onde = onde[..., None]
        self.cor[:] = self.cor * (1 - onde) + np.asarray(cor) * onde

    def camufla(self, onde):
        """Manchas em dois tons: em volta de cada uma, a névoa da pistola deixa um meio-tom."""
        nevoa = suave(.10, .30, gaussian_filter(onde, .022 * self.d * self.FOLGA))
        self.tinta(nevoa * .34 * (1 - onde), MANCHA)
        self.tinta(onde, MANCHA)

    def lascas(self, beira):
        """Quinas gastas pelo uso: a tinta falha e o metal aparece."""
        onde = suave(.007, .001, beira + .004 * self.nuvem(.006)) * suave(-.1, .5, self.nuvem(.035))
        self.tinta(onde * .6, [.40, .40, .40])

    def risco(self, linhas, largura=.0046, fundo=.0018, escuro=.42):
        """Junta entre chapas: uma vala fina, com sujeira dentro."""
        w = max(1, round(largura * self.d * self.FOLGA))
        m = self.mascara(lambda d: [d.line(self.px(l), fill=255, width=w, joint='curve') for l in linhas])
        self.altura -= m * fundo
        self.cor *= 1 - m[..., None] * (1 - escuro)

    def rebites(self, linhas, passo=.021):
        r = .0019 * self.d * self.FOLGA
        pts = []
        for l in linhas:
            for a, b in zip(np.array(l, float), np.array(l, float)[1:]):
                n = int(np.hypot(*(b - a)) / passo)
                pts += [a + (b - a) * (i + .5) / max(n, 1) for i in range(n)]
        m = self.mascara(lambda d: [d.ellipse((x - r, y - r, x + r, y + r), fill=255) for x, y in self.px(pts)])
        self.altura -= m * .0006
        self.cor *= 1 - m[..., None] * .16

    def nuvem(self, escala, estica=(1, 1)):
        """Ruído suave entre -1 e 1; `escala` em metros."""
        k = self.d * self.FOLGA
        passo = [max(1, escala * e * k / 2) for e in estica[::-1]]
        n = [int(np.ceil(s / p)) + 4 for s, p in zip(self.forma, passo)]
        r = zoom(gaussian_filter(self.rng.standard_normal(n), 1), passo, order=1)[:self.forma[0], :self.forma[1]]
        return np.clip(r / (r.std() * 2), -1, 1)

    def uso(self, sujo=1.):
        """Marcas de uso: tom que varia, escorridos no sentido do voo e brilho desigual."""
        a, b, c = self.nuvem(.28), self.nuvem(.03, (7, 1)), self.nuvem(.011)
        self.cor *= (1 + sujo * (.07 * a + .055 * b + .035 * c))[..., None]
        self.aspero += sujo * (.05 * a + .05 * b + .03 * c)

    def fecha(self, cor, relevo):
        """Reduz e cola na folha, com a borda repetida para fora, para não aparecer costura."""
        f = self.FOLGA
        menor = lambda a: a.reshape(self.h, f, self.w, f, *a.shape[2:]).mean((1, 3))
        c, h, r = menor(self.cor), menor(gaussian_filter(self.altura, f * .45)), menor(self.aspero)
        dv, du = np.gradient(h, 1 / self.d)
        n = np.stack([-du, -dv, np.ones_like(du)], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        *_, px, py = MAPA[self.nome]
        a = slice(max(0, py - 2), py + self.h + 2), slice(max(0, px - 2), px + self.w + 2)
        borda = lambda m: np.pad(m, ((2, 2), (2, 2), (0, 0)), 'edge')
        cor[a] = borda(c)
        relevo[a] = borda(np.dstack([n[..., :2] * .5 + .5, np.clip(r, .05, 1)]))


class Foto:
    """Foto de estúdio vista de frente, em metros. Dela sai só o que é tinta e desenho: a luz fica de fora."""

    def __init__(self, imagem, metro, u, v, fora=()):
        """`metro`: pontos por metro. `u`/`v`: funções de metros para pontos da foto. `fora`: áreas a ignorar."""
        rgb = np.asarray(imagem.convert('RGB'), np.float32) / 255
        rgb = rgb ** 2.2
        g = np.stack([gaussian_filter(rgb[..., c], 3) for c in range(3)], -1)
        croma = g / g.sum(-1, keepdims=True) - 1 / 3
        luz = np.log(rgb @ [.3, .59, .11] + 1e-3)
        dentro = Image.fromarray((np.abs(rgb - rgb[:40, :40].mean((0, 1))).sum(-1) > .12).astype(np.uint8) * 255)
        d = ImageDraw.Draw(dentro)
        for pts in fora:
            d.polygon([(u(a), v(b)) for a, b in pts], fill=0)
        dentro = binary_erosion(np.asarray(dentro) > 0, iterations=4)
        self.u, self.v = u, v
        # As manchas da camuflagem são azuladas: a cor as separa da sombra, que o claro e escuro confunde.
        borda = suave(.0005, .0045, croma[..., 1])
        self.mancha = gaussian_filter(suave(.016, .024, croma[..., 2]) * (1 - borda) * dentro, 2)
        fundo = luz - np.log(1 - .36 * self.mancha)
        s = .034 * metro
        peso = gaussian_filter(dentro.astype(np.float32), s) + 1e-4
        self.traco = np.where(dentro, fundo - gaussian_filter(np.where(dentro, fundo, 0), s) / peso, 0)

    def em(self, a, u, v):
        return map_coordinates(a, [self.v(v), self.u(u)], order=1, mode='constant')


def zigue(a, b, n, alto, *, troca=False):
    """Linha em dente de serra entre dois pontos (u, v), com os dentes para trás."""
    a, b = np.array(a, float), np.array(b, float)
    t = np.linspace(0, 1, 2 * n + 1)[:, None]
    p = a + (b - a) * t
    p[1::2, 1 if troca else 0] += alto
    return [tuple(x) for x in p]


def hexa(u, v, a, b):
    return [(u - a, v), (u - a * .5, v - b), (u + a * .5, v - b), (u + a, v), (u + a * .5, v + b), (u - a * .5, v + b), (u - a, v)]


def distancia(t, pts):
    """Distância em metros até uma linha quebrada."""
    d = np.full(t.forma, 9.)
    for (a, b), (c, e) in zip(pts, pts[1:]):
        du, dv = c - a, e - b
        k = np.clip(((t.u - a) * du + (t.v - b) * dv) / (du * du + dv * dv), 0, 1)
        d = np.minimum(d, np.hypot(t.u - a - k * du, t.v - b - k * dv))
    return d


def desenha(t, foto, u, v, forca=1., onde=1.):
    """Passa para a tela as linhas, parafusos e riscos da foto, com o relevo que eles indicam."""
    h = np.clip(foto.em(foto.traco, u, v), -.9, .35) * onde
    t.cor *= np.exp(forca * np.where(h > 0, h * .2, h))[..., None]
    t.altura -= np.clip(-h - .09, 0, .4) * .0042
    t.aspero += np.clip(-h, 0, .4) * .25


def pintar(pasta, m):
    """As duas texturas: cor (claridade real da tinta, sem luz nenhuma) e relevo (inclinação em RG, aspereza em B)."""
    cor, relevo = np.full((ALTO, LARGO, 3), BASE), np.full((ALTO, LARGO, 3), .5)
    k = 1606 / 4.2
    debaixo = [(.72, .36), (1.05, .80), (1.40, .80), (1.72, .38)]
    topo = Foto(Image.open(f'{pasta}/ship_top.png').transpose(Image.Transpose.TRANSPOSE), k,
                lambda z: 879 + z * k, lambda x: 1167.5 - x * k, [debaixo, [(a, -b) for a, b in debaixo]])
    ku, kv = 2168 / 4.2, 535 / 1.25
    perfil = Foto(Image.open(f'{pasta}/ship_side.png'), ku, lambda z: 82 + (z + 2.1) * ku, lambda y: 1123 - (y + .625) * kv)
    bronze, ferro, fuligem = [.092, .085, .073], [.225, .221, .216], [.060, .056, .052]
    lente = [.30, .285, .16]

    # Casco, asas e estabilizadores vistos de cima. As faces de baixo das asas usam o mesmo recorte.
    t = Tela('cima', 1)
    z, x = t.u, t.v
    asa = [(-.25, .58), (.63, 1.70), (.925, 1.70), (1.10, 1.50), (1.31, .78), (1.41, .45)]
    estab = [(1.395, .53), (1.335, .745), (1.67, 1.145), (1.975, 1.145), (2.1, .73), (1.935, .525)]
    ombro = [(-2.1, 0), (-2, .06), (-1.9, .106), (-1.8, .14), (-1.6, .188), (-1.3, .232), (-1.03, .258), (-.81, .515), (-.25, .58)]
    azul = topo.em(topo.mancha, z, x) * suave(.56, .60, x)
    for forca, pts in (
            (1, [(-.80, -.1), (-.78, .06), (-.70, .10), (-.64, .17), (-.54, .19), (-.46, .165), (-.40, .19), (-.28, .175), (-.20, .13), (-.10, .12), (-.06, .05), (-.02, -.1)]),
            (1, [(.06, -.1), (.08, .05), (.16, .085), (.24, .06), (.33, .095), (.43, .085), (.48, .04), (.49, -.1)]),
            (1, [(-.53, .36), (-.47, .44), (-.38, .455), (-.30, .42), (-.20, .46), (-.08, .47), (-.01, .42), (-.06, .35), (-.17, .33), (-.27, .35), (-.36, .33), (-.47, .33)]),
            (1, [(.18, .40), (.24, .34), (.34, .30), (.46, .33), (.60, .30), (.64, .36), (.60, .44), (.63, .52), (.55, .58), (.45, .55), (.38, .60), (.30, .68), (.22, .62), (.20, .52)]),
            (.5, [(.78, .24), (.86, .17), (1.00, .20), (1.10, .28), (1.02, .34), (.88, .32)]),
            (.5, [(-1.80, -.1), (-1.79, .07), (-1.70, .10), (-1.58, .07), (-1.57, -.1)])):
        azul = np.maximum(azul, forca * suave(.38, .62, gaussian_filter(t.area(pts), .024 * t.d * t.FOLGA)))
    t.camufla(azul)
    beira = distancia(t, ombro)
    for area, linha in ((asa, asa[:5]), (estab, estab[1:5]), (None, [(-1.03, .258), (-.81, .515), (-.25, .58)])):
        d = distancia(t, linha)
        t.tinta(suave(.053, .050, d) * (1 if area is None else t.area(area)), BORDA)
        beira = np.minimum(beira, d)
    t.tinta(suave(-1.79, -1.795, z + .02 * np.abs((x / .045) % 2 - 1)) * .7, BORDA)
    vidrado = (z > CABINE[0]) & (z < CABINE[1]) & (x < vidro(z))
    lanterna = np.hypot(z - .735, x - 1.585) < .05
    desenha(t, topo, z, x, onde=suave(.020, .030, beira) * (gaussian_filter(vidrado.astype(float), 9) < .02) * ~lanterna)
    # Chapas de outro lote de tinta, e as tampas escuras das entradas de ar e dos sensores.
    faixa = [(.58, 0), (.60, .091), (1.14, .091), (1.195, 0)]
    losango = [(-.015, .627), (.048, .732), (.131, .635), (.082, .516)]
    for pts, forca in ((faixa, .85), (losango, .7), ([(.41, .37), (.41, .50), (.63, .50), (.63, .37)], .45), (hexa(.384, 0, .028, .026), .9), ([(.68, .145), (.68, .36), (1.12, .36), (1.12, .187), (.95, .145)], .22)):
        t.tinta(t.area(pts) * forca, BORDA)
    tampas = [[*zigue((-.559, .102), (-.559, .207), 3, .014), *zigue((-.431, .207), (-.431, .102), 3, .014)],
              [(-.835, .229), (-.857, .279), (-.777, .279), (-.747, .229)], [(-.647, .320), (-.7135, .400), (-.7135, .425), (-.686, .425), (-.622, .345)],
              [(.546, -.046), (.560, 0), (.546, .046), (.662, .046), (.700, 0), (.662, -.046)], hexa(.336, .434, .034, .030)]
    for pts in tampas:
        t.tinta(t.area(pts) * .92, PORTA)
    t.risco([[*pts, pts[0]] for pts in (*tampas, losango, hexa(.336, .434, .064, .058))] + [faixa], .004, .0016, .35)
    eixo = [(1.1385, .45), (.935, 1.165), (1.0305, 1.1655), (.935, 1.495)]
    t.risco([eixo[:2], eixo[2:], [(1.19, 1.165), (.93, 1.165)], [(1.11, 1.495), (.93, 1.495)], [(-.19, .645), (-.06, .645), (.755, 1.70)]], .008, .003, .2)
    t.risco([[(-.77, .0), (-.70, .145), (-.02, .145), (.30, .145), (.95, .145), (1.13, .187)], [(-.60, .24), (-.42, .25), (-.40, .36), (.28, .36), (.70, .36)], zigue((.545, .0), (.545, .36), 9, .012), zigue((.0, .0), (.0, .36), 9, .012), zigue((1.13, .0), (1.13, .36), 2, .07), [(-1.48, .125), (-1.30, .165), (-1.0, .172), (-.84, .155)]])
    t.rebites([[(-.68, .157), (.92, .157)], [(-.38, .35), (.68, .35)], [(.56, .012), (.56, .35)], [(.80, .06), (1.18, .06)], [(.02, .655), (.77, 1.66)], [(1.05, .55), (.86, 1.14)], [(.92, 1.20), (.855, 1.47)], [(1.44, .60), (1.86, .60)]])
    t.tinta(t.mascara(lambda d: d.line(t.px([(.872, 1.36), (.847, 1.45)]), fill=255, width=round(.010 * t.d * t.FOLGA))), lente)
    # Calor e fuligem perto dos bocais.
    quente = suave(1.24, 1.34, z) * np.maximum(suave(.034, .030, x), suave(.322, .326, x) * suave(.375, .365, x))
    t.tinta(quente * .85, fuligem)
    t.cor *= (1 - .34 * suave(1.0, 1.36, z) * suave(.52, .30, x) * (.65 + .35 * t.nuvem(.05, (8, 1))))[..., None]
    t.uso(1.3)
    t.lascas(np.maximum(beira, suave(-.25, -.5, z)))
    aro = (z > CABINE[0] - .012) & (z < CABINE[1] + .012) & (x < vidro(z) + .017) & ~vidrado
    t.tinta(aro * 1., [.14, .098, .048])
    t.aspero[aro] = .38
    t.tinta(vidrado * 1., [.30, .205, .085])
    t.aspero[vidrado] = .07
    t.altura[vidrado] = 0
    t.fecha(cor, relevo)

    # Barriga: portas dos compartimentos e do trem, com bordas em dente de serra.
    t = Tela('baixo', 2)
    z, x = t.u, t.v
    for pts, tom in (([(-.34, 0), (-.34, .165), (.44, .165), (.44, 0)], .96), ([(.50, .19), (.50, .33), (.86, .30), (.86, .19)], 1.05), ([(-.34, .18), (-.34, .41), (.25, .36), (.25, .18)], 1.03)):
        t.cor *= (1 + (tom - 1) * t.area(pts))[..., None]
    t.risco([zigue((-.34, 0), (-.34, .165), 4, -.022), zigue((.44, 0), (.44, .165), 4, .022), [(-.34, .165), (.44, .165)], [(-.36, 0), (.46, 0)]], .006, .0022, .35)
    t.risco([zigue((.50, .19), (.50, .33), 3, -.02), zigue((.86, .19), (.86, .30), 3, .02), [(.50, .19), (.86, .19)], [(.50, .33), (.86, .30)]], .005, .002, .4)
    t.risco([zigue((.96, 0), (.96, .31), 6, .016), zigue((-.42, 0), (-.42, .45), 9, .016), [(.96, .15), (1.34, .15)], [(-.34, .30), (.5, .27)], [(1.18, 0), (1.18, .31)], hexa(1.07, .075, .05, .035), hexa(.68, .09, .07, .045), hexa(.12, .23, .05, .03), hexa(1.26, .22, .04, .03)])
    t.rebites([[(-.32, .152), (.42, .152)], [(-.32, .012), (.42, .012)], [(.98, .30), (1.32, .28)], [(.52, .20), (.84, .20)], [(1.19, .02), (1.19, .29)], [(-.44, .02), (-.44, .44)]])
    t.cor *= (1 - .42 * suave(.95, 1.40, z) * suave(.42, .28, x))[..., None]
    t.tinta(suave(1.24, 1.34, z) * suave(.375, .365, x) * .7, bronze)
    t.uso(1.3)
    t.fecha(cor, relevo)

    # Lados: o desenho vem da foto de perfil, achado pela altura de cada ponto da chapa.
    for nome, seme in (('lado', 3), ('parede', 4)):
        t = Tela(nome, seme)
        pares = [(u, p[:, 1]) for (n, u), p in zip(m.uv, m.p) if n == nome and len(p) > 40]
        onde, alturas = np.vstack([a for a, _ in pares]), np.concatenate([b for _, b in pares])
        y = LinearNDInterpolator(onde, alturas)(t.u[::6, ::6], t.v[::6, ::6])
        y = np.where(np.isnan(y), NearestNDInterpolator(onde, alturas)(t.u[::6, ::6], t.v[::6, ::6]), y)
        y = map_coordinates(y, np.indices(t.forma) / 6, order=1, mode='nearest')
        # Na foto, a tomada de ar e a asa passam na frente da fuselagem: ali o desenho não vale.
        livre = suave(-1.0, -1.06, t.u) if nome == 'lado' else suave(.008, .02, lin([(-.14, -.32), (.1, -.35), (.5, -.42), (.78, -.472), (.95, -.468), (1.25, -.43), (1.4, -.37)])(t.u) - y)
        desenha(t, perfil, t.u, y, onde=livre * suave(0, .02, t.v))
        if nome == 'lado':
            t.risco([[(-1.42, .10), (-1.46, .16), (-1.42, .22), (-.95, .25), (-.92, .18), (-.97, .10), (-1.42, .10)], zigue((-1.785, 0), (-1.785, .5), 8, .02), zigue((-1.36, .42), (-1.36, .6), 2, -.02), [(-1.36, .46), (-.96, .47)]])
            t.rebites([[(-1.41, .112), (-.98, .112)], [(-1.41, .21), (-.96, .238)]])
            t.tinta(suave(-1.79, -1.795, t.u - .02 * np.abs((t.v / .031) % 2 - 1)) * .7, BORDA)
        else:
            t.risco([[(-.44, .09), (.24, .09), (.27, .14), (.24, .22), (-.44, .25), (-.40, .17), (-.44, .09)], [(.45, .10), (.48, .16), (.45, .26)], [(.9, .08), (1.35, .07)]])
            t.rebites([[(-.42, .10), (.23, .10)], [(-.42, .24), (.22, .21)]])
        t.uso(1.2)
        t.fecha(cor, relevo)

    # Caudas.
    for nome, seme in (('cauda-e', 5), ('cauda-d', 6), ('cauda-i', 7)):
        t = Tela(nome, seme)
        z, h = t.u, t.v / np.hypot(1, INCLINA)
        alto = lambda pts: [(a, b * np.hypot(1, INCLINA)) for a, b in pts]
        beira = distancia(t, alto([(.712, -.3), (1.11, .625), (1.435, .625), (1.697, -.3)]))
        t.camufla(perfil.em(perfil.mancha, z, h) * suave(.045, .06, beira) * suave(-.20, -.17, h))
        t.tinta(suave(.056, .053, beira), BORDA)
        letra = (np.abs(z - 1.20) < .065) & (np.abs(h - .245) < .075)
        desenha(t, perfil, z, h, onde=suave(.022, .032, beira) * suave(-.19, -.16, h) * ~letra)
        t.risco([alto([(1.505, -.3), (1.225, .625)]), alto([(1.46, -.182), (1.69, -.182)])], .008, .003, .2)
        t.risco([alto([(.83, -.17), (1.10, .535), (1.45, .535)]), alto([(1.33, .535), (1.56, -.17)]), alto([(.9, -.2), (1.45, -.2)])])
        t.rebites([alto([(.845, -.16), (1.11, .525), (1.235, .525)]), alto([(1.225, .5), (1.43, -.16)]), alto([(1.02, .58), (1.42, .58)])])
        if nome != 'cauda-i':
            s = 1 if nome == 'cauda-e' else -1
            n = [(-.043, -.055), (-.043, .055), (-.020, .055), (.021, -.018), (.021, .055), (.043, .055), (.043, -.055), (.020, -.055), (-.021, .018), (-.021, -.055)]
            t.tinta(t.area(alto([(1.20 + s * a, .245 + b) for a, b in n])) * .92, MANCHA * .5)
            t.tinta(t.mascara(lambda d: d.line(t.px(alto([(1.085, .30), (1.168, .50)])), fill=255, width=round(.013 * t.d * t.FOLGA))), lente)
        t.cor *= (1 - .22 * suave(1.30, 1.68, z) * suave(.1, -.28, h))[..., None]
        t.uso()
        t.lascas(beira)
        t.fecha(cor, relevo)

    # Bocais: metal nu, bronze na dobradiça, fuligem na ponta.
    t = Tela('bocal', 8)
    z, v = t.u, t.v
    t.cor[:] = ferro
    t.aspero[:] = .40
    for meio in (0, .3):
        r = np.abs(v - meio)
        aqui = r < .137
        onda = .012 * np.abs((r / .0315) % 2 - 1)
        t.tinta(aqui * suave(1.435, 1.43, z + onda), bronze)
        t.tinta(aqui * suave(1.475, 1.48, z + onda) * .8, [.165, .160, .158])
        bico = lambda d: [(1.545 + .098 - d, meio), (1.545 - d, meio + .126), (1.545 - d, meio - .126), (1.643 - d, meio)]
        t.risco([bico(.016)[:2], [bico(.016)[3], bico(.016)[2]], zigue((1.43, meio - .126), (1.43, meio + .126), 4, .012), zigue((1.475, meio - .126), (1.475, meio + .126), 4, .012), [(1.30, meio), (1.62, meio)]], .004, .0015, .5)
        t.rebites([[(1.405, meio - .12), (1.405, meio + .12)], [(1.33, meio - .115), (1.56, meio - .115)], [(1.33, meio + .115), (1.56, meio + .115)]])
    lados = v > .44
    t.tinta(lados * .85, fuligem)
    t.risco([[(a, .45), (a, .76)] for a in np.arange(1.25, 1.93, .065)] + [[(1.2, .60), (1.93, .60)]], .004, .0015, .5)
    # O calor escurece a placa em direção à ponta, em manchas, e deixa um azul de metal queimado.
    queima = suave(1.47, 1.62, z + .05 * t.nuvem(.07)) * (~lados)
    t.tinta(queima * .62, [.070, .070, .078])
    t.uso(1.1)
    t.fecha(cor, relevo)

    # Dentro do bocal: ripas queimadas, com as cores que o calor deixa no metal.
    t = Tela('fogo', 9)
    z, v = t.u, t.v
    k = np.clip((1.6 - z) / .5, 0, 1)[..., None]
    t.cor[:] = np.array([.15, .145, .14]) * (1 - k) + np.array([.095, .085, .078]) * k
    # Riscos no sentido do fogo: é por eles que o brilho do motor deixa de ser liso (ver GLOW em ship.ts).
    t.cor *= np.exp(.55 * t.nuvem(.016, (11, 1)) + .30 * t.nuvem(.05, (3, 1)))[..., None]
    t.aspero[:] = .48
    t.risco([[(.9, a), (1.66, a)] for a in np.arange(-.12, .72, .042)], .004, .0026, .4)
    t.risco([[(a, -.14), (a, .72)] for a in (1.14, 1.30, 1.44)], .005, .002, .5)
    # Fundo: as palhetas por onde o fogo passa.
    fundo = z < 1.0
    t.tinta(fundo * 1., [.16, .16, .16])
    t.risco([[(.9, a), (1.0, a)] for a in np.arange(-.10, .11, .0145)], .0055, .003, .12)
    t.risco([[(a, -.14), (a, .14)] for a in (.925, .965)], .005, .003, .2)
    t.uso(2)
    t.fecha(cor, relevo)

    t = Tela('duto', 10)
    t.cor[:] *= (.55 * np.exp(-5 * t.u))[..., None]
    t.aspero[:] = .7
    t.fecha(cor, relevo)
    return cor, relevo


# ---------------------------------------------------------------- oclusão e arquivo


def oclusao(m, raios=96):
    """Quanto do espaço em volta cada vértice enxerga: 0 no fundo de uma fresta, 1 em campo aberto."""
    import bpy  # noqa: F401  (o mathutils só aparece depois dele)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    arvore = BVHTree.FromPolygons(np.vstack(m.p).tolist(), np.vstack(m.f).tolist())
    i = np.arange(raios) + .5
    r, a = np.sqrt(i / raios), i * np.pi * (1 + 5**.5)
    dirs = np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(1 - r * r)], 1)
    partes, antes = [], 0
    for p, f in zip(m.p[::2], m.f[::2]):
        # Mede no meio de cada face e leva para os vértices: bem na borda, a parede de uma fresta pareceria aberta.
        f, antes = f - antes, antes + 2 * len(p)
        ao, peso = np.zeros(len(p)), np.full(len(p), 1e-9)
        for t in f:
            a, b, c = p[t]
            z = np.cross(b - a, c - a)
            z /= np.linalg.norm(z)
            x = np.cross(z, [0, 1, 0] if abs(z[1]) < .9 else [1, 0, 0])
            x /= np.linalg.norm(x)
            o = Vector((a + b + c) / 3 + z * .0015)
            ao[t] += 1 - sum(arvore.ray_cast(o, Vector(d))[0] is not None for d in dirs @ np.stack([x, np.cross(z, x), z])) / raios
            peso[t] += 1
        partes += [ao / peso] * 2
    return np.concatenate(partes)


def gravar(arquivo, m, sombra, cor, relevo):
    """GLB com a nave, o contorno que faz a sombra e as texturas."""
    p, n, f = np.vstack(m.p), np.vstack(m.n), np.vstack(m.f)
    uv = np.vstack([uv_folha(*u) for u in m.uv])
    ao = oclusao(m)
    extra = np.vstack(m.extra)
    cores = np.clip(np.c_[ao, extra[:, 0], extra[:, 1] / 1.6, extra[:, 2]] * 255 + .5, 0, 255).astype(np.uint8)
    # O que fica por dentro não aparece na silhueta.
    cantos = np.vstack(sombra.p)[np.vstack([f for f, (recorte, _) in zip(sombra.f, sombra.uv) if recorte not in ('duto', 'fogo')])]
    ps, inv = np.unique(np.round(cantos.reshape(-1, 3), 4), axis=0, return_inverse=True)
    fs = inv.reshape(-1, 3)
    fs = fs[(fs[:, 0] != fs[:, 1]) & (fs[:, 1] != fs[:, 2]) & (fs[:, 0] != fs[:, 2])]
    bloco, vistas, leitores = b'', [], []

    def junta(a, tipo=None, formato=5126, alvo=None, norm=False):
        nonlocal bloco
        bloco += b'\0' * (-len(bloco) % 4)
        dados = a if isinstance(a, bytes) else a.tobytes()
        vistas.append({'buffer': 0, 'byteOffset': len(bloco), 'byteLength': len(dados), **({'target': alvo} if alvo else {})})
        bloco += dados
        if tipo:
            leitor = {'bufferView': len(vistas) - 1, 'componentType': formato, 'count': len(a) if tipo != 'SCALAR' else a.size, 'type': tipo}
            if norm:
                leitor['normalized'] = True
            if tipo == 'VEC3' and formato == 5126:
                leitor |= {'min': a.min(0).tolist(), 'max': a.max(0).tolist()}
            leitores.append(leitor)
            return len(leitores) - 1
        return len(vistas) - 1

    v = lambda a: junta(a.astype(np.float32), f'VEC{a.shape[1]}', alvo=34962)
    nave_ = {'attributes': {'POSITION': v(p), 'NORMAL': v(n), 'TEXCOORD_0': v(uv), 'COLOR_0': junta(cores, 'VEC4', 5121, 34962, True)},
             'indices': junta(f.astype(np.uint32).ravel(), 'SCALAR', 5125, 34963), 'material': 0}
    contorno = {'attributes': {'POSITION': v(ps)}, 'indices': junta(fs.astype(np.uint32).ravel(), 'SCALAR', 5125, 34963)}
    imagens = [cor] if relevo is None else [cor, relevo]
    material = {'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}
    if relevo is not None:
        material['normalTexture'] = {'index': 1}
    gltf = {
        'asset': {'version': '2.0', 'generator': 'scripts/nave.py'},
        'extensionsUsed': ['EXT_texture_webp'],
        'scene': 0, 'scenes': [{'nodes': [0, 1]}],
        'nodes': [{'name': 'nave', 'mesh': 0}, {'name': 'sombra', 'mesh': 1}],
        'meshes': [{'name': 'nave', 'primitives': [nave_]}, {'name': 'sombra', 'primitives': [contorno]}],
        'materials': [material],
        'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
        'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}, {'sampler': 0, 'source': 1}][:len(imagens)],
        'images': [{'mimeType': tipo, 'bufferView': junta(im)} for im, tipo in zip(imagens, ('image/webp', 'image/jpeg'))],
        'accessors': leitores, 'bufferViews': vistas,
    }
    bloco += b'\0' * (-len(bloco) % 4)
    gltf['buffers'] = [{'byteLength': len(bloco)}]
    texto = json.dumps(gltf, separators=(',', ':')).encode()
    texto += b' ' * (-len(texto) % 4)
    with open(arquivo, 'wb') as s:
        s.write(struct.pack('<4sII', b'glTF', 2, 28 + len(texto) + len(bloco)))
        s.write(struct.pack('<I4s', len(texto), b'JSON') + texto + struct.pack('<I4s', len(bloco), b'BIN\0') + bloco)
    print(f'{arquivo}: {len(f)} triângulos, {len(fs)} na sombra')


def imagem(a, lado, **formato):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8))
    if lado != LARGO:
        im = im.resize((lado, lado * ALTO // LARGO), Image.Resampling.LANCZOS)
    b = io.BytesIO()
    im.save(b, **formato)
    return b.getvalue()


if __name__ == '__main__':
    fotos, saida = sys.argv[1:3]
    cor, relevo = pintar(fotos, nave(1))
    srgb = np.where(cor < .0031308, cor * 12.92, 1.055 * np.clip(cor, 1e-6, 1) ** (1 / 2.4) - .055)
    # nome, detalhe da malha, lado da cor, lado do relevo
    for nome, r, lado, lado_r in (('nave', 1.2, 2048, 2048), ('nave-media', .8, 1536, 1024), ('nave-leve', .5, 1024, 0)):
        gravar(f'{saida}/{nome}.glb', nave(r), nave(.15), imagem(srgb, lado, format='WEBP', quality=96, method=6),
               # O relevo guarda um número em cada cor: o WebP embaralharia os três.
               imagem(relevo, lado_r, format='JPEG', quality=94, subsampling=0) if lado_r else None)
