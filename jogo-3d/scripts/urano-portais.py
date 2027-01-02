"""Portais de Urano: feixes de cristais de gelo, de seis lados e ponta facetada, sobre lajes de gelo escuro.

  NUMBA_NUM_THREADS=2 python urano-portais.py <pasta de trabalho> [formas] [luz] [saida] [gelo]

Tudo é convexo e exato: cada cristal são três pares de faces paralelas, como no quartzo, e uma ponta de seis facetas. Por isso
a luz também sai exata: um raio atravessa cada cristal numa conta só, e o que ele andou lá dentro diz quanto perdeu.
Escreve em public/mundos/urano: portais-<nível>.glb, portal-luz-<nível>.webp, cristais.json (as medidas de cada cristal, com
que o shader refaz por dentro o caminho do olhar) e gelo-<nível>.webp (o ladrilho de véus, riscos e casca). A etapa `gelo`
precisa da foto Ice003, da ambientCG (CC0), em <pasta de trabalho>/gelo.
"""
import json
import struct
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from numba import njit, prange
from PIL import Image
from scipy import ndimage

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
from nuvens import SOL  # noqa: E402

TRABALHO = Path(sys.argv[1])
ETAPAS = sys.argv[2:] or ["formas", "luz", "saida", "gelo"]
PASTA = AQUI.parent / "public/mundos/urano"

# Da metade do vão até a borda, em metros (src/config.ts: 5,2 de vão), e a meia largura da janela.
BORDA, LARGO = 2.65, 5.7
# Índice de refração, um pouco acima do gelo para os reflexos de dentro aparecerem. O mesmo de src/worlds/urano/crystal.ts.
VIDRO = 1.38
# Metros por ponto da folha de luz, e o lado dela. São duas folhas, uma em cima da outra: a de baixo é a peça espelhada.
PONTO, FOLHA = 0.15, 1536
# Por nível de qualidade, o raio da menor peça que entra na malha de perto e na de longe.
PORTE = ((2.8, 4.0), (0.6, 1.5), (0, 0.9))
GELO, LAJE = 0, 1


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


class Peca:
    """Um sólido convexo: planos (n, d) com n.p <= d."""

    def __init__(self, tipo, planos, quadro=None, geada=0.0):
        self.tipo, self.planos, self.quadro, self.geada = tipo, np.asarray(planos, float), quadro, geada
        self.faces = faces(self.planos)
        v = np.concatenate([f for f in self.faces if len(f)])
        self.meio = (v.min(0) + v.max(0)) / 2
        self.raio = np.linalg.norm(v - self.meio, axis=1).max()
        self.pontos = v

    def dentro(self, p, folga=0.0):
        return ((p @ self.planos[:, :3].T - self.planos[:, 3]) < folga).all(-1)


def faces(planos):
    """O polígono de cada plano: um quadrado enorme, aparado pelos outros."""
    out = []
    for i, (*n, d) in enumerate(planos):
        n = np.array(n)
        u = unit(np.cross(n, [0, 1, 0] if abs(n[1]) < 0.9 else [1, 0, 0]))
        v = np.cross(n, u)
        poly = n * d + 60 * np.array([u + v, v - u, -u - v, u - v])
        for j, q in enumerate(planos):
            if j == i or not len(poly):
                continue
            e = poly @ q[:3] - q[3]
            novo = []
            for k in range(len(poly)):
                a, b = e[k], e[(k + 1) % len(poly)]
                if a <= 0:
                    novo.append(poly[k])
                if a * b < 0:
                    novo.append(poly[k] + (poly[(k + 1) % len(poly)] - poly[k]) * a / (a - b))
            poly = np.array(novo)
        if len(poly):
            poly = poly[np.linalg.norm(poly - np.roll(poly, 1, 0), axis=1) > 1e-4]
        out.append(poly if len(poly) > 2 else np.zeros((0, 3)))
    return out


def cristal(pe, eixo, longo, meia, sorte, lado=None, afila=0.1, bico=1.0, geada=0.0):
    """`meia`: metade da distância entre faces opostas. `lado`: para onde olha a primeira face; sem ele, ao acaso."""
    a = unit(eixo)
    if lado is None:
        t = sorte.uniform(0, 2 * np.pi)
        x = unit(np.cross(a, [0, 0, 1] if abs(a[2]) < 0.9 else [0, 1, 0]))
        u = np.cos(t) * x + np.sin(t) * np.cross(a, x)
    else:
        u = unit(np.asarray(lado, float) - np.dot(lado, a) * a)
    v = np.cross(a, u)
    pe = np.asarray(pe, float)
    d = meia * np.array([1, 1, 1]) if lado is not None else meia * sorte.uniform(0.82, 1.16, 3)
    alto = bico * d.mean()
    planos = [(*-a, -a @ pe)]
    recuos = []
    for k in range(3):
        n = np.cos(k * np.pi / 3) * u + np.sin(k * np.pi / 3) * v
        for s in (1, -1):
            m = s * n + a * d[k] * afila / longo
            planos.append((*unit(m), (m @ pe + d[k]) / np.linalg.norm(m)))
            # A faceta passa pelo bico, ou corta um pouco antes dele: nenhuma ponta de verdade é igual dos seis lados.
            m = s * n * alto / (d[k] * (1 - afila)) + a
            recuo = sorte.choice([0, 0, 0.12, 0.3, 0.5]) * sorte.uniform(0.5, 1) * alto
            recuos.append(recuo)
            planos.append((*unit(m), (m @ pe + longo - recuo) / np.linalg.norm(m)))
    return Peca(GELO, planos, [*pe, longo, *a, alto, *u, afila, *d, sorte.uniform(0, 1), *recuos[::2], 0, *recuos[1::2], 0], geada)


def laje(meio, rx, rz, grosso, sorte, tomba=(0, 0), lados=9, bisel=(-0.5, 0.25)):
    """Placa de gelo escuro: polígono torto, mais ou menos deitado, com as beiradas cortadas em bisel."""
    c = np.asarray(meio, float)
    cima = unit([np.sin(tomba[0]), 1, np.sin(tomba[1])])
    planos = [(*cima, cima @ c + grosso / 2), (*-cima, -cima @ c + grosso / 2)]
    for i in range(lados):
        t = 2 * np.pi * (i + sorte.uniform(-0.3, 0.3)) / lados
        n = np.array([np.cos(t) / rx, 0, np.sin(t) / rz])
        r = sorte.uniform(0.86, 1.0) / np.linalg.norm(n)
        n = unit(unit(n) + [0, sorte.uniform(*bisel), 0])
        planos.append((*n, n @ c + r * np.hypot(n[0], n[2])))
    return Peca(LAJE, planos)


