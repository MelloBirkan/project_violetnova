import { rng } from '../sim/rng';

/**
 * Formas de rocha dos portais. Cada rocha é uma função f(x, y, z), negativa dentro da pedra:
 * blocos grandes cortados por planos, menos o vão, com juntas de fratura que recuam pedaços
 * inteiros. Uma grade transforma a função em malha.
 *
 * Coordenadas da peça: y = 0 é a borda do vão que colide, +z é a frente, virada para a câmera.
 */
export type RockKind = 'upper' | 'lower';

export interface RockMesh {
  position: Float32Array;
  normal: Float32Array;
  /** RGB = claridade assada (oclusão e poeira em cima); A = 1 na borda do vão, 0 longe dela. */
  color: Float32Array;
  index: Uint32Array;
}

export const VARIANTS = 5;

type Field = (x: number, y: number, z: number) => number;
/** Plano: normal (a, b, c) e distância d; dentro quando a·x + b·y + c·z < d. */
type Plane = readonly [number, number, number, number];
interface Rock {
  f: Field;
  /** Claridade do bloco em volta do ponto e quanto ele faz parte da quina lascada do vão. */
  look: (x: number, y: number, z: number) => readonly [tone: number, fresh: number];
  /** Junta mais próxima do ponto. */
  joint: (x: number, y: number, z: number) => Block;
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number, a: number, b: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash(i: number, j: number, k: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440662683) ^ Math.imul(seed, 974711);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x: number, y: number, z: number, seed: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const u = x - i;
  const v = y - j;
  const w = z - k;
  const row = (b: number, c: number) => {
    const a = hash(i, b, c, seed);
    return a + (hash(i + 1, b, c, seed) - a) * u;
  };
  const a = row(j, k) + (row(j + 1, k) - row(j, k)) * v;
  const b = row(j, k + 1) + (row(j + 1, k + 1) - row(j, k + 1)) * v;
  return (a + (b - a) * w) * 2 - 1;
}

const plane = (a: number, b: number, c: number, x: number, y: number, z: number): Plane => {
  const l = Math.hypot(a, b, c);
  return [a / l, b / l, c / l, (a * x + b * y + c * z) / l];
};

const inside = (planes: readonly Plane[]): Field => (x, y, z) => {
  let m = -Infinity;
  for (const p of planes) m = Math.max(m, p[0] * x + p[1] * y + p[2] * z - p[3]);
  return m;
};

const union = (parts: readonly Field[]): Field => (x, y, z) => {
  let m = Infinity;
  for (const p of parts) m = Math.min(m, p(x, y, z));
  return m;
};

/** Bloco entre juntas em volta de um ponto. */
interface Block {
  /** Quanto a face do bloco recua e a claridade dele, de 0 a 1. */
  recess: number;
  tone: number;
  /** Junta mais próxima: distância em metros e normal. */
  gap: number;
  nx: number;
  ny: number;
  nz: number;
}

const block = (): Block => ({ recess: 0, tone: 0, gap: 0, nx: 0, ny: 0, nz: 1 });

/**
 * Juntas: camadas inclinadas de espessura irregular, cada uma partida em blocos por fraturas
 * com inclinação própria. É o que dá os degraus e as quinas da rocha de verdade.
 */
