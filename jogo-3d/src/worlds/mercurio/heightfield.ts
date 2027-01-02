import { rng } from '../../sim/rng';
import { addCrater, addNoise, smooth, type Heightfield } from '../lua/heightfield';

/** O relevo se repete a cada tantos metros, em x e em z. */
export const PERIOD = 512;

export interface Field extends Heightfield {
  /** Metros para dentro da beirada da cavidade clara mais próxima; negativo fora dela. */
  readonly hollow: Float32Array;
}

/** Uma cratera posta à mão. */
type Spot = readonly [x: number, z: number, r: number];

/** As grandes. Longe do caminho: perto dele a planície é lisa, e cada cratera se lê inteira. */
const BASINS: readonly Spot[] = [
  [-132, -48, 52], [134, -140, 46], [-96, -214, 28], [156, 30, 58], [-170, 128, 60], [92, 142, 27], [-82, 44, 20], [204, 214, 50], [78, -226, 20],
];

/** As novas, de onde saem os raios claros. */
const YOUNG: readonly Spot[] = [
  [27, -34, 8], [-42, -168, 10], [44, 84, 9], [-24, 158, 6.5], [70, 232, 12], [-84, 22, 9], [20, -212, 5.5], [-130, -150, 14], [140, -60, 12],
];

/** As pequenas de fundo claro, dos dois lados do caminho, para sempre haver alguma por perto. */
const BOWLS: readonly Spot[] = [
  [13, -18, 3.4], [-15, -52, 4.6], [-31, -66, 6.5], [34, -92, 7], [-12, -98, 2.6], [-27, -106, 4.4], [17, -152, 5], [-14, -162, 3.6],
  [-29, -196, 6.5], [-12, -222, 3], [38, -232, 7.5], [-17, 18, 4.8], [31, 50, 7], [-12, 62, 2.8], [14, 80, 3.6],
  [22, 112, 5.4], [-33, 122, 7], [12, 152, 2.7], [-14, 184, 4], [34, 200, 6.5], [13, 222, 3.2], [-23, 242, 5.6],
  [-48, -24, 6], [52, -50, 7.5], [-62, -98, 8], [60, 6, 7], [-46, 72, 7.5], [66, 176, 8], [-60, 214, 8],
  [-10, -2, 2.4], [-24, -8, 5], [22, -58, 4.2], [11, -76, 2.6], [-38, -88, 5.5], [25, -118, 5.8], [-19, -134, 4.4], [12, -186, 3],
  [-40, -142, 6], [24, -200, 4.4], [-21, -246, 4.2], [19, 22, 4], [-26, 36, 4.6], [24, 78, 4.4], [-16, 98, 3.4], [-28, 148, 5.2],
  [22, 172, 4.6], [-32, 206, 5.4], [19, 244, 4.4],
];

/**
 * Corte de uma cratera grande por (distância / raio)², até 2,2 raios: fundo plano, parede que desabou em três degraus,
 * borda alta e o material jogado em volta. 1 é a fundura.
 */
const LUT = 1024;
const REACH = 2.2;
const WALL = (() => {
  const out = new Float32Array(LUT + 2);
  for (let i = 0; i < LUT; i++) {
    const d = REACH * Math.sqrt(i / LUT);
    const step = Math.max(0, Math.min(1, (d - 0.58) / 0.42)) * 3;
    const up = (Math.min(2, Math.floor(step)) + smooth(0.35, 1, step - Math.min(2, Math.floor(step)))) / 3;
    out[i] = d < 1 ? -1 + 1.26 * up : 0.26 * d ** -3.4 * (1 - smooth(1.3, REACH, d));
  }
  return out;
})();

/** Ondas ao longo da borda, que mudam com a distância ao centro: nenhuma cratera é um círculo, e os degraus se juntam e se separam. */
const wobble = (a: number, d: number, turn: number) =>
  0.045 * Math.sin(2 * a + turn) + 0.04 * Math.sin(3 * a + 2.3 * turn + 5 * d) + 0.03 * Math.sin(7 * a + 4.1 * turn - 11 * d) + 0.018 * Math.sin(16 * a + turn + 17 * d);