# ---------------------------------------------------------------- as formas

def invade(p):
    """Algum pedaço da peça entra na janela, de cantos redondos, ou passa da frente da borda no caminho da nave?"""
    for f in p.faces:
        for i in range(len(f)):
            q = f[i] + (f[(i + 1) % len(f)] - f[i]) * np.linspace(0, 1, 24)[:, None]
            # A face grande pode passar por dentro sem que a beirada dela passe.
            q = np.concatenate([f.mean(0) + k * (q - f.mean(0)) for k in (1, 0.75, 0.5, 0.25)])
            x, y, z = np.abs(q[:, 0]), np.abs(q[:, 1]), q[:, 2]
            if (((x / LARGO) ** 4 + (y / (BORDA + 0.1)) ** 4 < 1) | ((x < 3.4) & (y < BORDA + 0.1))).any() or ((x < 3.3) & (y < 4.6) & (z > 1.9)).any() or ((x < 4) & (np.abs(z) > 5.2)).any():
                return True
    return False


def fica(p, menor):
    """A peça entra na malha em que a menor tem raio `menor`? As lajes fecham o que há debaixo da janela: delas ficam também as menores."""
    return p.raio >= menor * (1 if p.tipo == GELO else 0.6)


def eixo(lado, frente=0.0):
    """Direção de um cristal que pende `lado` graus para a direita e `frente` graus para a câmera."""
    a, b = np.radians(lado), np.radians(frente)
    return [np.sin(a) * np.cos(b), np.cos(a) * np.cos(b), np.sin(b)]


def verga(s):
    """A borda de cima: cristais grossos deitados, que se cruzam por cima da janela. A face chata de baixo é onde se bate."""
    out = []
    grossos = [(1.45, 21, 1.82), (1.25, -23, 1.76)]
    vira = s.choice([-1, 1])
    for i, (m, giro, frente) in enumerate(grossos):
        gira = np.radians(vira * (giro + s.uniform(-3, 3)))
        a = np.array([np.cos(gira), np.sin(np.radians(s.uniform(-0.8, 0.8))), np.sin(gira)]) * (1 if np.sin(gira) > 0 else -1)
        # A quina da frente passa por `frente` no meio da janela, e a ponta sai para quem vem.
        meio = np.array([0, BORDA + s.uniform(-0.03, 0.05) + m, frente - m / np.cos(np.pi / 6) / np.cos(gira)])
        longo = s.uniform(4.3, 5.6)
        out.append(cristal(meio - a * 8.2, a, 8.2 + longo, m, s, lado=[0, 1, 0], afila=0.0, bico=s.uniform(0.9, 1.3)))
    # Atrás, uma fileira deles fecha a borda até o fundo.
    for z in (-0.6, -2.6):
        m = s.uniform(0.95, 1.1)
        out.append(cristal([-7.4, BORDA + 0.06 + m, z], [1, 0, s.uniform(-0.05, 0.05)], 14.8, m, s, lado=[0, 1, 0], afila=0.0))
    # Um toco grosso em cima do cruzamento, e outros menores em volta.
    toco = lambda p: unit([0.1 * p[0] + s.normal(0, 0.3), 0.5 + s.normal(0, 0.2), 0.75])
    return out + brota(s, 5, lambda: [s.uniform(-4.5, 4.5), s.uniform(4.3, 5.4), s.uniform(-1.0, 0.2)], toco, (2.4, 4.0), (0.6, 1.15))


def peitoril(s):
    """A borda de baixo: uma laje larga, com cristais curtos deitados nela, meio enterrados, em touceiras."""
    out = laminas([0.4, -BORDA - 0.52, -1.3], 9.2, 3.5, 0.85, s, (0, 0))
    x = -5.8
    while x < 5.8:
        m = s.uniform(0.28, 0.5) * s.choice([1, 1, 1.6])
        gira, longo = np.radians(s.uniform(-65, 65)), s.uniform(1.8, 4.4)
        a = [np.sin(gira), 0, np.cos(gira)]
        frente = s.uniform(1.0, 2.3) if abs(x) < 3.4 else s.uniform(1.2, 3.4)
        out.append(cristal([x - a[0] * longo * 0.6, -BORDA - m + s.uniform(-0.02, 0.06), frente - a[2] * longo], a, longo, m, s, lado=[0, 1, 0], afila=0.0, bico=s.uniform(0.8, 1.4), geada=s.uniform(0, 0.2)))
        x += m * s.uniform(0.9, 1.7) if s.random() < 0.65 else s.uniform(1.0, 2.2)
    return out


def laminas(meio, rx, rz, grosso, s, tomba, curva=0.0):
    """Uma laje de xisto: folhas empilhadas que sobem nas pontas como uma casca (`curva`, em radianos), umas mais saídas que as
    outras. Cada folha são trechos que acompanham a curva e o contorno dela."""
    out, meio = [], np.asarray(meio, float)
    n = int(s.integers(3, 5))
    cortes = (np.arange(1, n) + s.uniform(-0.35, 0.35, n - 1)) / n * grosso
    for a, b in zip([0, *cortes], [*cortes, grosso]):
        k = int(np.clip(round(2 * rx / s.uniform(3.2, 5.0)), 2, 5))
        onde = np.linspace(-1, 1, k + 1) + np.r_[0, s.uniform(-0.2, 0.2, k - 1), 0] / k
        solta = meio + [s.uniform(-0.4, 0.4), (a + b) / 2 - grosso / 2, s.uniform(-0.25, 0.05)]
        # Os vizinhos dividem o plano do corte entre eles, e a folha lê inteiriça; o lábio dela pende para a frente ou foge.
        torto, labio = s.uniform(-0.2, 0.2, k + 1), s.uniform(-0.7, 0.2)
        for i, (x0, x1) in enumerate(zip(onde, onde[1:])):
            x, meia = (x0 + x1) / 2, (x1 - x0) / 2 * rx
            giro = tomba[0] - curva * x
            cima = unit([np.sin(giro), 1, np.sin(tomba[1])])
            # Um trecho aqui e ali se soltou e afundou um pouco.
            c = solta + [x * rx, (curva * x / 2 - tomba[0]) * x * rx - 0.12 * (curva > 0 and s.random() < 0.15), 0]
            planos = [(*cima, cima @ c + (b - a) / 2 + 0.01), (*-cima, -cima @ c + (b - a) / 2 + 0.01), (0, 0, -1, rz * 0.9 - c[2])]
            # A frente segue o contorno da folha, com um canto lascado aqui e ali.
            frente, cai = rz * (1 - 0.75 * x ** 4) * s.uniform(0.99, 1) - abs(labio) * (b - a) / 2, 3 * x ** 3 * rz / rx
            lados = [([1, 0, torto[i + 1]], meia + 0.01), ([-1, 0, -torto[i]], meia + 0.01), ([cai, labio, 1], frente)]
            # A folha acaba em cunha, não em tábua serrada.
            if i in (0, k - 1):
                lados.append(([1 if i else -1, s.uniform(0.3, 1.2), 0.5], meia * 0.75))
            if s.random() < 0.2:
                corte = s.uniform(0.5, 1.2)
                lados.append(([cai + s.choice([-1, 1]) * corte, s.uniform(-0.4, 0.4), 1], frente + corte * meia - s.uniform(0.1, 0.35)))
            for m, d in lados:
                planos.append((*unit(m), (np.dot(m, c) + d) / np.linalg.norm(m)))
            out.append(Peca(LAJE, planos))
    return out