function joints(seed: number, dip: number, layer: number, width: number, tilt: number): (x: number, y: number, z: number, out: Block) => void {
  const c = Math.cos(dip);
  const s = Math.sin(dip);
  /** Célula de divisas irregulares: posição dentro dela (-0,5..0,5), distância e lado da divisa. */
  const cell = { t: 0, d: 0, side: 1 };
  const find = (v: number, key: number) => {
    const edge = (n: number) => n + (hash(n, key, 1, seed) - 0.5) * 0.7;
    let i = Math.floor(v);
    if (v >= edge(i)) i++;
    const lo = edge(i - 1);
    const hi = edge(i);
    cell.t = (v - (lo + hi) / 2) / (hi - lo);
    cell.side = v - lo < hi - v ? -1 : 1;
    cell.d = Math.min(v - lo, hi - v);
    return i;
  };
  const near = (out: Block, d: number, a: number, b: number, z: number) => {
    if (d >= out.gap) return;
    out.gap = d;
    // De volta dos eixos inclinados para os da peça.
    out.nx = c * a - s * b;
    out.ny = s * a + c * b;
    out.nz = z;
  };
  return (x, y, z, out) => {
    const qx = c * x + s * y;
    const qy = -s * x + c * y;
    out.gap = Infinity;
    const j = find((qy + 0.16 * z) / layer, 0);
    const ty = cell.t;
    const lj = Math.hypot(1, 0.16);
    near(out, (cell.d * layer) / lj, 0, cell.side / lj, (0.16 * cell.side) / lj);
    const lean = (hash(j, 7, 2, seed) - 0.5) * 1.1;
    const turn = (hash(j, 8, 2, seed) - 0.5) * 1.2;
    const i = find((qx + lean * qy + turn * z) / width + hash(j, 3, 5, seed) * 9, j + 50);
    const tx = cell.t;
    const li = Math.hypot(1, lean, turn);
    near(out, (cell.d * width) / li, cell.side / li, (cell.side * lean) / li, (cell.side * turn) / li);
    const h = hash(i, j, 3, seed);
    // Cada bloco quebra num plano próprio, nunca paralelo ao vizinho.
    const face = tx * width * (hash(i, j, 11, seed) - 0.5) + ty * layer * (hash(i, j, 12, seed) - 0.5);
    out.recess = clamp01((h < 0.3 ? 0 : (h - 0.3) * 1.43) + face * tilt);
    out.tone = hash(i, j, 31, seed);
  };
}

/** Fundo de todas as rochas. */
const BACK = -2.1;

/** Bloco grande: laterais inclinadas, topo em duas águas e frente quase reta. */
function wedge(r: () => number, o: { x0: number; x1: number; top: number; front: number; lean?: number; apex?: number; slope?: readonly [number, number] }): Field {
  const { x0, x1, top, front, lean = 0.12, apex = 0.5, slope = [0.3, 0.3] } = o;
  const ax = x0 + (x1 - x0) * apex;
  const j = (k: number) => (r() - 0.5) * k;
  const facet = (s: number, x: number, y: number, tip: number) => plane(s * (0.7 + r() * 0.6), tip, 0.8 + r() * 0.5, x, y, front);
  return inside([
    plane(-1, lean + j(0.1), 0.25 + j(0.4), x0, 0, front * 0.5),
    plane(1, lean + j(0.1), 0.25 + j(0.4), x1, 0, front * 0.5),
    plane(j(0.16), j(0.08), 1, (x0 + x1) / 2, 0, front),
    plane(-slope[0], 1, j(0.3), ax, top, 0),
    plane(slope[1], 1, j(0.3), ax, top, 0),
    plane(0, 0, -1, 0, 0, BACK),
    // Quinas lascadas em planos grandes: são elas que pegam luz diferente.
    facet(-1, x0 + 0.5 + r() * 1.6, top * 0.5, 0.1 + r() * 0.3),
    facet(1, x1 - 0.5 - r() * 1.6, top * 0.5, 0.1 + r() * 0.3),
    plane(j(0.9), 0.8, 0.9, ax, top - 1 - r() * 1.4, front),
  ]);
}

/** Miolo no caminho da nave: garante a frente e a altura da rocha que colide. */
const core = (top: number): Field => inside([plane(-1, 0.05, 0.2, -3.6, 0, 1.95), plane(1, 0.05, 0.2, 3.6, 0, 1.95), plane(0, 0, 1, 0, 0, 1.97), plane(0, 0, -1, 0, 0, BACK), plane(0.1, 1, 0, 0, top, 0)]);