/** Chama `each` para cada ponto da grade a menos de `reach` metros de (x, z), dando a volta na borda. */
function around({ n, cell }: Heightfield, x: number, z: number, reach: number, each: (k: number, dx: number, dz: number) => void): void {
  const [cx, cz, r] = [(x + PERIOD / 2) / cell, (z + PERIOD / 2) / cell, reach / cell];
  for (let j = Math.ceil(cz - r); j <= cz + r; j++) {
    for (let i = Math.ceil(cx - r); i <= cx + r; i++) each(((j + n) & (n - 1)) * n + ((i + n) & (n - 1)), (i - cx) * cell, (j - cz) * cell);
  }
}

function addBasin(f: Field, x: number, z: number, r: number, turn: number): void {
  const deep = 0.5 * r ** 0.72;
  around(f, x, z, r * REACH * 1.1, (k, dx, dz) => {
    const far = Math.hypot(dx, dz) / r;
    const q = ((far * (1 + wobble(Math.atan2(dz, dx), far, turn))) / REACH) ** 2 * LUT;
    if (q >= LUT) return;
    const a = q | 0;
    // O fundo que voltou para cima depois do choque: um pico com dois ombros.
    const peak = Math.exp(-(((dx + 0.03 * r) ** 2 + (dz - 0.02 * r) ** 2) / (0.11 * r) ** 2)) + 0.55 * Math.exp(-(((dx - 0.13 * r) ** 2 + (dz + 0.07 * r) ** 2) / (0.08 * r) ** 2));
    f.h[k] += deep * (WALL[a] + (WALL[a + 1] - WALL[a]) * (q - a) + 0.62 * peak);
  });
}

/**
 * A escarpa: Mercúrio encolheu ao esfriar e a crosta enrugou. Um degrau comprido que cruza a planície em arco, com o lado de lá
 * mais alto, e que desce devagar até o próximo. No caminho da nave é só um batente.
 */
function addScarp(f: Field): void {
  const { n, cell, h } = f;
  const t = (2 * Math.PI) / PERIOD;
  for (let i = 0; i < n; i++) {
    const x = i * cell - PERIOD / 2;
    const front = 30 - 96 * Math.cos(t * x) + 9 * Math.sin(3 * t * x + 1) + 5 * Math.sin(8 * t * x + 2) + 2.2 * Math.sin(19 * t * x);
    const high = 0.5 + 3.5 * smooth(20, 110, Math.abs(x));
    for (let j = 0; j < n; j++) {
      const s = j * cell - PERIOD / 2 - front;
      const near = s - Math.round(s / PERIOD) * PERIOD;
      h[j * n + i] += high * (near / PERIOD + 0.5 - smooth(-0.75 * high - 1, 0.6, near));
    }
  }
}

/**
 * As cavidades claras ("hollows"): o chão que o calor comeu, raso, de fundo liso e sem borda alta. Só existem no fundo e na
 * beirada de crateras. Cada uma é a soma de alguns discos.
 */
function addHollows(f: Field, rand: () => number): void {
  f.hollow.fill(-9);
  const spots = BOWLS.map(([x, z, r]) => ({ x, z, r: 0.7 * r }));
  for (const [x, z, r] of [...BASINS, ...YOUNG]) {
    for (let i = 0; i < 4; i++) {
      const [a, d] = [rand() * 6.3, r * (i ? 0.2 + 0.35 * rand() : 1.04)];
      spots.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, r: Math.min(4.5, r * (0.1 + 0.12 * rand())) });
    }
  }
  for (const { x, z, r } of spots) {
    const turn = rand() * 6.3;
    const discs = Array.from({ length: 4 }, (_, i) => {
      const a = turn + i * 1.9 + rand();
      return { x: Math.cos(a) * r * 0.6, z: Math.sin(a) * r * 0.6, r: r * (0.4 + 0.3 * rand()) };
    }).concat({ x: 0, z: 0, r: r * 0.75 });
    // O fundo é plano: nas crateras pequenas ele as entope, e a mancha clara aparece inteira acima da borda de cá.
    let level = 0;
    let count = 0;
    around(f, x, z, r, (k) => ((level += f.h[k]), count++));
    level /= count;
    around(f, x, z, r * 1.6 + 3, (k, dx, dz) => {
      let inside = -9;
      for (const c of discs) inside = Math.max(inside, c.r - Math.hypot(dx - c.x, dz - c.z));
      inside += 0.3 * Math.sin(dx * 1.3 + turn) * Math.sin(dz * 1.1 - turn);
      if (inside > f.hollow[k]) f.hollow[k] = inside;
      f.h[k] += (Math.min(level, f.h[k]) - f.h[k]) * smooth(-0.3, 0.7, inside);
    });
  }
}