def pedestal(s):
    """Lajes empilhadas, do peitoril até bem abaixo do mar mais fundo: compridas, cada uma tombada para um lado, mais largas embaixo."""
    # Um miolo maciço fecha o que sobrar entre uma lâmina e outra; o pé dele, mais largo, está sempre debaixo do mar.
    miolo = lambda y, rx, grosso: laje([0, y, -1.3], rx, 3.1, grosso, s, lados=14, bisel=(0, 0))
    out, y = [miolo((-BORDA - 18) / 2, 9.5, 17 - BORDA), miolo(-16, 15.5, 5)], -BORDA - 0.75
    while y > -17:
        grosso = s.uniform(1.0, 2.2)
        fundo = -BORDA - y
        meia = 8 + 1.1 * max(0, fundo - 5)
        n = 1 if fundo < 1 else int(s.integers(2, 4))
        for i in range(n):
            x = (-1 + (2 * i + 1) / n) * meia + s.uniform(-1.5, 1.5)
            rx, rz = meia / n * s.uniform(1.3, 1.8 if n > 1 else 1.4), s.uniform(3.3, 4.6)
            frente = 1.62 if abs(x) - rx < 3.6 and fundo < 2.4 else 1.95 + min(fundo * 0.24, 2.4) + s.uniform(0, 1.6)
            out += laminas([x, y - grosso / 2, frente - rz * 0.95], rx, rz, grosso, s, np.radians([(s.uniform(-5, 5) - 9 * np.clip(x / 7, -1, 1)) * (fundo > 1.5), s.uniform(-3, 9)]), curva=s.uniform(0.05, 0.35) * (fundo > 1.5))
        y -= grosso * s.uniform(0.6, 0.85)
    return [p for p in out if not invade(p)]


def montes(s):
    """Dos dois lados da janela, ninhos de lâminas de onde os cristais brotam: cada uma sobe para fora e pende para quem vem."""
    out = []
    for lado in (-1, 1):
        y = -s.uniform(1.6, 2.3)
        while y > -10:
            fundo, grosso = -1.9 - y, s.uniform(1.0, 2.0)
            rx, rz = 3.5 + 0.65 * fundo + s.uniform(-0.3, 0.9), s.uniform(2.6, 3.7)
            x = lado * (6.1 - 1.1 * max(0, fundo - 1.2) + rx + s.uniform(0, 0.7))
            tomba = np.radians([-lado * s.uniform(1, 15), s.uniform(2, 13)])
            out += laminas([x, y - grosso / 2, 3.6 + 0.25 * fundo + s.uniform(-0.8, 1.0) - rz], rx, rz, grosso, s, tomba, curva=s.uniform(0.2, 0.4))
            y -= grosso * s.uniform(0.7, 1.0)
    return [p for p in out if not invade(p)]


def cantos(s):
    """Cristais curtos atravessados nos quatro cantos: sem eles a janela vira uma trave de gol."""
    out = []
    for lado in (-1, 1):
        out += brota(s, 4, lambda: [lado * s.uniform(5.6, 7.0), s.uniform(3.0, 4.2), s.uniform(-0.6, 1.4)], lambda p: unit([-lado * s.uniform(0.2, 0.8), -s.uniform(0.4, 0.9), s.uniform(0.3, 0.9)]), (1.8, 3.4), (0.34, 0.62))
        out += brota(s, 4, lambda: [lado * s.uniform(4.6, 6.4), -3.3, s.uniform(-0.6, 1.4)], lambda p: unit([lado * s.uniform(-0.2, 0.6), 1, s.uniform(0, 0.6)]), (1.3, 2.8), (0.26, 0.5))
    return out


def brota(s, n, onde, para, longo, meia, **mais):
    """Cristais ao acaso: `onde` e `para` sorteiam o pé e a direção, e quem invade o caminho da nave não fica."""
    out = []
    for _ in range(n * 12):
        if len(out) >= n:
            break
        pe = np.array(onde(), float)
        L = s.uniform(*longo)
        c = cristal(pe, para(pe), L, s.uniform(*meia) * (L / np.mean(longo)) ** 0.6, s, afila=s.uniform(0.03, 0.2), bico=s.uniform(0.9, 1.5), **mais)
        if not invade(c):
            out.append(c)
    return out


def colar(s, n=1.0):
    """Cristais médios em volta da janela, virados para quem vem e para fora: escondem o pé dos gigantes."""
    fora = lambda p: unit([0.09 * p[0] + s.normal(0, 0.16), 0.75 + s.normal(0, 0.15), 0.62 + s.normal(0, 0.15)])
    out = brota(s, int(15 * n), lambda: [s.uniform(-7.5, 7.5), s.uniform(4.0, 5.6), s.uniform(-0.6, 0.9)], fora, (3.2, 6.0), (0.42, 0.85))
    for lado in (-1, 1):
        para = lambda p: unit([lado * (0.3 + 0.25 * s.random()), 0.95 + s.normal(0, 0.2), 0.5 + s.normal(0, 0.15)])
        out += brota(s, int(11 * n), lambda: [lado * s.uniform(6.9, 9.5), s.uniform(-4.5, 3.4), s.uniform(-0.5, 1.6)], para, (2.4, 5.2), (0.34, 0.8))
    return out


def batentes(s, n=3):
    """Os lados da janela: colunas grossas quase a prumo, com a face de dentro logo depois da borda."""
    out = []
    for lado in (-1, 1):
        for i in range(n):
            for _ in range(40):
                c = cristal([lado * s.uniform(6.6, 8.2), s.uniform(-5.5, -3.5), 1.3 - 1.5 * i + s.uniform(-0.4, 0.4)], eixo(lado * s.uniform(-7, 9), s.uniform(-3, 8)), s.uniform(8, 13), s.uniform(0.75, 1.3), s, afila=s.uniform(0.04, 0.14), bico=s.uniform(0.9, 1.4))
                if not invade(c):
                    out.append(c)
                    break
    return out