interface Look {
  dip: number;
  layer: number;
  width: number;
  /** Meia largura do vão à esquerda e à direita, e o corte dos cantos [para dentro, para baixo]. */
  open: readonly [number, number];
  corner: readonly [number, number, number, number];
  /** Coroa: [x0, x1, topo, frente, ápice, queda à esquerda, queda à direita]. */
  crown: readonly (readonly [number, number, number, number, number, number, number])[];
  /** Pilares: borda de fora, topo e frente de cada um. */
  left: readonly [number, number, number];
  right: readonly [number, number, number];
}

const UPPER: readonly Look[] = [
  {
    // Arco partido, mais alto à esquerda.
    dip: 0.2, layer: 1.9, width: 3.4, open: [6.5, 6.2], corner: [2.4, 2.2, 1.6, 3.2],
    crown: [[-8.4, 3.4, 11.4, 2.3, 0.35, 0.55, 0.35], [0.5, 9, 9.2, 2.15, 0.6, 0.1, 0.55]],
    left: [-11, 7, 3.1], right: [10.4, 5.6, 2.7],
  },
  {
    // Fenda: dois picos com uma rachadura funda no meio.
    dip: -0.28, layer: 2.3, width: 3, open: [6.3, 6.7], corner: [1.2, 3, 2.6, 1.8],
    crown: [[-10.4, -1.2, 14.6, 2.3, 0.5, 1.3, 1.1], [0.6, 9.6, 12, 2.1, 0.6, 1.2, 1]],
    left: [-11.4, 6.4, 2.8], right: [11.8, 5, 3.3],
  },
  {
    // Laje larga e baixa, caída em cima de dois blocos.
    dip: 0.12, layer: 2.2, width: 5, open: [6.7, 6.4], corner: [2, 1.4, 2.2, 3],
    crown: [[-13.2, 12.4, 9.8, 2.35, 0.75, 0.07, 0.2], [-8, 1, 10.4, 1.8, 0.3, 0.4, 0.2]],
    left: [-9.8, 3.4, 3.2], right: [10.6, 4, 2.5],
  },
  {
    // Maciço à direita, pilar fino à esquerda.
    dip: -0.14, layer: 2.6, width: 3.8, open: [6.4, 6.4], corner: [3, 1.8, 1.4, 2.6],
    crown: [[-8, 4, 9, 2.15, 0.6, 0.35, 0.1], [3.4, 12.6, 14.8, 2.4, 0.55, 1.1, 0.7]],
    left: [-8.8, 4, 2.5], right: [13.4, 10.6, 3.6],
  },
  {
    // Ruína em degraus, descendo para a direita.
    dip: 0.1, layer: 1.7, width: 2.8, open: [6.3, 6.6], corner: [1.8, 2.8, 2.8, 2],
    crown: [[-13.4, -4.2, 13, 2.4, 0.55, 0.45, 0.3], [-7, 0.8, 11.2, 2.1, 0.5, 0.1, 0.1], [-1, 7.2, 8.8, 2.3, 0.5, 0.1, 0.1]],
    left: [-13, 8, 3.1], right: [10, 4.6, 3],
  },
];

/** Folga da borda visível: a pedra fica entre -0,1 m e +0,35 m da borda que colide. */
const EDGE = { out: 0.07, recess: 0.27 };

/** Largura da lasca na quina do vão. */
const chip = (big: Block, small: Block) => 0.1 + 0.3 * big.tone + 0.22 * small.tone;

