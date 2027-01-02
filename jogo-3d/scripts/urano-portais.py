"""Portais de Urano: feixes de cristais de gelo, de seis lados e ponta facetada, sobre lajes de gelo escuro.

  NUMBA_NUM_THREADS=2 python urano-portais.py <pasta de trabalho> [formas] [luz] [saida] [gelo] [ardosia]

Tudo é convexo e exato: cada cristal são três pares de faces paralelas, como no quartzo, e uma ponta de seis facetas. Por isso
a luz também sai exata: um raio atravessa cada cristal numa conta só, e o que ele andou lá dentro diz quanto perdeu.
Escreve em public/mundos/urano: portais-<nível>.glb, portal-luz-<nível>.webp, cristais.json (as medidas de cada cristal, com
que o shader refaz por dentro o caminho do olhar), gelo-<nível>.webp (o ladrilho de véus, riscos e casca) e ardosia-<nível>.webp
(a pedra das lajes, de lado e de cima). A etapa `gelo` precisa da foto Ice003, da ambientCG (CC0), em <pasta de trabalho>/gelo;
a `ardosia`, das cores e normais de cliff_side e rock_face_03, da Poly Haven (CC0), em <pasta de trabalho>/ardosia.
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
from scipy.spatial import cKDTree

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI))
from nuvens import SOL  # noqa: E402

TRABALHO = Path(sys.argv[1])
ETAPAS = sys.argv[2:] or ["formas", "luz", "saida", "gelo", "ardosia"]
PASTA = AQUI.parent / "public/mundos/urano"

# Da metade do vão até a borda, em metros (src/config.ts: 5,2 de vão), e a meia largura da janela. O contorno dela é um arco, quase
# uma elipse: `ARCO` é o expoente, e 2 seria a elipse exata. No caminho da nave a borda continua onde se bate.
BORDA, LARGO, ARCO = 2.65, 5.7, 2.2
# Índice de refração, um pouco acima do gelo para os reflexos de dentro aparecerem. O mesmo de src/worlds/urano/crystal.ts.
VIDRO = 1.38
# Metros por ponto da folha de luz, e o lado dela. São duas folhas, uma em cima da outra: a de baixo é a peça espelhada.
PONTO, FOLHA = 0.15, 1536
# Por nível de qualidade, o raio do menor cristal e da menor laje que entram na malha de perto e na de longe. As lajes fecham o que há
# debaixo da janela: delas ficam também as menores.
PORTE = (((3.7, 3.7), (3.7, 3.7)), ((0.6, 0.36), (1.5, 0.9)), ((0, 0), (0.9, 0.54)))
GELO, LAJE = 0, 1


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


class Peca:
    """Um sólido convexo: planos (n, d) com n.p <= d. `firme`: faz parte da borda e não precisa de outra que a segure.
    `barriga`: forra a verga por baixo. `canto`: fecha o alto do arco, nesse ângulo do contorno."""

    firme = barriga = False
    canto = None

    def __init__(self, tipo, planos, quadro=None, geada=0.0):
        self.tipo, self.planos, self.quadro, self.geada = tipo, np.asarray(planos, float), quadro, geada
        self.faces = faces(self.planos)
        v = np.concatenate([f for f in self.faces if len(f)])
        self.meio = (v.min(0) + v.max(0)) / 2
        self.raio = np.linalg.norm(v - self.meio, axis=1).max()
        self.pontos = v

    def dentro(self, p, folga=0.0):
        return ((p @ self.planos[:, :3].T - self.planos[:, 3]) < folga).all(-1)

    def anda(self, t):
        """A mesma peça em outro lugar."""
        t = np.asarray(t, float)
        planos = self.planos.copy()
        planos[:, 3] += planos[:, :3] @ t
        nova = Peca(self.tipo, planos, self.quadro and [*(np.array(self.quadro[:3]) + t), *self.quadro[3:]], self.geada)
        nova.firme, nova.barriga, nova.canto = self.firme, self.barriga, self.canto
        return nova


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


def laje(meio, rx, rz, grosso, sorte, tomba=(0, 0), lados=9, bisel=(-0.5, 0.25), lascas=0):
    """Placa de gelo escuro: polígono torto, mais ou menos deitado, com as beiradas cortadas em bisel e `lascas` cantos quebrados."""
    c = np.asarray(meio, float)
    cima = unit([np.sin(tomba[0]), 1, np.sin(tomba[1])])
    planos = [(*cima, cima @ c + grosso / 2), (*-cima, -cima @ c + grosso / 2)]
    for i in range(lados):
        t = 2 * np.pi * (i + sorte.uniform(-0.3, 0.3)) / lados
        n = np.array([np.cos(t) / rx, 0, np.sin(t) / rz])
        r = sorte.uniform(0.86, 1.0) / np.linalg.norm(n)
        n = unit(unit(n) + [0, sorte.uniform(*bisel), 0])
        planos.append((*n, n @ c + r * np.hypot(n[0], n[2])))
    for _ in range(lascas):
        p = Peca(LAJE, planos)
        n = unit([sorte.normal(0, 0.8), sorte.uniform(-0.1, 1), sorte.uniform(-0.1, 1)])
        planos.append((*n, n @ p.meio + ((p.pontos - p.meio) @ n).max() * sorte.uniform(0.62, 0.86)))
    return Peca(LAJE, planos)


# ---------------------------------------------------------------- as formas

def invade(p):
    """Algum pedaço da peça entra na janela, que é um arco, ou passa da frente da borda no caminho da nave?"""
    for f in p.faces:
        for i in range(len(f)):
            q = f[i] + (f[(i + 1) % len(f)] - f[i]) * np.linspace(0, 1, 24)[:, None]
            # A face grande pode passar por dentro sem que a beirada dela passe.
            q = np.concatenate([f.mean(0) + k * (q - f.mean(0)) for k in (1, 0.75, 0.5, 0.25)])
            x, y, z = np.abs(q[:, 0]), np.abs(q[:, 1]), q[:, 2]
            if (((x / LARGO) ** ARCO + (y / (BORDA + 0.1)) ** ARCO < 1) | ((x < 3.4) & (y < BORDA + 0.1))).any() or ((x < 3.3) & (y < 4.6) & (z > 1.9)).any() or ((x < 4) & (np.abs(z) > 5.2)).any():
                return True
    return False


def fica(p, menor, borda):
    """A peça entra na malha em que as menores são `menor`? Com `borda`, a fila que desenha o vão fica inteira: é nela que a nave bate."""
    return (borda and p.firme) or p.raio >= menor[p.tipo]


def ficantes(pecas, menor, borda):
    """As peças de uma malha, sem as que perderam o apoio quando as pequenas saíram."""
    return assenta([p for p in pecas if fica(p, menor, borda)], beirada=False)


def eixo(lado, frente=0.0):
    """Direção de um cristal que pende `lado` graus para a direita e `frente` graus para a câmera."""
    a, b = np.radians(lado), np.radians(frente)
    return [np.sin(a) * np.cos(b), np.cos(a) * np.cos(b), np.sin(b)]


def encosta(c, para, ate=4.0):
    """Empurra a peça na direção `para` até ela tocar o contorno da janela: é a fila delas que desenha o arco. Sem toque, não serve."""
    if invade(c):
        return None
    livre, preso = 0.0, None
    for d in np.arange(0.4, ate, 0.4):
        if invade(c.anda(para * d)):
            preso = d
            break
        livre = d
    if preso is None:
        return None
    for _ in range(4):
        meio = (livre + preso) / 2
        livre, preso = (livre, meio) if invade(c.anda(para * meio)) else (meio, preso)
    return c.anda(para * livre)


def contorno(graus, lado, cima):
    """Um ponto do arco da janela e para onde fica o lado de fora dele."""
    c, b = np.cos(np.radians(graus)), np.sin(np.radians(graus))
    at = np.array([lado * LARGO * c ** (2 / ARCO), cima * (BORDA + 0.1) * b ** (2 / ARCO), 0])
    return at, unit([lado * c / LARGO, cima * b / BORDA, 0])


def quebra(c, s, graus):
    """O mesmo cristal com o pé quebrado de viés: serrado de través, ele lê como tábua."""
    a, pe, giro = np.array(c.quadro[4:7]), np.array(c.quadro[:3]), s.uniform(0, 2 * np.pi)
    u = np.array(c.quadro[8:11])
    n = unit(-a + np.tan(np.radians(s.uniform(*graus))) * (np.cos(giro) * u + np.sin(giro) * np.cross(a, u)))
    nova = Peca(GELO, np.vstack([[*n, n @ pe], c.planos[1:]]), c.quadro, c.geada)
    nova.firme, nova.barriga = c.firme, c.barriga
    return nova


def barriga(s):
    """O que a câmera vê da verga quando passa por baixo dela: cotos quebrados, lado a lado, da fila da frente até o fundo. Sem eles
    sobram as faces de baixo dos deitados, lisas e retas de ponta a ponta."""
    out = []
    # Na frente o deitado fica logo acima: cotos estreitos e pouco tombados, para a face toda deles passar à frente da dele.
    for z, grosso, tomba in ((0.55, (0.35, 0.6), (4, 10)), (-0.35, (0.35, 0.6), (4, 10)), (-1.2, (0.35, 0.6), (4, 10)), (-2.3, (0.5, 0.95), (8, 24)), (-3.4, (0.5, 0.95), (8, 24))):
        x = -5.0 + s.uniform(-0.5, 0.3)
        while x < 5.1:
            m = s.uniform(*grosso)
            a = unit([s.normal(0, 0.09), 1, s.normal(0, 0.09)])
            c = cristal([x, 3, z + s.uniform(-0.25, 0.25)], a, s.uniform(1.3, 1.7), m, s, afila=s.uniform(0, 0.08), bico=0.6)
            c.firme = c.barriga = True
            c = quebra(c, s, tomba)
            out.append(c.anda([0, BORDA + s.uniform(-0.07, 0.05) - c.pontos[:, 1].min(), 0]))
            x += m * s.uniform(1.2, 1.6)
    return out


def verga(s, deitados, vies):
    """A borda de cima: uma fila de cristais grossos de pé, lado a lado, cada um com a altura e o tombo dele. Quem bate, bate no pé
    quebrado deles. Atrás, dois deitados fecham a borda até o fundo, um palmo acima, e um mais fino tapa os claros entre os de pé.
    O último, aonde a batida já não chega, fica mais alto: por baixo dele só se veem os cotos da `barriga`.
    Algumas formas têm também um ou dois `deitados` na frente."""
    out = [cristal([-5.4, 3.55, 0.75], [1, 0, 0], 10.8, 0.6, s, lado=[0, 1, 0], afila=0.0)]
    for z, sobe in ((-0.6, 0.08), (-2.6, 0.45)):
        m = s.uniform(0.95, 1.1)
        out.append(cristal([-7.4, BORDA + sobe + m, z], [1, s.uniform(-0.008, 0.008), s.uniform(-0.05, 0.05)], 14.8, m, s, lado=[0, 1, 0], afila=0.0))
    for i in range(deitados):
        gira, m = np.radians((1 if i else -1) * s.uniform(16, 24)), s.uniform(1.0, 1.35)
        a = np.array([np.cos(gira), s.uniform(-0.02, 0.02), np.sin(gira)]) * (1 if gira > 0 else -1)
        meio = np.array([0, BORDA + 0.05 + m, 1.72 - m / np.cos(np.pi / 6) / np.cos(gira)])
        out.append(cristal(meio - a * 7.4, a, 7.4 + s.uniform(2.6, 5.2), m, s, lado=[0, 1, 0], afila=0.0, bico=s.uniform(0.9, 1.3)))
    x = -4.6 + s.uniform(-0.3, 0.3)
    while x < 4.7:
        m = s.uniform(0.42, 1.0)
        a = unit([0.05 * x + s.normal(0, 0.11), 1, s.uniform(-0.04, 0.1)])
        c = cristal([x, 3, 0], a, s.uniform(1.6, 3.2) + 1.6 * m, m, s, afila=s.uniform(-0.04, 0.08), bico=s.uniform(0.8, 1.4))
        # O canto mais baixo do pé dá a altura, e a quina da frente, o lugar dele: uns mais salientes que os outros.
        c = quebra(c, vies, (6, 28))
        perto = c.pontos[c.pontos[:, 1] < 4.6]
        out.append(c.anda([0, BORDA + s.uniform(-0.07, 0.07) - c.pontos[:, 1].min(), s.uniform(1.45, 1.86) - perto[:, 2].max()]))
        x += m * s.uniform(0.95, 1.35)
    for c in out:
        c.firme = True
    # Tocos menores em cima, entre os gigantes.
    toco = lambda p: unit([0.1 * p[0] + s.normal(0, 0.3), 0.5 + s.normal(0, 0.2), 0.75])
    return out + barriga(vies) + brota(s, 4, lambda: [s.uniform(-4.5, 4.5), s.uniform(4.3, 5.4), s.uniform(-1.0, 0.2)], toco, (2.4, 4.0), (0.6, 1.0))


def peitoril(s):
    """A borda de baixo: lajes desencontradas, cada uma na altura dela, e poucos cristais curtos deitados fora do caminho da nave."""
    out = laminas([0.4, -BORDA - 0.49, -1.3], 9.2, 3.3, 0.85, s, (0, 0))
    x = -5.2
    while x < 5.4:
        rx, rz, grosso = s.uniform(0.8, 1.9), s.uniform(1.3, 2.6), s.uniform(0.22, 0.6)
        c = laje([x, -3, 0], rx, rz, grosso, s, np.radians([s.normal(0, 1.6), s.uniform(-1.5, 1.5)]), lados=int(s.integers(5, 8)), bisel=(-0.2, 0.6), lascas=1)
        frente = s.uniform(1.0, 1.9) if abs(x) - rx < 3.5 else s.uniform(1.2, 3.4)
        out.append(c.anda([0, -BORDA + s.uniform(-0.08, 0.08) - c.pontos[:, 1].max(), frente - c.pontos[:, 2].max()]))
        x += rx * s.uniform(0.9, 1.5)
    for lado in (-1, 1):
        for _ in range(3):
            m, gira, longo = s.uniform(0.2, 0.42), np.radians(s.uniform(-65, 65)), s.uniform(1.4, 3.2)
            a = np.array([np.sin(gira), 0, np.cos(gira)])
            ponta = np.array([lado * s.uniform(3.4, 5.4), -BORDA - m + s.uniform(0.0, 0.08), s.uniform(1.2, 3.0)])
            out.append(cristal(ponta - a * longo, a, longo, m, s, lado=[0, 1, 0], afila=0.0, bico=s.uniform(0.8, 1.4), geada=s.uniform(0, 0.2)))
    return out


def laminas(meio, rx, rz, grosso, s, tomba, curva=0.0):
    """Uma laje de xisto: folhas empilhadas que sobem nas pontas como uma casca (`curva`, em radianos), umas mais saídas que as
    outras. Cada folha são trechos que acompanham a curva e o contorno dela."""
    out, meio = [], np.asarray(meio, float)
    # Uma grossa, outra fina como telha: folha de espessura igual lê como pilha de tábuas.
    fatias = s.dirichlet(np.full(int(s.integers(2, 5)), 1.3)) + 0.08
    cortes = np.cumsum(fatias / fatias.sum())[:-1] * grosso
    for a, b in zip([0, *cortes], [*cortes, grosso]):
        k = int(np.clip(round(2 * rx / s.uniform(2.8, 5.6)), 2, 5))
        onde = np.linspace(-1, 1, k + 1) + np.r_[0, s.uniform(-0.2, 0.2, k - 1), 0] / k
        solta = meio + [s.uniform(-0.4, 0.4), (a + b) / 2 - grosso / 2, s.uniform(-0.25, 0.05)]
        # Os vizinhos dividem o plano do corte entre eles, e a folha lê inteiriça; o lábio dela pende para a frente ou foge.
        torto, labio = s.uniform(-0.55, 0.55, k + 1), s.uniform(-0.9, 0.4)
        for i, (x0, x1) in enumerate(zip(onde, onde[1:])):
            x, meia = (x0 + x1) / 2, (x1 - x0) / 2 * rx
            giro = tomba[0] - curva * x
            cima = unit([np.sin(giro), 1, np.sin(tomba[1])])
            # Um trecho aqui e ali se soltou e afundou um pouco.
            c = solta + [x * rx, (curva * x / 2 - tomba[0]) * x * rx - 0.12 * (curva > 0 and s.random() < 0.15), 0]
            # Atrás também: quem olha para a frente depois de passar vê essa beirada inteira.
            atras = unit([s.uniform(-0.25, 0.25), s.uniform(-0.3, 0.3), -1])
            planos = [(*cima, cima @ c + (b - a) / 2 + 0.01), (*-cima, -cima @ c + (b - a) / 2 + 0.01), (*atras, atras @ c + rz * s.uniform(0.78, 0.95))]
            # A frente segue o contorno da folha, com um canto lascado aqui e ali.
            frente, cai = rz * (1 - 0.75 * x ** 4) * s.uniform(0.93, 1) - abs(labio) * (b - a) / 2, 3 * x ** 3 * rz / rx
            lados = [([1, 0, torto[i + 1]], meia + 0.01), ([-1, 0, -torto[i]], meia + 0.01), ([cai, labio, 1], frente)]
            # A folha acaba em cunha, não em tábua serrada.
            if i in (0, k - 1):
                lados.append(([1 if i else -1, s.uniform(0.3, 1.2), 0.5], meia * 0.75))
            for _ in range(int(s.integers(0, 3))):
                corte = s.uniform(0.4, 1.6)
                lados.append(([cai + s.choice([-1, 1]) * corte, s.uniform(-0.4, 0.4), 1], frente + corte * meia - s.uniform(0.1, 0.6)))
            for m, d in lados:
                planos.append((*unit(m), (np.dot(m, c) + d) / np.linalg.norm(m)))
            out.append(Peca(LAJE, planos))
    return out


def pedestal(s, pende):
    """Lajes empilhadas, do peitoril até bem abaixo do mar mais fundo, que se alargam para baixo como o pé de um morro. Todas pendem
    mais ou menos para o mesmo lado (`pende`), como camadas que já foram um leito só."""
    # Um miolo maciço fecha o que sobrar entre uma lâmina e outra; o pé dele, mais largo, está sempre debaixo do mar.
    miolo = lambda y, rx, grosso: laje([0, y, -1.3], rx, 3.1, grosso, s, lados=14, bisel=(0, 0))
    out, y = [miolo((-BORDA - 18) / 2, 9.5, 17 - BORDA), miolo(-16, 17, 5)], -BORDA - 0.75
    while y > -17:
        grosso = s.choice([0.8, 1.3, 2.0, 3.0]) * s.uniform(0.85, 1.15)
        fundo = -BORDA - y
        meia = 8 + 0.9 * max(0, fundo - 1)
        n = 1 if fundo < 1 else int(s.integers(2, 4))
        for i in range(n):
            x = (-1 + (2 * i + 1) / n) * meia + s.uniform(-1.5, 1.5)
            rx, rz = meia / n * s.uniform(1.2, 1.7), s.uniform(3.3, 4.6)
            frente = 1.62 if abs(x) - rx < 3.6 and fundo < 2.4 else 1.95 + min(fundo * 0.24, 2.4) + s.uniform(0, 1.6)
            tomba = (pende * s.uniform(0.3, 1.3) + np.radians(s.uniform(-5, 5))) * (fundo > 1.5)
            out += laminas([x, y - grosso / 2, frente - rz * 0.95], rx, rz, grosso, s, [tomba, np.radians(s.uniform(-3, 11))], curva=s.uniform(-0.1, 0.15) * (fundo > 1.5))
        y -= grosso * s.uniform(0.6, 0.85)
    return [p for p in out if not invade(p)]


def montes(s, pende):
    """Dos dois lados da janela, os morros de onde os cristais brotam: lâminas que pendem com as do meio e, na encosta de fora,
    penedos inteiros, cada vez mais longe quanto mais fundo. O mar os corta em qualquer altura, e a base sai dele sempre larga."""
    out = []
    for lado in (-1, 1):
        y = -s.uniform(1.5, 2.3)
        while y > -11:
            fundo, grosso = -1.9 - y, s.choice([0.7, 1.2, 1.9, 2.8]) * s.uniform(0.85, 1.15)
            dentro, fora = 6.1 - 1.1 * max(0, fundo - 1.2) + s.uniform(0, 0.7), 11.5 + 0.95 * max(0, fundo) + s.uniform(-1.2, 1.4)
            rx, rz = (fora - dentro) / 2, s.uniform(2.6, 3.9)
            tomba = [pende * s.uniform(0.5, 1.5) + np.radians(s.uniform(-6, 6)), np.radians(s.uniform(0, 15))]
            out += laminas([lado * (dentro + rx), y - grosso / 2, 3.4 + 0.25 * fundo + s.uniform(-1.0, 1.0) - rz], rx, rz, grosso, s, tomba, curva=s.uniform(-0.12, 0.2))
            y -= grosso * s.uniform(0.7, 1.0)
        for y in np.linspace(-3.4, -14, 9):
            rx, grosso = s.uniform(1.6, 3.8), s.uniform(1.2, 3.6)
            x = lado * (11.2 + 0.95 * (-y - 2.5) + s.uniform(-2.5, 1.0))
            out.append(laje([x, y - grosso * 0.3, s.uniform(-1.5, 2.2)], rx, s.uniform(1.6, 3.2), grosso, s, [pende * s.uniform(0.5, 2) + s.normal(0, 0.16), s.uniform(-0.1, 0.35)], lados=int(s.integers(5, 8)), bisel=(-0.4, 0.9), lascas=5))
    return [p for p in out if not invade(p)]


def cantos(s):
    """O arco da janela: nos quatro cantos, cristais e lajes inclinados, empurrados até tocar o contorno."""
    out = []
    for lado in (-1, 1):
        for cima, n in ((1, 9), (-1, 5)):
            for i in range(n):
                for _ in range(12):
                    at, fora = contorno(15 + 62 * (i + s.random()) / n, lado, cima)
                    # Uns sobem pela curva, outros pendem dela; embaixo todos brotam para o alto.
                    sobe = np.array([-fora[1], fora[0], 0]) * (lado if s.random() < 0.6 or cima < 0 else -lado)
                    a = unit(sobe + 0.3 * s.normal(size=3) + [0, 0, 0.35]) if cima > 0 else unit([lado * s.uniform(-0.1, 0.7), 1, s.uniform(0, 0.6)])
                    m, longo = s.uniform(0.3, 0.8), s.uniform(1.7, 3.8)
                    c = encosta(cristal(at + fora * (2.2 + m) - a * longo / 2 + [0, 0, s.uniform(-1.0, 1.5)], a, longo, m, s, afila=s.uniform(0, 0.15), bico=s.uniform(0.9, 1.5)), -fora)
                    if c:
                        c.canto = lado * np.degrees(np.arctan2(at[1] / (BORDA + 0.1), abs(at[0]) / LARGO)) if cima > 0 else None
                        out.append(c)
                        break
        for graus in (30, 48, 64):
            at, fora = contorno(graus + s.uniform(-6, 6), lado, -1)
            c = encosta(laje(at + 2 * fora + [0, 0, s.uniform(-0.8, 1.0)], s.uniform(1.0, 2.0), s.uniform(1.4, 2.4), s.uniform(0.4, 1.1), s, [-lado * np.radians(s.uniform(4, 30)), s.uniform(-0.05, 0.25)], lados=6, bisel=(-0.3, 0.6)), -fora)
            out += [c] if c else []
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
        for p in out:
            p.firme = True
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
    if c.firme or pe[1] > 2 or apoia(c, [l for l in pecas if l.tipo == LAJE]):
        return c
    for mais in np.arange(0, 7, 0.5):
        q = pe - mais * a
        if all(any(l.tipo == LAJE and l.dentro(w, folga) for l in pecas) for w, folga in ((q, -0.15), (q + frente, 0.1))):
            k = 1 + c.quadro[11] * mais / c.quadro[3]
            quadro = [*q, c.quadro[3] + mais, *c.quadro[4:11], 1 - (1 - c.quadro[11]) / k, *(k * np.array(c.quadro[12:15])), *c.quadro[15:]]
            nova = Peca(GELO, np.vstack([[*-a, -a @ q], c.planos[1:]]), quadro, c.geada)
            nova.canto = c.canto
            return nova
    return c if c.raio < 2.2 else None


def deitado(c):
    return c.tipo == GELO and abs(c.quadro[5]) < 0.1


def apoia(c, firmes, beirada=True):
    """O pé do cristal está dentro de uma das peças? Com a `beirada` da frente, que é a que mostraria o corte."""
    pe, a = np.array(c.quadro[:3]), np.array(c.quadro[4:7])
    pontos = [pe, pe + unit(np.array([0, 0, 1]) - a[2] * a) * c.quadro[12] * 0.8] if beirada else [pe]
    return all(any(o is not c and o.dentro(q, 0.05) for o in firmes) for q in pontos)


def assenta(pecas, beirada=True):
    """Só o que se segura: lajes, a borda e, a partir delas, cada cristal com o pé dentro de uma peça que fica. Um cristal preso a outro
    que caiu cai junto: é o que deixava peça solta no ar."""
    firmes = [p for p in pecas if p.tipo == LAJE or p.firme or deitado(p)]
    soltos = [p for p in pecas if p not in firmes]
    while novos := [c for c in soltos if apoia(c, firmes, beirada)]:
        firmes += novos
        soltos = [c for c in soltos if c not in novos]
    return [p for p in pecas if p in firmes]


def so_ponta(c, pecas):
    """Um cristal pequeno quase todo dentro de um maior: a pontinha que sobra fora lê como pirâmide colada na face."""
    if c.tipo == LAJE or c.firme or c.raio > 3:
        return False
    meio = np.array(c.quadro[:3]) + np.linspace(0.05, 0.95, 19)[:, None] * c.quadro[3] * np.array(c.quadro[4:7])
    fora = np.ones(len(meio), bool)
    for q in pecas:
        if q.tipo == GELO and q.raio > c.raio:
            fora &= ~q.dentro(meio)
    return fora.mean() < 0.4


def forma(i):
    s = np.random.default_rng(100 + i)
    pende = np.radians(s.choice([-1, 1]) * s.uniform(8, 15))
    # Sorteio à parte: mexer no viés não muda o resto do portal.
    p = verga(s, (0, 1, 0, 2)[i], np.random.default_rng(500 + i)) + peitoril(s) + pedestal(s, pende) + montes(s, pende) + cantos(s) + batentes(s)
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
    p = assenta([c for c in p if not so_ponta(c, p)])
    # No nível mais simples só ficam os grandes, e o vão voltaria a ser um retângulo: três cristais de cada canto entram na fila da
    # borda, e com eles quem os segura.
    grandes = [q for q in p if fica(q, PORTE[0][0], True) and not q.barriga]
    for lado in (-1, 1):
        for graus in (32, 46, 62):
            canto = [c for c in p if c.canto and c.canto * lado > 0 and c not in grandes]
            c = min(canto, key=lambda c: abs(abs(c.canto) - graus), default=None)
            while c and c not in grandes:
                c.firme = True
                if c.tipo == LAJE:
                    break
                meio = np.array(c.quadro[:3]) + np.linspace(0, 0.75, 4)[:, None] * c.quadro[3] * np.array(c.quadro[4:7])
                # Quem guarda o pé; na falta dele, quem o corpo atravessa.
                seguram = next((qs for onde in (meio[:1], meio) if (qs := [q for q in p if q is not c and q.dentro(onde).any()])), [])
                grandes.append(c)
                c = None if any(q in grandes for q in seguram) else max(seguram, key=lambda q: q.raio, default=None)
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
        folga = [min(bate(pecas, np.array([x, 0, z]), np.array([0, cima, 0.0])) for z in np.arange(-1.5, 1.6, 0.3)) - 2.6 for x in np.arange(-2.5, 2.55, 0.1)]
        frente = [90 - bate(pecas, np.array([x, cima * y, 90.0]), np.array([0, 0, -1.0])) - 2 for x in np.arange(-1.9, 1.95, 0.19) for y in (3.4, 3.7)]
        ruim = min(folga) < -0.04 or max(folga) > 0.14 or np.abs(frente).max() > 0.7
        print(f"   {'cima ' if cima > 0 else 'baixo'} folga {min(folga):.2f} a {max(folga):.2f}, frente {min(frente):.2f} a {max(frente):.2f} {'RUIM' if ruim else ''}", flush=True)
    v = np.concatenate([p.pontos for p in pecas])
    crista = min(v[(v[:, 0] >= x) & (v[:, 0] < x + 1), 1].max(initial=0) for x in np.arange(-2.5, 2.5))
    for menor, borda in zip(PORTE[0], (True, False)):
        ficam = ficantes(pecas, menor, borda)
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
    np.savez(TRABALHO / "luz.npz", img=np.minimum(img, 1).astype(np.float16))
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
    # O quanto a folha encolhe por nível é o que sobra da memória de textura dele, depois do céu e do mar.
    for nivel, k in enumerate((5.3, 2.56, 1.64)):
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
        ficam = ficantes(todas[i], menor, todos)
        for j, peca in enumerate(todas[i]):
            if peca not in ficam:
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
    nevoa = estica(nevoa + 0.35 * normal(borra(foto, 2)), 2, 99.5)
    # As fraturas de dentro: planos quebrados, cada caco com a claridade dele, que escurece para um lado. São elas que dizem vidro; névoa
    # sozinha lê como mármore. Em volta delas, o cristal é limpo.
    def cacos(n, torce):
        p = s.uniform(0, 1024, (n, 2))
        volta = np.concatenate([p + [a, b] for a in (-1024, 0, 1024) for b in (-1024, 0, 1024)])
        onde = np.stack([v + torce * torto[0], 1.0 * u + torce * torto[1]], -1)
        d, k = cKDTree(volta * [0.6, 1]).query(onde.reshape(-1, 2) * [0.6, 1], k=2, workers=2)
        tom, rumo, longe = s.uniform(0, 1, n), s.uniform(0, 2 * np.pi, n), onde.reshape(-1, 2) - volta[k[:, 0]]
        q = k[:, 0] % n
        desce = (longe * np.stack([np.sin(rumo), np.cos(rumo)], -1)[q]).sum(1) / (1024 / n ** 0.5)
        # Um fio claro onde dois cacos se encontram.
        return (tom[q] ** 2 * np.clip(0.65 + 0.7 * desce, 0, 1.4) + 0.5 * np.exp(-(d[:, 1] - d[:, 0]) / 1.2) * tom[q]).reshape(1024, 1024)

    onde = estica(nuvem((90, 1), (40, 0.7)), 35, 90)
    veu = np.clip(0.3 * nevoa + onde * (0.55 * cacos(70, 0.5) + 0.45 * cacos(420, 0.3)), 0, 1)
    fios = estica(np.maximum(0, foto - borra(foto, 3)), 70, 99.8) ** 1.5 * estica(nuvem((50, 1), (20, 0.5)), 40, 85)
    # A casca: amassada em vincos, mais compridos ao longo do cristal, com trechos quase lisos. Só a inclinação de través, com 0,5 no plano.
    vinco = lambda *k: 1 - np.abs(nuvem((k, 1)))
    alto = 26 * vinco(60, 30) + 9 * vinco(26, 13) + 3 * vinco(9, 5) + 0.8 * vinco(3.5, 2)
    bruta = 0.25 + 1.5 * estica(nuvem((60, 1), (25, 0.7)), 35, 95)
    casca = np.clip(0.5 + 0.15 * bruta * normal(np.roll(alto, -1, 1) - np.roll(alto, 1, 1)), 0, 1)
    junta = np.dstack([veu, fios, casca])
    for nivel, lado in enumerate((256, 512, 1024)):
        Image.fromarray((junta * 255 + 0.5).astype(np.uint8)).resize((lado, lado), Image.BOX).save(PASTA / f"gelo-{nivel}.webp", quality=(78, 82, 82)[nivel], method=6)


def ardosia():
    """Ladrilho das lajes: R é a rocha em camadas do corte, B a face de cima, as duas já com o sol no relevo delas (a câmera e o sol não
    mudam), e G a inclinação do corte para o alto. Claridade média: 0,4."""
    le = lambda nome: np.asarray(Image.open(TRABALHO / "ardosia" / nome).convert("RGB").resize((1024, 1024), Image.BOX), np.float32) / 255

    def rocha(nome, eixos, frente):
        cor, n = le(f"{nome}_diff.jpg") ** 2.2 @ [0.3, 0.5, 0.2], le(f"{nome}_nor.jpg") * 2 - 1
        # Só o miúdo: a mancha grande da foto entregaria a repetição.
        cor = cor / ndimage.gaussian_filter(cor, 90, mode="wrap")
        sol = np.maximum(0.06, n @ eixos) / frente
        a = cor ** 0.8 * (0.3 + 0.7 * sol)
        return np.clip(0.4 * a / a.mean(), 0, 1), n

    x, y, z = SOL
    corte, n = rocha("cliff_side", np.array([x, y, z]), z)
    topo, _ = rocha("rock_face_03", np.array([x, -z, y]), y)
    junta = np.dstack([corte, np.clip(0.5 + 0.5 * n[..., 1], 0, 1), topo])
    print("ardósia", [np.percentile(junta[..., k], [5, 50, 95]).round(2).tolist() for k in range(3)])
    for nivel, lado in enumerate((256, 512, 1024)):
        Image.fromarray((junta * 255 + 0.5).astype(np.uint8)).resize((lado, lado), Image.BOX).save(PASTA / f"ardosia-{nivel}.webp", quality=(78, 80, 80)[nivel], method=6)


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