def leque(s, lado, n, pe, abre, longo, meia, frente=(-12, 22), z=(-1.5, 2.0)):
    """Cristais que brotam do lado da janela e pendem para fora, cada vez mais, e mais curtos."""
    out = []
    for i in range(n):
        for _ in range(40):
            k = (i + s.uniform(0, 1)) / n
            x = lado * (pe[0] + (pe[1] - pe[0]) * k)
            c = cristal([x, s.uniform(*pe[2]) - 2.5 * k, s.uniform(*z)], eixo(lado * min(58, abre[0] + (abre[1] - abre[0]) * k + s.uniform(-7, 7)), s.uniform(*frente)),
                        (longo[0] + (longo[1] - longo[0]) * k) * s.uniform(0.75, 1.2), (meia[0] + (meia[1] - meia[0]) * k) * s.uniform(0.75, 1.25), s, afila=s.uniform(0.04, 0.22), bico=s.uniform(0.9, 1.5))
            if not invade(c):
                out.append(c)
                break
    return out


def mudas(s, n, pecas, fundo=False):
    """Cristais miúdos ao pé dos grandes e nas beiradas das lajes: nascem em tufos, de um ponto da superfície que a câmera vê.
    Os do `fundo` só saem do mar quando o vão está alto, e são maiores: quebram o paredão escuro."""
    base = [(f, p.planos[i, :3], p) for p in pecas for i, f in enumerate(p.faces) if len(f) and p.tipo == LAJE and p.planos[i, 1] > -0.3 and p.planos[i, 2] > -0.5]
    area = np.array([np.linalg.norm(sum(np.cross(f[k] - f[0], f[k + 1] - f[0]) for k in range(1, len(f) - 1))) * (0.5 if m[1] > 0.7 else 1) * (-11.5 < f[:, 1].mean() < -5 if fundo else np.exp(min(0, f[:, 1].mean() + 4) / 3)) for f, m, _ in base])
    lajes = [p for p in pecas if p.tipo == LAJE]
    out = []
    for _ in range(n * 30):
        if len(out) >= n:
            break
        f, nrm, p = base[s.choice(len(base), p=area / area.sum())]
        at = s.dirichlet(np.ones(len(f))) @ f
        if at[2] < 0.5 or (abs(at[0]) < 3.4 and at[1] > -4.8) or any(q is not p and q.dentro(at, -0.05) for q in lajes):
            continue
        a = unit(0.35 * nrm + unit([np.clip(at[0] * 0.1, -0.5, 0.5), 0.8, 0.4]) + s.normal(0, 0.25, 3))
        longo = s.uniform(2.4, 6) if fundo else 0.7 + 4.2 * s.random() ** 2.2
        for _ in range(int(s.integers(2, 6))):
            L = longo * s.uniform(0.45, 1)
            c = cristal(at - a * 0.3 + s.normal(0, 0.12 * longo, 3) * [1, 0.3, 1], unit(a + s.normal(0, 0.28, 3)), L, L * s.uniform(0.1, 0.19) + 0.04, s, afila=s.uniform(0, 0.25), bico=s.uniform(0.9, 1.6), geada=s.uniform(0, 0.5) * (L < 2))
            if not invade(c) and any(q.dentro(np.array(c.quadro[:3]), 0.05) for q in lajes):
                out.append(c)
    return out


def bate(pecas, o, d):
    """Quanto um raio anda até a primeira peça."""
    perto = np.inf
    for p in pecas:
        a, b = p.planos[:, :3] @ d, p.planos[:, 3] - p.planos[:, :3] @ o
        if (b[np.abs(a) < 1e-12] < 0).any():
            continue
        t0, t1 = max((b[a < 0] / a[a < 0]).max(initial=-np.inf), 0), (b[a > 0] / a[a > 0]).min(initial=np.inf)
        if t1 > t0 > 0:
            perto = min(perto, t0)
    return perto


def coroa(s, crista, lista):
    """Os gigantes em cima da verga: (x, z, graus, comprimento, meia largura). Sorteia de novo enquanto um deles descer na janela
    ou sobrar fresta no caminho da nave até a altura `crista`."""
    for _ in range(400):
        out = [cristal([x + s.uniform(-0.5, 0.5), 3.3, z], eixo(g + s.uniform(-4, 4), s.uniform(-3, 5)), L * s.uniform(0.95, 1.08), m, s, afila=s.uniform(0.04, 0.12), bico=s.uniform(0.95, 1.3)) for x, z, g, L, m in lista]
        v = np.concatenate([p.pontos for p in out])
        alto = min(v[(v[:, 0] >= x) & (v[:, 0] < x + 1), 1].max(initial=0) for x in np.arange(-2.5, 2.5))
        tapa = lambda y: [bate(out, np.array([x, y, 60.0]), np.array([0, 0, -1.0])) < np.inf for x in np.arange(-2.6, 2.7, 0.4)]
        if alto > crista and not any(tapa(1.7) + tapa(2.6)) and all(all(tapa(y)) for y in np.arange(4.8, crista, 0.7)):
            return out
    raise SystemExit(f"sem coroa até {crista} m")


def enraiza(c, pecas):
    """Estica o cristal para baixo até o pé entrar numa laje: nenhum fica solto no ar. Os deitados já estão no peitoril. Os de cima
    da janela nascem uns dos outros, e dos menores some o que mostra o corte do pé."""
    if c.tipo == LAJE or abs(c.quadro[5]) < 0.1:
        return c
    pe, a = np.array(c.quadro[:3]), np.array(c.quadro[4:7])
    # Não só o meio do pé: a beirada da frente também, senão ele fura a parede e aparece por baixo.
    frente = unit(np.array([0, 0, 1]) - a[2] * a) * c.quadro[12] * 0.8
    if pe[1] > 2:
        return c if c.raio > 3.5 or any(o is not c and o.dentro(pe + frente, 0.05) for o in pecas) else None
    for mais in np.arange(0, 7, 0.5):
        q = pe - mais * a
        if all(any(l.tipo == LAJE and l.dentro(w, folga) for l in pecas) for w, folga in ((q, -0.15), (q + frente, 0.1))):
            k = 1 + c.quadro[11] * mais / c.quadro[3]
            quadro = [*q, c.quadro[3] + mais, *c.quadro[4:11], 1 - (1 - c.quadro[11]) / k, *(k * np.array(c.quadro[12:15])), *c.quadro[15:]]
            return Peca(GELO, np.vstack([[*-a, -a @ q], c.planos[1:]]), quadro, c.geada)
    return None