function finish(seed: number, dip: number, layer: number, width: number, body: Field, cut: Field, bounds: Pick<Rock, 'min' | 'max'>): Rock {
  const big = joints(seed, dip, layer, width, 0.5);
  const small = joints(seed + 77, dip * 0.6 - 0.35, layer * 0.5, width * 0.4, 0.9);
  const a = block();
  const b = block();
  const f: Field = (x, y, z) => {
    const inner = body(x, y, z);
    const gap = cut(x, y, z);
    const base = Math.max(inner, gap);
    // Longe da superfície o sinal já está decidido.
    if (base > 0.3 || base < -2.6) return base;
    big(x, y, z, a);
    small(x, y, z, b);
    const side = smooth(Math.abs(x), 2.8, 5);
    const rough = noise(x * 0.7, y * 0.7, z * 0.7, seed) * 0.08;
    // Uns blocos são maciços, outros estão estilhaçados.
    const shatter = a.tone > 0.45 ? b.recess : b.recess * 0.25;
    const face = inner + a.recess * (0.32 + 0.93 * side) + shatter * (0.16 + 0.26 * side) + rough;
    const edge = gap + (a.recess * 0.6 + shatter * 0.4) * (EDGE.recess + 0.5 * side) - EDGE.out + rough * 0.3;
    // A quina do vão está lascada, mais em uns blocos que em outros.
    return Math.max(face, edge, (face + edge) * 0.707 + chip(a, b));
  };
  const look: Rock['look'] = (x, y, z) => {
    big(x, y, z, a);
    small(x, y, z, b);
    return [0.65 * a.tone + 0.35 * b.tone, clamp01(1.25 + cut(x, y, z) / (1.5 * chip(a, b) + 0.5))];
  };
  const joint: Rock['joint'] = (x, y, z) => {
    big(x, y, z, a);
    small(x, y, z, b);
    return a.gap < b.gap ? a : b;
  };
  return { f, look, joint, ...bounds };
}

function upper(v: number): Rock {
  const seed = 101 + v * 17;
  const r = rng(seed);
  const o = UPPER[v];
  const parts = o.crown.map(([x0, x1, top, front, apex, s0, s1]) => wedge(r, { x0, x1, top, front, apex, slope: [s0, s1], lean: 0.1 }));
  for (const [s, [out, top, front]] of [[-1, o.left], [1, o.right]] as const) {
    const [x0, x1] = s < 0 ? [out, -4.4] : [4.4, out];
    parts.push(wedge(r, { x0, x1, top, front, apex: s < 0 ? 0.7 : 0.3, slope: s < 0 ? [0.7, 0.3] : [0.3, 0.7], lean: 0.06 }));
    // O pé do pilar alarga e avança antes de entrar no chão.
    const f = front + 1 + r() * 0.5;
    parts.push(wedge(r, { x0: x0 - (s < 0 ? 1.6 : 0), x1: x1 + (s < 0 ? 0 : 1.6), top: -5.4 - r() * 1.5, front: f, slope: [0.25, 0.25], lean: 0.18 }));
  }
  parts.push(core(8.7));
  const [hl, hr] = o.open;
  const [lx, ly, rx, ry] = o.corner;
  const opening = inside([
    plane((r() - 0.5) * 0.02, 1, 0, 0, 0, 0),
    plane(-1, (r() - 0.5) * 0.12, -0.12, -hl, -4, 2),
    plane(1, (r() - 0.5) * 0.12, -0.12, hr, -4, 2),
    plane(-ly, lx, 0, -hl, -ly, 0),
    plane(ry, rx, 0, hr, -ry, 0),
  ]);
  return finish(seed, o.dip, o.layer, o.width, union(parts), (x, y, z) => -opening(x, y, z), { min: [-14.5, -14.2, -2.4], max: [14.5, 15.6, 5.4] });
}