/**
 * O relevo. No caminho da nave o chão fica a menos de 0,4 m × `loose` de y = 0. A malha usa 1, para a batida no chão
 * ser justa; a sombra assada por scripts/mercurio-chao.py usa mais, para as crateras de lá parecerem fundas.
 * Mudou alguma coisa aqui, é preciso assar de novo.
 */
export function relief(n: number, loose = 1): Field {
  const f: Field = { n, period: PERIOD, cell: PERIOD / n, h: new Float32Array(n * n), hollow: new Float32Array(n * n), craters: [] };
  const { h } = f;
  const rand = rng(1974);
  const lane = (curve: (x: number) => number) => Float32Array.from({ length: n }, (_, i) => curve(Math.abs(i * f.cell - PERIOD / 2)));
  /** `worn`: quanto maior, mais raras as crateras novas. */
  const craters = (cell: number, fill: number, worn = 4) => {
    const cells = PERIOD / cell;
    for (let c = 0; c < cells * cells; c++) {
      const [u, jx, jz, age, oval, turn] = [rand(), rand(), rand(), rand(), rand() * 0.22, rand() * 6.3];
      if (rand() > fill) continue;
      const crater = {
        x: ((c % cells) + jx) * cell - PERIOD / 2,
        z: (Math.floor(c / cells) + jz) * cell - PERIOD / 2,
        r: cell * (0.14 + 0.24 * u * u),
        fresh: age ** worn,
        depth: 0.25 + 0.75 * age,
      };
      f.craters.push(crater);
      addCrater(f, crater, oval, turn);
    }
  };

  addNoise(h, n, 4, 2.4, rand);
  addNoise(h, n, 9, 1, rand);
  const far = lane((x) => smooth(20, 150, x));
  for (let k = 0; k < h.length; k++) h[k] *= far[k & (n - 1)];
  BASINS.forEach(([x, z, r], i) => addBasin(f, x, z, r, i * 2.4));
  craters(64, 0.3, 2);
  craters(32, 0.6, 1.6);
  const open = (x: number, z: number, r: number, fresh: number, depth: number) => {
    const crater = { x, z, r, fresh, depth };
    f.craters.push(crater);
    addCrater(f, crater, 0.08, r);
  };
  for (const [x, z, r] of YOUNG) open(x, z, r, 1, 0.9);
  const side = lane((x) => smooth(5, 30, x));
  for (let k = 0; k < h.length; k++) h[k] *= side[k & (n - 1)];
  addScarp(f);
  addNoise(h, n, 21, 0.14, rand);
  addNoise(h, n, 47, 0.05, rand);
  craters(16, 0.8, 1.2);
  craters(8, 0.6, 1.5);
  // Rasas: o sol alcança o fundo claro, e sobra só uma lua de sombra do lado de cá.
  for (const [x, z, r] of BOWLS) open(x, z, r, 0.8, 0.6);
  addHollows(f, rand);
  const room = lane((x) => loose * (0.38 + (Math.max(0, x - 9) / 6) ** 1.6));
  for (let k = 0; k < h.length; k++) h[k] /= Math.sqrt(1 + (h[k] / room[k & (n - 1)]) ** 2);
  return f;
}

let cached: Field | undefined;

/** O relevo da malha, feito uma vez. A primeira chamada decide a resolução. */
export function heightfield(n: 512 | 1024 = 1024): Field {
  return (cached ??= relief(n));
}