def forma(i):
    s = np.random.default_rng(100 + i)
    p = verga(s) + peitoril(s) + pedestal(s) + montes(s) + cantos(s) + batentes(s)
    if i == 0:  # o leque do quadro-alvo: três gigantes em cima
        p += coroa(s, 11.6, [(-3.4, 0.0, 8, 14.2, 1.8), (0.2, -0.5, 7, 17.0, 1.95), (3.9, 0.0, -2, 14.8, 1.75), (-1.0, 0.9, 1, 8.6, 1.1), (2.4, 1.0, 7, 7.2, 0.95)]) + colar(s)
        for lado in (-1, 1):
            p += leque(s, lado, 7, (8, 12.5, (-5, -2)), (2, 44), (12, 6.5), (1.15, 0.8), z=(-1.2, 1.8))
            p += leque(s, lado, 11, (7.5, 13.5, (-5.5, -2.5)), (4, 56), (5.5, 3.5), (0.6, 0.42), z=(1.2, 3.8))
    elif i == 1:  # dois colossos cruzados
        p += coroa(s, 11.4, [(-5.0, 0.5, 27, 17.5, 1.85), (5.2, -0.8, -25, 18.0, 1.95), (0.3, -0.4, 3, 12.8, 1.6), (-2.2, -0.9, -4, 12.4, 1.3), (2.6, 0.7, 4, 10.4, 1.25)]) + colar(s, 1.2)
        for lado in (-1, 1):
            p += leque(s, lado, 8, (7.6, 12.5, (-5, -2)), (10, 64), (11, 6.5), (1.15, 0.75), z=(-1.0, 2.0))
            p += leque(s, lado, 11, (7.5, 13.5, (-5.5, -2.5)), (8, 66), (5, 3.2), (0.56, 0.4), z=(1.2, 3.8))
    elif i == 2:  # órgão: colunas esguias, quase paralelas, todas pendendo para o mesmo lado
        p += coroa(s, 11.4, [(x, s.uniform(-0.8, 0.8), 9, 8.8 + 7.6 * np.exp(-((x - 0.2) / 4) ** 2), s.uniform(0.95, 1.35)) for x in np.arange(-6.4, 6.4, 1.45)]) + colar(s, 0.7)
        for lado in (-1, 1):
            p += leque(s, lado, 9, (7.4, 12.5, (-5, -2)), (lado * 9 - 3, lado * 9 + 10), (13.5, 6), (1.0, 0.7), z=(-1.4, 1.4))
            p += leque(s, lado, 11, (7.5, 13.5, (-5.5, -2.5)), (0, 34), (5.5, 3), (0.56, 0.4), z=(1.2, 3.8))
    else:  # drusa: baixa, larga, espinhada para todo lado
        p += coroa(s, 8.2, [(x, s.uniform(-0.7, 0.4), 9 * x, 7.4 - 0.1 * abs(x), s.uniform(1.05, 1.55)) for x in (-5.4, -3.4, -1.6, 0.1, 1.9, 3.8, 5.8)]) + colar(s, 1.5)
        for lado in (-1, 1):
            p += leque(s, lado, 10, (7.4, 12.5, (-4, 0)), (18, 78), (9.5, 7), (1.15, 0.8), z=(-1.2, 1.8))
            p += leque(s, lado, 12, (7.5, 13.5, (-5.5, -2.5)), (10, 72), (5, 3), (0.6, 0.42), z=(1.2, 3.8))
    p = [e for c in p if (e := enraiza(c, p))]
    return p + mudas(s, 96, p) + mudas(s, 56, p, fundo=True)


FORMAS = 4


def formas():
    import pickle
    todas = [forma(i) for i in range(FORMAS)]
    for i, p in enumerate(todas):
        v = np.concatenate([q.pontos for q in p])
        crista = [v[(v[:, 0] >= x) & (v[:, 0] < x + 1), 1].max() for x in np.arange(-2.5, 2.5)]
        print(f"forma {i}: {len(p)} peças, {sum(sum(max(0, len(f) - 2) for f in q.faces) for q in p)} triângulos, crista {min(crista):.1f}, topo {v[:, 1].max():.1f}, largura {np.ptp(v[:, 0]):.0f}", flush=True)
        confere(i, p)
    pickle.dump(todas, open(TRABALHO / "formas.pkl", "wb"))


def confere(i, pecas):
    """As mesmas contas dos testes: a borda que se vê é a que bate e, até nas malhas mais pobres, há o que se ver do mar ao teto."""
    for cima in (1, -1):
        folga = [min(bate(pecas, np.array([x, 0, z]), np.array([0, cima, 0.0])) for z in np.arange(-1.6, 1.7, 0.4)) - 2.6 for x in np.arange(-1.9, 1.95, 0.19)]
        frente = [90 - bate(pecas, np.array([x, cima * y, 90.0]), np.array([0, 0, -1.0])) - 2 for x in np.arange(-1.9, 1.95, 0.19) for y in (3.4, 3.7)]
        ruim = min(folga) < -0.12 or max(folga) > 0.3 or np.abs(frente).max() > 0.7
        print(f"   {'cima ' if cima > 0 else 'baixo'} folga {min(folga):.2f} a {max(folga):.2f}, frente {min(frente):.2f} a {max(frente):.2f} {'RUIM' if ruim else ''}", flush=True)
    v = np.concatenate([p.pontos for p in pecas])
    crista = min(v[(v[:, 0] >= x) & (v[:, 0] < x + 1), 1].max(initial=0) for x in np.arange(-2.5, 2.5))
    for menor in PORTE[0]:
        ficam = [p for p in pecas if fica(p, menor)]
        # O vão mais baixo e o mais alto, e a altura que a nave alcança com folga (src/config.ts).
        furos = [(x, y) for vao in (3.9, 11.8) if crista + vao > 14.9 for x in np.linspace(-2.5, 2.5, 9) for y in (*np.linspace(-vao, -2.95, 13), *np.linspace(2.95, 14.9 - vao, 13))
                 if bate(ficam, np.array([x, y, 90.0]), np.array([0, 0, -1.0])) == np.inf]
        if furos:
            print(f"   RUIM: com peças de {menor} m para cima, furos em", np.round(furos, 1).tolist(), flush=True)


# ---------------------------------------------------------------- a luz