function lower(v: number): Rock {
  const seed = 907 + v * 23;
  const r = rng(seed);
  const o = UPPER[(v * 2 + 1) % VARIANTS];
  const jit = (k: number) => (r() - 0.5) * k;
  const parts = [
    core(2.2),
    wedge(r, { x0: -8.6, x1: 8.6, top: 2.2, front: 2.2, slope: [0.02, 0.02] }),
    // Degraus que avançam para a frente até virar o pé da encosta.
    wedge(r, { x0: -7 + jit(3), x1: 2.5 + jit(4), top: -1.5 + jit(0.8), front: 3.1 + jit(0.5), slope: [0.12, 0.35], apex: 0.4 }),
    wedge(r, { x0: -1.5 + jit(4), x1: 8 + jit(2), top: -2.3 + jit(0.9), front: 3.5 + jit(0.6), slope: [0.35, 0.1], apex: 0.6 }),
    wedge(r, { x0: -9.5, x1: 3 + jit(5), top: -4.1 + jit(1), front: 4.5 + jit(0.6), slope: [0.15, 0.3], lean: 0.3 }),
    wedge(r, { x0: -3 + jit(5), x1: 9.5, top: -4.9 + jit(1), front: 4.9 + jit(0.6), slope: [0.3, 0.15], lean: 0.3 }),
  ];
  const [a0, a1] = [3.1 + r() * 1.2, 3.1 + r() * 1.2];
  const [s0, s1] = [0.3 + r() * 0.5, 0.3 + r() * 0.5];
  // Sela: reta onde a nave passa, subindo em direção aos pilares.
  const cut: Field = (x, y) => y - Math.min(1.9, Math.max(0, (-x - a0) * s0, (x - a1) * s1));
  return finish(seed, o.dip * 0.8, o.layer * 0.85, o.width, union(parts), cut, { min: [-11.5, -8.6, -2.4], max: [11.5, 2.4, 6.2] });
}

/** Malha da peça. `cell` é o tamanho do menor pedaço de rocha, em metros. */
export function rockMesh(kind: RockKind, variant: number, cell: number): RockMesh {
  return extract(kind === 'upper' ? upper(variant) : lower(variant), cell);
}

/** As juntas às vezes deixam pontas finas e lascas soltas no ar: fica só o maior pedaço, sem as pontas. */
function keepLargest(grid: Float32Array, steps: readonly number[]): void {
  for (let n = 0; n < grid.length; n++) {
    if (grid[n] >= 0) continue;
    let around = 0;
    for (const s of steps) around += Number(grid[n - s] < 0) + Number(grid[n + s] < 0);
    if (around < 3) grid[n] = 1;
  }
  const label = new Int32Array(grid.length);
  const stack = new Int32Array(grid.length);
  let best = 0;
  let bestSize = 0;
  for (let start = 0, id = 0; start < grid.length; start++) {
    if (grid[start] >= 0 || label[start]) continue;
    label[start] = ++id;
    stack[0] = start;
    let size = 0;
    for (let top = 1; top > 0; size++) {
      const n = stack[--top];
      for (const s of steps)
        for (const m of [n - s, n + s])
          if (grid[m] < 0 && !label[m]) {
            label[m] = id;
            stack[top++] = m;
          }
    }
    if (size > bestSize) [best, bestSize] = [id, size];
  }
  for (let n = 0; n < grid.length; n++) if (label[n] !== best) grid[n] = Math.max(grid[n], 1);
}

/** Ponto que melhor encosta em todos os planos que passam pela célula: é a quina viva da rocha. */
function sharpest(acc: Float32Array, o: number, m: readonly number[]): readonly [number, number, number] {
  const soft = 0.06 * acc[o + 12];
  const [a, b, c, d, e, f] = [acc[o + 3] + soft, acc[o + 4], acc[o + 5], acc[o + 6] + soft, acc[o + 7], acc[o + 8] + soft];
  const x = acc[o + 9] - ((a - soft) * m[0] + b * m[1] + c * m[2]);
  const y = acc[o + 10] - (b * m[0] + (d - soft) * m[1] + e * m[2]);
  const z = acc[o + 11] - (c * m[0] + e * m[1] + (f - soft) * m[2]);
  const [A, B, C] = [d * f - e * e, c * e - b * f, b * e - c * d];
  const det = a * A + b * B + c * C;
  return [
    (A * x + B * y + C * z) / det,
    (B * x + (a * f - c * c) * y + (b * c - a * e) * z) / det,
    (C * x + (b * c - a * e) * y + (a * d - b * b) * z) / det,
  ];
}

