import { BufferGeometry, Float32BufferAttribute, Vector3, Vector4 } from 'three';

/**
 * Pedra lapidada: cada faceta é um plano (normal para fora em xyz, distância do centro em w), em metros.
 * A pedra se repete espelhada nos eixos marcados em `fold`, e só o pedaço positivo é descrito. A malha e o
 * caminho da luz por dentro dela (em `glass.ts`) saem da mesma lista.
 */
export interface Gem {
  readonly cuts: readonly Vector4[];
  readonly fold: Vector3;
}

/** Até quantas facetas o shader do vidro aceita. */
export const CUTS = 32;

const DEG = Math.PI / 180;

/** Plano de uma faceta: `turn` em volta do eixo da pedra, `lean` o quanto ela deita (90 = em pé), e um ponto por onde ela passa. */
function cut(turn: number, lean: number, [x, y, z]: readonly number[]): Vector4 {
  const n = new Vector3(Math.cos(turn * DEG) * Math.sin(lean * DEG), Math.sin(turn * DEG) * Math.sin(lean * DEG), Math.cos(lean * DEG));
  return new Vector4(n.x, n.y, n.z, n.x * x + n.y * y + n.z * z);
}

/**
 * Coração de 1,2 m, com o contorno do jogo original: dois círculos e uma ponta. A metade direita é convexa; a outra é o espelho dela.
 * De fora para dentro: cinta, facetas baixas, facetas grandes (entre duas baixas), facetas altas e mesa.
 */
export function heart(): Gem {
  const [r, cx, cy] = [0.354, 0.25, 0.2];
  // Ponto do contorno na direção `a`; dos flancos para baixo a reta vai até a ponta.
  const edge = (a: number, z: number, inset = 0) => [cx + Math.cos(a * DEG) * (r - inset), cy + Math.sin(a * DEG) * (r - inset), z];
  const around = [-45, -14, 16, 45, 74, 103, 131];
  const between = [-45, -30, 1, 30.5, 59.5, 88.5, 117];
  const cuts = [new Vector4(0, 0, 1, 0.215)];
  for (const a of around) cuts.push(cut(a, 90, edge(a, 0)), cut(a, 52, edge(a, 0.035)), cut(a, 22, edge(a, 0.195, 0.19)));
  for (const a of between) cuts.push(cut(a, 38, edge(a, 0.1, 0.075)));
  return { cuts, fold: new Vector3(1, 0, 1) };
}

/** Cristal de 1,15 m: visto de qualquer lado, o contorno é o hexágono do jogo original, de ponta para cima. */
export function crystal(): Gem {
  const r = 0.5;
  const cuts: Vector4[] = [new Vector4(0, 1, 0, 0.575)];
  for (let i = 0; i < 6; i++) {
    const a = (i * 60 + 30) * DEG;
    const side = (turn: number, lean: number, x: number, y: number) => {
      const [s, c] = [Math.sin(lean * DEG), Math.cos(lean * DEG)];
      cuts.push(new Vector4(Math.cos(turn) * s, c, Math.sin(turn) * s, x * s + y * c));
    };
    side(a, 90, r, 0);
    side(a, 33, r, 0.29);
    // As seis quinas em pé são chanfradas: um fio largo de luz em cada uma.
    side(a + 30 * DEG, 90, r / Math.cos(30 * DEG) - 0.022, 0);
  }
  return { cuts, fold: new Vector3(0, 1, 0) };
}

/** Recorta o plano de cada faceta com todos os outros e espelha o pedaço. Só posições: a normal sai dos planos, no shader. */
export function carve({ cuts, fold }: Gem): BufferGeometry {
  const pos: number[] = [];
  const walls = [...cuts];
  for (const axis of ['x', 'y', 'z'] as const) if (fold[axis]) walls.push(new Vector4(0, 0, 0, 0).setComponent('xyz'.indexOf(axis), -1));
  const flips = [1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => new Vector3(x, y, z)))).filter((s) => (s.x > 0 || fold.x) && (s.y > 0 || fold.y) && (s.z > 0 || fold.z));
  for (const own of cuts) {
    const face = polygon(own, walls);
    for (const s of flips) {
      const p = face.map((v) => v.clone().multiply(s));
      // Espelhar um número ímpar de vezes vira a face do avesso.
      if (s.x * s.y * s.z < 0) p.reverse();
      for (let i = 2; i < p.length; i++) for (const v of [p[0], p[i - 1], p[i]]) pos.push(v.x, v.y, v.z);
    }
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3));
}

/** O que sobra do plano `own` depois de cortado pelas outras paredes, em sentido anti-horário visto de fora. */
function polygon(own: Vector4, walls: readonly Vector4[]): Vector3[] {
  const n = new Vector3(own.x, own.y, own.z);
  const u = new Vector3().crossVectors(Math.abs(n.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0), n).normalize();
  const v = new Vector3().crossVectors(n, u);
  let poly = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => n.clone().multiplyScalar(own.w).addScaledVector(u, a * 3).addScaledVector(v, b * 3));
  for (const w of walls) {
    if (w === own) continue;
    const out = (p: Vector3) => w.x * p.x + w.y * p.y + w.z * p.z - w.w;
    poly = poly.flatMap((p, i) => {
      const q = poly[(i + 1) % poly.length];
      const [a, b] = [out(p), out(q)];
      const keep = a <= 1e-6 ? [p] : [];
      return a <= 1e-6 !== b <= 1e-6 ? [...keep, p.clone().lerp(q, a / (a - b))] : keep;
    });
  }
  // Um canto por onde passam mais de três planos pode sair repetido.
  return poly.filter((p, i) => p.distanceTo(poly[(i + 1) % poly.length]) > 1e-4);
}