@njit(inline="always", fastmath=True)
def _corta(o, d, P, n):
    """Onde um raio entra e sai de um convexo."""
    t0, t1 = -1e9, 1e9
    for i in range(n):
        a = P[i, 0] * d[0] + P[i, 1] * d[1] + P[i, 2] * d[2]
        b = P[i, 3] - (P[i, 0] * o[0] + P[i, 1] * o[1] + P[i, 2] * o[2])
        if a > 1e-9:
            t1 = min(t1, b / a)
        elif a < -1e-9:
            t0 = max(t0, b / a)
        elif b < 0:
            return 1.0, 0.0
    return t0, t1


@njit(inline="always", fastmath=True)
def _passa(o, d, eu, C, R, P, n, tipo, perde):
    """Quanto da luz que vem por um raio sobra depois de atravessar os cristais do caminho. As lajes não deixam passar nada."""
    T = 1.0
    for s in range(len(R)):
        if s == eu:
            continue
        x, y, z = C[s, 0] - o[0], C[s, 1] - o[1], C[s, 2] - o[2]
        b = x * d[0] + y * d[1] + z * d[2]
        if b < -R[s] or x * x + y * y + z * z - b * b > R[s] * R[s]:
            continue
        t0, t1 = _corta(o, d, P[s], n[s])
        if t1 <= max(t0, 0.0) + 0.01:
            continue
        if tipo[s] == 1:
            return 0.0
        T *= 0.8 * np.exp(-perde[s] * (t1 - max(t0, 0.0)))
        if T < 0.01:
            return 0.0
    return T


@njit(inline="always")
def _dobra(d, n, eta):
    c = -(d[0] * n[0] + d[1] * n[1] + d[2] * n[2])
    k = eta * c - np.sqrt(max(0.0, 1 - eta * eta * (1 - c * c)))
    v = np.empty(3)
    for i in range(3):
        v[i] = eta * d[i] + k * n[i]
    return v


@njit(parallel=True, fastmath=True)
def _ilumina(pts, nrm, dono, C, R, P, n, tipo, perde, sol, ceu, peso, olhos, semente):
    """Por ponto: sol na superfície, claridade de dentro (as duas, no portal e no espelhado) e quanto se vê através."""
    out = np.zeros((len(pts), 5), np.float32)
    for q in prange(len(pts)):
        p, N, eu = pts[q], nrm[q], dono[q]
        o = p + 0.004 * N
        np.random.seed(semente + q)
        for m in range(2):
            L = np.empty(3)
            face = sol[m, 0] * N[0] + sol[m, 1] * N[1] + sol[m, 2] * N[2]
            if face <= 0:
                continue
            soma = 0.0
            for _ in range(4):
                for i in range(3):
                    L[i] = sol[m, i] + 0.05 * (np.random.random() - 0.5)
                soma += _passa(o, L, eu, C, R, P, n, tipo, perde)
            out[q, m] = soma / 4 * (face if tipo[eu] == 1 else 1.0)
        if tipo[eu] == 1:
            soma = 0.0
            for i in range(len(ceu)):
                k = max(0.0, ceu[i, 0] * N[0] + ceu[i, 1] * N[1] + ceu[i, 2] * N[2])
                if k > 0:
                    soma += k * peso[i] * _passa(o, ceu[i], eu, C, R, P, n, tipo, perde)
            out[q, 2] = out[q, 3] = out[q, 4] = soma
            continue
        # O caminho do olhar, dobrado ao entrar no cristal.
        aberto, vistas = 0.0, 0.0
        for v in range(len(olhos)):
            d = p - olhos[v]
            d = d / np.sqrt((d * d).sum())
            frente = -(d * N).sum()
            if frente < 0.03:
                continue
            r = _dobra(d, N, 1 / VIDRO)
            dentro = p - 0.002 * N
            t = max(0.02, _corta(dentro, r, P[eu], n[eu])[1])
            aberto += frente * _passa(dentro + r * t, r, eu, C, R, P, n, tipo, perde)
            vistas += frente
            if v > 0 and out[q, 2] > 0:
                continue
            total = 0.0
            for k in range(3):
                a = t * (0.08, 0.36, 0.75)[k]
                x = dentro + r * a
                w = np.exp(-1.3 * perde[eu] * a)
                total += w
                for m in range(2):
                    fundo = _corta(x, sol[m], P[eu], n[eu])[1]
                    out[q, 2 + m] += w * 0.62 * np.exp(-1.1 * perde[eu] * fundo) * _passa(x, sol[m], eu, C, R, P, n, tipo, perde)
                luz = 0.0
                for i in range(len(ceu)):
                    fundo = _corta(x, ceu[i], P[eu], n[eu])[1]
                    luz += peso[i] * np.exp(-perde[eu] * fundo) * _passa(x, ceu[i], eu, C, R, P, n, tipo, perde)
                out[q, 2] += w * 0.38 * luz
                out[q, 3] += w * 0.38 * luz
            out[q, 2] /= total
            out[q, 3] /= total
        if vistas > 0:
            out[q, 4] = aberto / vistas
    return out


OLHOS = np.array([(0.0, 1.0, 30.0), (0.0, 2.5, 90.0), (0.0, 1.0, 12.0)])
CEU = np.array([(0, 1, 0), (-0.75, 0.55, 0.35), (0.75, 0.55, 0.35), (0, 0.35, 0.94), (0, 0.45, -0.9), (-0.9, 0.05, -0.4), (0.9, 0.05, -0.4), (0, -0.6, 0.8)], float)
CEU /= np.linalg.norm(CEU, axis=1)[:, None]
PESO = np.array([1.2, 1.1, 1.1, 1.0, 1.0, 0.7, 0.7, 0.6]) / 7.4


def visivel(f, n):
    """A câmera voa de frente, pelo meio: face que ela nunca vê não ganha lugar na folha."""
    return any(((np.array([x, y, z]) - f) @ n).max() > 0.02 for x in (-0.8, 0.8) for y in (-5, 0, 5) for z in (2.5, 7, 25, 90))


def enterrada(f, p, pecas):
    """A face inteira está dentro de outras peças?"""
    w = np.random.default_rng(7).dirichlet(np.ones(3) * 0.8, 24)
    pontos = np.concatenate([f * 0.97 + f.mean(0) * 0.03, *(w @ f[[0, k, k + 1]] for k in range(1, len(f) - 1))])
    livre = np.ones(len(pontos), bool)
    for q in pecas:
        if q is not p and np.linalg.norm(q.meio - p.meio) < q.raio + p.raio:
            livre[livre] &= ~q.dentro(pontos[livre])
            if not livre.any():
                return True
    return False