/** Superfície por "dual contouring": um vértice por célula atravessada, em cima da quina. */
function extract(rock: Rock, cell: number): RockMesh {
  const { f, min, max } = rock;
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const sy = nx;
  const sz = nx * ny;
  const grid = new Float32Array(sz * nz);
  for (let k = 0, n = 0; k < nz; k++)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, n++) grid[n] = f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);

  keepLargest(grid, [1, sy, sz]);

  // Por célula: soma dos pontos (3), produtos das normais (6), normal · ponto (3) e contagem.
  const acc = new Float32Array(sz * nz * 13);
  const steps = [1, sy, sz];
  const quads: number[] = [];
  const p = [0, 0, 0];
  const g = [0, 0, 0];
  const row = new Float64Array(13);
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const n = i + j * sy + k * sz;
        const inA = grid[n] < 0;
        for (let axis = 0; axis < 3; axis++) {
          if (inA === grid[n + steps[axis]] < 0) continue;
          p[0] = min[0] + i * cell;
          p[1] = min[1] + j * cell;
          p[2] = min[2] + k * cell;
          // Procura o ponto exato; `lo` fica sempre do lado de dentro da pedra.
          let lo = inA ? p[axis] : p[axis] + cell;
          let hi = inA ? p[axis] + cell : p[axis];
          let v = 0;
          for (let it = 0; it < 4; it++) {
            p[axis] = (lo + hi) / 2;
            const t = f(p[0], p[1], p[2]);
            if (t < 0) [lo, v] = [p[axis], t];
            else hi = p[axis];
          }
          p[axis] = lo;
          if (v === 0) v = f(p[0], p[1], p[2]);
          if (v < -0.1) {
            // O sinal saltou: a superfície aqui é a própria junta.
            const e = rock.joint(p[0], p[1], p[2]);
            [g[0], g[1], g[2]] = [e.nx, e.ny, e.nz];
          } else {
            const h = 0.02;
            g[0] = f(p[0] + h, p[1], p[2]) - v;
            g[1] = f(p[0], p[1] + h, p[2]) - v;
            g[2] = f(p[0], p[1], p[2] + h) - v;
          }
          const l = Math.hypot(g[0], g[1], g[2]) || 1;
          const [a, b, c] = [g[0] / l, g[1] / l, g[2] / l];
          const d = a * p[0] + b * p[1] + c * p[2];
          row.set([p[0], p[1], p[2], a * a, a * b, a * c, b * b, b * c, c * c, a * d, b * d, c * d, 1]);
          const u = steps[(axis + 1) % 3];
          const w = steps[(axis + 2) % 3];
          const q = [n, n - u, n - u - w, n - w];
          for (const e of q) for (let m = 0; m < 13; m++) acc[e * 13 + m] += row[m];
          if (!inA) q.reverse();
          quads.push(q[0], q[1], q[2], q[3]);
        }
      }

  const sum = new Float32Array(sz * nz * 3);
  for (let n = 0; n < sz * nz; n++) {
    const o = n * 13;
    const count = acc[o + 12];
    if (!count) continue;
    const at = [n % nx, Math.floor(n / sy) % ny, Math.floor(n / sz)];
    const m = [acc[o] / count, acc[o + 1] / count, acc[o + 2] / count];
    const d = sharpest(acc, o, m);
    // O vértice não sai da própria célula, senão a malha se cruza.
    for (let a = 0; a < 3; a++) {
      const lo = min[a] + at[a] * cell;
      sum[n * 3 + a] = Math.min(lo + cell * 1.05, Math.max(lo - cell * 0.05, m[a] + d[a]));
    }
  }
  const ids = new Int32Array(sz * nz).fill(-1);
  const cells: number[] = [];
  const index: number[] = [];
  const e = (a: number, b: number, k: number) => sum[b * 3 + k] - sum[a * 3 + k];
  const emit = (a: number, b: number, c: number) => {
    const x = e(a, b, 1) * e(a, c, 2) - e(a, b, 2) * e(a, c, 1);
    const y = e(a, b, 2) * e(a, c, 0) - e(a, b, 0) * e(a, c, 2);
    const z = e(a, b, 0) * e(a, c, 1) - e(a, b, 1) * e(a, c, 0);
    // A câmera vem sempre da frente, pelo meio: o que ela nunca vê não vira triângulo.
    const px = sum[a * 3];
    const side = 14 * Math.abs(y) - x * px;
    if (side + z * (120 - sum[a * 3 + 2]) < 0 && side - z * sum[a * 3 + 2] < 0) return;
    for (const v of [a, b, c]) {
      if (ids[v] < 0) ids[v] = cells.push(v) - 1;
      index.push(ids[v]);
    }
  };
  for (let q = 0; q < quads.length; q += 4) {
    const [a, b, c, d] = [quads[q], quads[q + 1], quads[q + 2], quads[q + 3]];
    // Divide pela diagonal mais curta: a quina fica limpa.
    const ac = e(a, c, 0) ** 2 + e(a, c, 1) ** 2 + e(a, c, 2) ** 2;
    const bd = e(b, d, 0) ** 2 + e(b, d, 1) ** 2 + e(b, d, 2) ** 2;
    if (ac < bd) (emit(a, b, c), emit(a, c, d));
    else (emit(a, b, d), emit(b, c, d));
  }

  const position = new Float32Array(cells.length * 3);
  cells.forEach((c, v) => position.set(sum.subarray(c * 3, c * 3 + 3), v * 3));
  const normal = normals(position, index);
  const solid = (i: number, j: number, k: number) => i >= 0 && k >= 0 && i < nx && j < ny && k < nz && grid[i + Math.max(j, 0) * sy + k * sz] < 0;
  return { position, normal, color: bake(rock, position, normal, cell, solid), index: Uint32Array.from(index) };
}

