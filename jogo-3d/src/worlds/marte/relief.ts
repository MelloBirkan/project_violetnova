import { rng } from '../../sim/rng';
import type { Relief } from '../kit/land';
import { SMALL, type Rock } from '../kit/scatter';

/** O relevo se repete a cada tantos metros, em x e em z. */
export const PERIOD = 512;

/** Altura de cada degrau de rocha, em metros. */
const STEP = 1.9;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Soma ondas de todos os rumos, umas `cells` por lado, que se encontram na borda. `amp` é a altura típica. */
function addWaves(out: Float32Array, n: number, cells: number, amp: number, rand: () => number): void {
  const COUNT = 14;
  for (let w = 0; w < COUNT; w++) {
    const [turn, size, start] = [rand() * 2 * Math.PI, cells * (0.6 + 0.8 * rand()), rand() * 2 * Math.PI];
    const row = (k: number, phase: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * Math.round(k) * i) / n + phase));
    const [kx, kz] = [size * Math.cos(turn), size * Math.sin(turn)];
    const [sx, cx, sz, cz] = [row(kx, start), row(kx, start + Math.PI / 2), row(kz, 0), row(kz, Math.PI / 2)];
    const gain = amp * Math.sqrt(2 / COUNT);
    for (let j = 0, k = 0; j < n; j++) for (let i = 0; i < n; i++, k++) out[k] += gain * (sx[i] * cz[j] + cx[i] * sz[j]);
  }
}

/** Crateras velhas e meio enterradas, de 512 em 512 m: x, z, raio e fundura, em metros. Poucas: mais que isso, vira a Lua. */
const CRATERS = [
  [31, -60, 9, 1.5],
  [-44, 118, 13, 2],
  [-19, -205, 5, 0.7],
  [72, 190, 16, 2.2],
  [-96, -36, 20, 2.4],
  [120, 20, 11, 1.5],
];

/**
 * O relevo: dunas baixas, todas atravessadas ao vento, e degraus de rocha em camadas dos lados. No caminho da nave o chão
 * fica a menos de 0,4 m × `loose` de y = 0. A malha usa 1, para a batida no chão ser justa; a sombra assada por
 * scripts/marte-chao.py usa mais. Mudou alguma coisa aqui, é preciso assar de novo.
 */
export function relief(n: number, loose = 1): Relief {
  const h = new Float32Array(n * n);
  const rand = rng(1971);
  const cell = PERIOD / n;
  const field = (cells: number, amp: number) => {
    const out = new Float32Array(n * n);
    addWaves(out, n, cells, amp, rand);
    return out;
  };
  const [hills, bumps, rocky, bend] = [field(4, 1.9), field(15, 0.42), field(7, 1), field(6, 1.1)];
  const side = Float32Array.from({ length: n }, (_, i) => Math.abs(i * cell - PERIOD / 2));
  for (let j = 0, k = 0; j < n; j++)
    for (let i = 0; i < n; i++, k++) {
      const away = smooth(12, 90, side[i]);
      const hill = (hills[k] + 1.9) * away + bumps[k] * (0.3 + 0.7 * smooth(9, 30, side[i]));
      // Onde a rocha aflora a encosta vira escada; no resto, a areia cobre tudo.
      const t = hill / STEP;
      const stairs = (Math.floor(t) + smooth(0.55, 1, t - Math.floor(t))) * STEP;
      const bare = smooth(-0.1, 0.6, rocky[k]);
      // A duna sobe devagar do lado do vento e cai depressa do outro. O vento sopra para a frente e para a direita.
      const phase = (5 * i - 9 * j) / n + 0.3 * bend[k];
      const p = phase - Math.floor(phase);
      const dune = p < 0.72 ? smooth(0, 0.72, p) : 1 - smooth(0.72, 1, p);
      h[k] = hill + (stairs - hill) * bare + 1.3 * dune * (1 - bare) * smooth(14, 40, side[i]);
    }
  for (const [x, z, r, deep] of CRATERS) {
    const reach = Math.ceil((r * 1.8) / cell);
    const [ci, cj] = [Math.round((x + PERIOD / 2) / cell), Math.round((z + PERIOD / 2) / cell)];
    for (let j = -reach; j <= reach; j++)
      for (let i = -reach; i <= reach; i++) {
        const d = (Math.hypot(i, j) * cell) / r;
        h[((cj + j + n) & (n - 1)) * n + ((ci + i + n) & (n - 1))] += deep * (0.16 * Math.exp(-(((d - 1.05) / 0.24) ** 2)) - 0.8 * (1 - smooth(0, 1.05, d)));
      }
  }
  const room = Float32Array.from(side, (x) => loose * (0.36 + (Math.max(0, x - 11) / 7) ** 1.5));
  for (let k = 0; k < h.length; k++) h[k] /= Math.sqrt(1 + (h[k] / room[k & (n - 1)]) ** 2);
  return { n, period: PERIOD, h };
}

/** Pedras escuras e angulosas: cascalho por toda parte, umas poucas grandes, longe do caminho da nave. */
export function placeRocks(): Rock[] {
  const rand = rng(1976);
  const rocks: Rock[] = [];
  const add = (x: number, z: number, most: number) => {
    const r = Math.min(most, 0.1 * (1 - rand()) ** (-1 / 1.75));
    const side = Math.abs(x);
    // No caminho da nave só pedrinhas: nada que pareça obstáculo.
    if (side > PERIOD / 2 || (side > 100 && r < SMALL) || (side - r < 5 && r > 0.2) || (side < 11 && r > 0.55)) return;
    rocks.push({ x, z: z - Math.round(z / PERIOD) * PERIOD, r });
  };
  // Elas vêm em bandos, como onde um bloco maior se desfez; o resto fica quase limpo.
  for (let c = 0; c < 150; c++) {
    const u = rand() * 2 - 1;
    const [x, z, wide] = [u * Math.abs(u) ** 0.5 * 150, (rand() - 0.5) * PERIOD, 3 + 12 * rand()];
    for (let i = 0; i < 13; i++) add(x + wide * (rand() + rand() - 1), z + 2 * wide * (rand() + rand() - 1), Math.abs(x) > 18 ? 2.1 : 1);
  }
  for (let i = 0; i < 500; i++) add((rand() - 0.5) * 220, (rand() - 0.5) * PERIOD, 1.4);
  return rocks;
}