def recortes(todas):
    """Um retângulo na folha para cada face que se vê: lado comprido em pé, em prateleiras, das mais altas para as mais baixas."""
    caixas = []
    for i, pecas in enumerate(todas):
        for j, p in enumerate(pecas):
            for k, f in enumerate(p.faces):
                n = p.planos[k, :3]
                if not len(f) or not visivel(f, n) or enterrada(f, p, pecas):
                    continue
                e = np.roll(f, -1, 0) - f
                u = unit(e[np.linalg.norm(e, axis=1).argmax()])
                v = np.cross(n, u)
                a = np.stack([f @ u, f @ v], 1)
                # Longe do caminho da nave a câmera nunca chega perto: menos pontos.
                metro = PONTO * (1 if np.abs(p.meio[0]) < 9 else 1.3)
                w, h = np.ceil(np.ptp(a, axis=0) / metro).astype(int) + 1
                caixas.append([w, h, i, j, k, u, v, a.min(0), metro])
    for c in caixas:
        if c[0] > c[1]:
            c[0], c[1], c[5], c[6] = c[1], c[0], c[6], c[5]
            c[7] = c[7][::-1]
    return sorted(caixas, key=lambda c: -c[1])


def arruma(caixas, lado):
    x = y = alto = 0
    for c in caixas:
        w, h = c[0] + 3, c[1] + 3
        if x + w > lado:
            x, y, alto = 0, y + alto, 0
        c[9:] = [x + 1, y + 1]
        x, alto = x + w, max(alto, h)
    return y + alto


def luz():
    import pickle
    todas = pickle.load(open(TRABALHO / "formas.pkl", "rb"))
    caixas = recortes(todas)
    alto = arruma(caixas, FOLHA)
    print("folha", FOLHA, "x", alto, len(caixas), "faces", flush=True)
    img = np.zeros((alto, FOLHA, 5), np.float32)
    sol = np.stack([SOL, SOL * [-1, 1, 1]])
    for i, pecas in enumerate(todas):
        t = time.time()
        C, R, tipo = np.array([p.meio for p in pecas]), np.array([p.raio for p in pecas]), np.array([p.tipo for p in pecas])
        n = np.array([len(p.planos) for p in pecas])
        P = np.zeros((len(pecas), n.max(), 4))
        for j, p in enumerate(pecas):
            P[j, :n[j]] = p.planos
        # Cristal pequeno é mais limpo que o grande: a cor de um não pode ser a do outro vezes o tamanho.
        perde = np.array([0.34 / max(p.quadro[12:15]) ** 0.55 if p.tipo == GELO else 0 for p in pecas])
        minhas = [c for c in caixas if c[2] == i]
        pts, nrm, dono, onde = [], [], [], []
        for w, h, _, j, k, u, v, canto, metro, x0, y0 in minhas:
            p = pecas[j]
            g, c = np.mgrid[-1:h + 1, -1:w + 1]
            a = (np.stack([c, g], -1).reshape(-1, 2)) * metro + canto
            f = p.faces[k]
            nk = p.planos[k, :3]
            at = a[:, :1] * u + a[:, 1:] * v + nk * p.planos[k, 3]
            # Fora do polígono vale o ponto dele mais perto: a margem do recorte continua a luz da beirada.
            for q, (*m, d) in enumerate(p.planos):
                if q == k:
                    continue
                m = np.array(m)
                lado = m - (m @ nk) * nk
                if (t2 := lado @ lado) > 1e-4:
                    at -= np.maximum(0, at @ m - d + 0.01)[:, None] * lado / t2
            pts.append(at)
            nrm.append(np.repeat(nk[None], len(at), 0))
            dono.append(np.full(len(at), j))
            onde.append(((g + y0) * FOLHA + c + x0).ravel())
        pts, nrm, dono, onde = (np.concatenate(z) for z in (pts, nrm, dono, onde))
        r = np.concatenate([_ilumina(pts[b:b + 40000], nrm[b:b + 40000], dono[b:b + 40000], C, R, P, n, tipo, perde, sol, CEU, PESO, OLHOS, b) for b in range(0, len(pts), 40000)])
        ok = (onde >= 0) & (onde < alto * FOLHA)
        img.reshape(-1, 5)[onde[ok]] = r[ok]
        print(f"  forma {i}: {len(pts) / 1e6:.2f} M pontos, {time.time() - t:.0f} s", flush=True)
    np.savez(TRABALHO / "luz.npz", img=img.astype(np.float16))
    pickle.dump([(c[2], c[3], c[4], c[5], c[6], c[7], c[8], c[9], c[10]) for c in caixas], open(TRABALHO / "recortes.pkl", "wb"))
    print("luz", [np.percentile(img[..., k][img[..., k] > 0], [10, 50, 90]).round(2).tolist() for k in range(5)])


# ---------------------------------------------------------------- o que o jogo lê