function normals(position: Float32Array, index: readonly number[]): Float32Array {
  const out = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const e = (k: number, m: number) => position[k + m] - position[a + m];
    const n = [e(b, 1) * e(c, 2) - e(b, 2) * e(c, 1), e(b, 2) * e(c, 0) - e(b, 0) * e(c, 2), e(b, 0) * e(c, 1) - e(b, 1) * e(c, 0)];
    for (const v of [a, b, c]) for (let m = 0; m < 3; m++) out[v + m] += n[m];
  }
  for (let v = 0; v < out.length; v += 3) {
    const l = Math.hypot(out[v], out[v + 1], out[v + 2]) || 1;
    for (let m = 0; m < 3; m++) out[v + m] /= l;
  }
  return out;
}

const RAYS = (() => {
  const g = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: 16 }, (_, i) => {
    const y = 1 - ((i + 0.5) * 2) / 16;
    const r = Math.sqrt(1 - y * y);
    return [Math.cos(i * g) * r, y, Math.sin(i * g) * r] as const;
  });
})();

function bake(rock: Rock, position: Float32Array, normal: Float32Array, cell: number, solid: (i: number, j: number, k: number) => boolean): Float32Array {
  const color = new Float32Array((position.length / 3) * 4);
  const reach = [0.9, 1.9, 3.4].map((d) => Math.max(1, d / cell));
  for (let v = 0; v < position.length; v += 3) {
    const [x, y, z] = [position[v], position[v + 1], position[v + 2]];
    const [nx, ny, nz] = [normal[v], normal[v + 1], normal[v + 2]];
    // Em células da grade, um pouco para fora da superfície.
    const gx = (x - rock.min[0]) / cell + nx * 0.5;
    const gy = (y - rock.min[1]) / cell + ny * 0.5;
    const gz = (z - rock.min[2]) / cell + nz * 0.5;
    let open = 0;
    let total = 0;
    let near = 0;
    for (const [a, b, c] of RAYS) {
      const w = a * nx + b * ny + c * nz;
      if (w < 0.05) {
        if (solid(Math.round(gx + a * 1.5), Math.round(gy + b * 1.5), Math.round(gz + c * 1.5))) near++;
        continue;
      }
      total += w;
      let free = true;
      for (const d of reach) if (solid(Math.round(gx + a * d), Math.round(gy + b * d), Math.round(gz + c * d))) free = false;
      if (free) open += w;
    }
    const ao = open / total;
    const ridge = clamp01((6 - near) / 4);
    const [tone, fresh] = rock.look(x - nx * 0.15, y - ny * 0.15, z - nz * 0.15);
    const dust = smooth(ny, 0.5, 0.85);
    const l = (0.2 + 0.8 * ao) * ((0.5 + 0.7 * tone) * (1 - dust) + 1.35 * dust) * (1 + 0.3 * ridge);
    color.set([l * (1 + 0.02 * dust), l, l * (1 - 0.05 * dust), fresh], (v / 3) * 4);
  }
  return color;
}