def saida():
    import pickle
    todas = pickle.load(open(TRABALHO / "formas.pkl", "rb"))
    lugar = {(i, j, k): r for i, j, k, *r in pickle.load(open(TRABALHO / "recortes.pkl", "rb"))}
    img = np.load(TRABALHO / "luz.npz")["img"].astype(np.float32)
    alto = img.shape[0]
    lado = int(np.ceil(alto / 64)) * 64
    img = np.pad(img, ((0, lado - alto), (0, 0), (0, 0)))
    # Em cima o portal, embaixo o espelhado: sol, claridade de dentro e transparência.
    junta = np.concatenate([img[..., [0, 2, 4]], img[..., [1, 3, 4]]])
    junta = np.sqrt(np.clip(junta, 0, 1))
    im = Image.fromarray((junta * 255 + 0.5).astype(np.uint8))
    for nivel, k in enumerate((4.6, 2.3, 1.45)):
        im.resize((round(FOLHA / k), round(2 * lado / k)), Image.BOX).save(PASTA / f"portal-luz-{nivel}.webp", quality=(80, 84, 84)[nivel], method=6)
    medidas, dono = [], {}
    for i, pecas in enumerate(todas):
        for j, peca in enumerate(pecas):
            dono[i, j] = len(medidas)
            medidas.append([round(float(x), 3) for x in (peca.quadro if peca.tipo == GELO else peca.planos[0])])
    (PASTA / "cristais.json").write_text(json.dumps(medidas, separators=(",", ":")))

    def malha(i, menor, todos):
        """As peças da forma `i` de raio maior que `menor`, fechadas ou só com as faces que se veem."""
        p, n, uv, c, q = [], [], [], [], []
        for j, peca in enumerate(todas[i]):
            if not fica(peca, menor):
                continue
            quem = dono[i, j]
            for k, f in enumerate(peca.faces):
                r = lugar.get((i, j, k))
                if not len(f) or not (r or todos):
                    continue
                if r:
                    u, v, canto, metro, x0, y0 = r
                    t = ((np.stack([f @ u, f @ v], 1) - canto) / metro + [x0 + 0.5, y0 + 0.5]) / [FOLHA, lado]
                else:
                    # Sem lugar na folha: só aparece nas lascas.
                    t = np.ones((len(f), 2))
                b = len(p)
                p += list(f)
                n += [peca.planos[k, :3]] * len(f)
                uv += list(t)
                c += [[quem & 255, quem >> 8, int(255 * peca.geada), 255 * (peca.tipo == GELO)]] * len(f)
                q += [[b, b + a, b + a + 1] for a in range(1, len(f) - 1)]
        p, n, uv, c, q = (np.array(a) for a in (p, n, uv, c, q))
        # O sentido das pontas: a normal manda.
        g = np.cross(p[q[:, 1]] - p[q[:, 0]], p[q[:, 2]] - p[q[:, 0]])
        vira = (g * n[q[:, 0]]).sum(1) < 0
        q[vira] = q[vira][:, [0, 2, 1]]
        return p, n, uv, c.astype(np.uint8), q

    for nivel, (perto, longe) in enumerate(PORTE):
        malhas = []
        for i in range(len(todas)):
            malhas += [(f"portal{i}", *malha(i, perto, True)), (f"portal{i}-longe", *malha(i, longe, False))]
        print(nivel, [len(m[-1]) for m in malhas], "triângulos", flush=True)
        bruto = TRABALHO / f"portais-{nivel}.glb"
        glb(bruto, malhas)
        subprocess.run(["npx", "--yes", "@gltf-transform/cli@4.5.1", "meshopt", str(bruto), str(PASTA / bruto.name), "--level", "high"], check=True, stdout=subprocess.DEVNULL)
    for f in sorted([*PASTA.glob("portais-*"), *PASTA.glob("portal-*"), *PASTA.glob("cristais*")]):
        print(f.name, f.stat().st_size // 1024, "kB")


def gelo():
    """Ladrilho do gelo: véus de bolhas, riscos e a inclinação da casca. Os riscos vêm de uma foto da ambientCG (Ice003, CC0), na pasta `gelo`."""
    def estica(a, b=1, c=99):
        x, y = np.percentile(a, [b, c])
        return np.clip((a - x) / (y - x), 0, 1)

    borra = lambda a, s: ndimage.gaussian_filter(a, s, mode="wrap")
    foto = np.asarray(Image.open(next((TRABALHO / "gelo").glob("Ice003*_Color.jpg"))).convert("L"), np.float32)
    s = np.random.default_rng(4)
    normal = lambda a: (a - a.mean()) / a.std()
    nuvem = lambda *tamanhos: sum(f * normal(borra(s.normal(size=(1024, 1024)), k)) for k, f in tamanhos)
    # O véu: nuvens de bolhas de todo tamanho, com vazios limpos entre elas.
    v, u = np.mgrid[0:1024, 0:1024].astype(float)
    torto = [14 * nuvem((60, 1), (24, 0.5)) for _ in (0, 1)]
    nevoa = ndimage.map_coordinates(nuvem((80, 1), (36, 0.9), (16, 0.7), (7, 0.5), (3, 0.32), (1.3, 0.2)), [v + torto[0], u + torto[1]], order=1, mode="grid-wrap")
    veu = estica(nevoa + 0.35 * normal(borra(foto, 2)), 2, 99.5)
    fios = estica(np.maximum(0, foto - borra(foto, 3)), 70, 99.8) ** 1.5 * estica(nuvem((50, 1), (20, 0.5)), 40, 85)
    # A casca: amassada em vincos, mais compridos ao longo do cristal, com trechos quase lisos. Só a inclinação de través, com 0,5 no plano.
    vinco = lambda *k: 1 - np.abs(nuvem((k, 1)))
    alto = 26 * vinco(60, 30) + 9 * vinco(26, 13) + 3 * vinco(9, 5) + 0.8 * vinco(3.5, 2)
    bruta = 0.25 + 1.5 * estica(nuvem((60, 1), (25, 0.7)), 35, 95)
    casca = np.clip(0.5 + 0.15 * bruta * normal(np.roll(alto, -1, 1) - np.roll(alto, 1, 1)), 0, 1)
    junta = np.dstack([veu, fios, casca])
    for nivel, lado in enumerate((256, 512, 1024)):
        Image.fromarray((junta * 255 + 0.5).astype(np.uint8)).resize((lado, lado), Image.BOX).save(PASTA / f"gelo-{nivel}.webp", quality=78, method=6)


def glb(caminho, malhas):
    """Arquivo glTF com uma malha por nome: posição, normal, lugar na folha e, na cor, o número do cristal e a geada."""
    blob, vistas, leituras, saem = b"", [], [], []

    def poe(x, componente, tipo, alvo, **mais):
        nonlocal blob
        vistas.append(dict(buffer=0, byteOffset=len(blob), byteLength=x.nbytes, target=alvo))
        leituras.append(dict(bufferView=len(vistas) - 1, componentType=componente, count=len(x), type=tipo, **mais))
        blob += x.tobytes() + b"\0" * (-x.nbytes % 4)
        return len(leituras) - 1

    for nome, p, n, uv, c, q in malhas:
        p = p.astype("<f4")
        atributos = dict(
            POSITION=poe(p, 5126, "VEC3", 34962, min=p.min(0).tolist(), max=p.max(0).tolist()),
            NORMAL=poe(n.astype("<f4"), 5126, "VEC3", 34962),
            TEXCOORD_0=poe(uv.astype("<f4"), 5126, "VEC2", 34962),
            COLOR_0=poe(c, 5121, "VEC4", 34962, normalized=True),
        )
        saem.append(dict(name=nome, primitives=[dict(attributes=atributos, indices=poe(q.astype("<u4").ravel(), 5125, "SCALAR", 34963))]))
    cabeca = json.dumps(dict(asset=dict(version="2.0"), scene=0, scenes=[dict(nodes=list(range(len(saem))))], nodes=[dict(mesh=i, name=m["name"]) for i, m in enumerate(saem)],
                             meshes=saem, accessors=leituras, bufferViews=vistas, buffers=[dict(byteLength=len(blob))])).encode()
    cabeca += b" " * (-len(cabeca) % 4)
    caminho.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(cabeca) + len(blob)) + struct.pack("<II", len(cabeca), 0x4E4F534A) + cabeca + struct.pack("<II", len(blob), 0x4E4942) + blob)


if __name__ == "__main__":
    for etapa in ETAPAS:
        t = time.time()
        globals()[etapa]()
        print(f"{etapa}: {time.time() - t:.0f} s", flush=True)