const ICO_T = (1 + Math.sqrt(5)) / 2;
const ICO_V = [[-1, ICO_T, 0], [1, ICO_T, 0], [-1, -ICO_T, 0], [1, -ICO_T, 0], [0, -1, ICO_T], [0, 1, ICO_T], [0, -1, -ICO_T], [0, 1, -ICO_T], [ICO_T, 0, -1], [ICO_T, 0, 1], [-ICO_T, 0, -1], [-ICO_T, 0, 1]];
const ICO_F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];

/** Pedras caídas em volta do pé da rocha, com y = 0 no chão. Escondem a emenda com a poeira. */
export function rubbleMesh(variant: number, count: number): RockMesh {
  const r = rng(555 + variant * 31);
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  for (let s = 0; s < count; s++) {
    const big = s < 5;
    const size = big ? 0.8 + r() * 0.9 : 0.22 + 0.5 * r() ** 2;
    const sideways = big || r() < 0.55;
    const x = (r() < 0.5 ? -1 : 1) * (sideways ? 5.5 + r() * 7.5 : r() * 6);
    const z = 3 + r() * (big ? 2 : 5);
    // Uma bola cortada por planos ao acaso: pedra com faces e quinas.
    const planes = Array.from({ length: 7 }, () => {
      const [a, b, c] = [r() - 0.5, r() - 0.5, r() - 0.5];
      const l = Math.hypot(a, b, c);
      return [a / l, b / l, c / l, 0.45 + r() * 0.4] as const;
    });
    const spin = r() * 6;
    const tone = 0.75 + r() * 0.4;
    const dirs = ICO_V.map((v) => v.slice());
    const faces: number[][] = [];
    const mids = new Map<string, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      let m = mids.get(key);
      if (m === undefined) mids.set(key, (m = dirs.push([0, 1, 2].map((k) => (dirs[a][k] + dirs[b][k]) / 2)) - 1));
      return m;
    };
    for (const [a, b, c] of ICO_F) {
      if (!big) {
        faces.push([a, b, c]);
        continue;
      }
      const [d, e, g] = [mid(a, b), mid(b, c), mid(c, a)];
      faces.push([a, d, g], [d, b, e], [g, e, c], [d, e, g]);
    }
    const base = position.length / 3;
    for (const v of dirs) {
      const l = Math.hypot(v[0], v[1], v[2]);
      const [a, b, c] = [v[0] / l, v[1] / l, v[2] / l];
      let reach = 1;
      for (const p of planes) {
        const d = p[0] * a + p[1] * b + p[2] * c;
        if (d > 0.01) reach = Math.min(reach, p[3] / d);
      }
      const y = b * reach * 0.8 + 0.28;
      position.push(x + (a * Math.cos(spin) + c * Math.sin(spin)) * reach * size, y * size, z + (c * Math.cos(spin) - a * Math.sin(spin)) * reach * size);
      const l2 = tone * (0.45 + 0.65 * clamp01(y * 1.4));
      color.push(l2, l2, l2, 0);
    }
    for (const t of faces) for (const v of t) index.push(base + v);
  }
  const p = Float32Array.from(position);
  return { position: p, normal: normals(p, index), color: Float32Array.from(color), index: Uint32Array.from(index) };
}
