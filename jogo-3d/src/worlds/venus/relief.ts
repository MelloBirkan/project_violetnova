import { rng } from '../../sim/rng';
import type { Relief } from '../kit/land';
import { SMALL, type Rock } from '../kit/scatter';

/** O relevo se repete a cada tantos metros, em x e em z. */
export const PERIOD = 512;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Ruído suave de -1 a 1 que se repete no fim do relevo, com umas 2,2 × `cells` ondulações por lado. A grade fica torta em
 * relação ao mundo, para nada sair alinhado com o caminho, e com números inteiros, para continuar se repetindo.
 */
function noise(cells: number, rand: () => number): (x: number, z: number) => number {
  const grid = Float32Array.from({ length: cells * cells }, () => rand() * 2 - 1);
  const scale = cells / PERIOD;
  const ease = (t: number) => t * t * (3 - 2 * t);
  return (x, z) => {
    const u = (2 * x + z) * scale + 64 * cells;
    const v = (2 * z - x) * scale + 64 * cells;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = ease(u - i);
    const b = ease(v - j);
    const l = i % cells;
    const r = (i + 1) % cells;
    const t = (j % cells) * cells;
    const d = ((j + 1) % cells) * cells;
    return (grid[t + l] * (1 - a) + grid[t + r] * a) * (1 - b) + (grid[d + l] * (1 - a) + grid[d + r] * a) * b;
  };
}

/**
 * Planície de lava: quase plana, com morros baixos e ásperos de derrames antigos saindo do pó. No caminho da nave o chão
 * fica a menos de 0,4 m de y = 0. scripts/venus-chao.py assa a luz a partir desta conta: mudou aqui, é preciso assar de novo.
 */
export function relief(n: number): Relief {
  const rand = rng(1982);
  const h = new Float32Array(n * n);
  const cell = PERIOD / n;
  const [broad, rolling, soft, ragged, crest] = [2, 5, 13, 31, 67].map((cells) => noise(cells, rand));
  const at = (i: number) => i * cell - PERIOD / 2;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, z] = [at(i), at(j)];
      const side = smooth(14, 90, Math.abs(x));
      h[j * n + i] = side * (2.6 * broad(x, z) + 1.3 * rolling(x, z)) + (0.16 + 0.3 * side) * soft(x, z);
    }
  for (let k = 0; k < 96; k++) {
    const r = 5 + 18 * rand() ** 2.2;
    const x = (rand() < 0.5 ? -1 : 1) * (17 + r * 1.25 + 190 * rand() ** 1.4);
    const [z, turn, long] = [(rand() - 0.5) * PERIOD, rand() * Math.PI, 1.2 + 1.3 * rand()];
    const high = r * (0.13 + 0.13 * rand());
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const R = r * long * 1.3;
    for (let j = Math.ceil((z - R + PERIOD / 2) / cell); j * cell - PERIOD / 2 < z + R; j++)
      for (let i = Math.ceil((x - R + PERIOD / 2) / cell); i * cell - PERIOD / 2 < x + R; i++) {
        const [px, pz] = [at(i), at(j)];
        const [dx, dz] = [px - x, pz - z];
        const far = Math.hypot((dx * c + dz * s) / long, dx * s - dz * c) / r + 0.38 * soft(px, pz) + 0.14 * ragged(px, pz);
        if (far >= 1) continue;
        // O alto é quebrado em cristas, e a beirada do derrame é um degrau.
        const top = 0.72 + 0.34 * (1 - 2.2 * Math.abs(ragged(px, pz))) + 0.2 * (1 - 2.2 * Math.abs(crest(px, pz)));
        h[((j + n) & (n - 1)) * n + ((i + n) & (n - 1))] += high * top * (0.45 * (1 - smooth(0.82, 1, far)) + 0.55 * (1 - smooth(0.1, 0.95, far)));
      }
  }
  // Ao lado do caminho o chão pode subir aos poucos, mas não abre buraco: o pé dos portais precisa alcançar.
  for (let k = 0; k < h.length; k++) {
    const room = Math.abs(at(k & (n - 1)));
    const limit = 0.38 + Math.max(0, room - 9) * 0.12;
    h[k] = limit * Math.tanh(h[k] / limit);
  }
  return { n, period: PERIOD, h };
}

/** Sorteia as pedras: muitas pequenas, poucas grandes, em bandos, e mais ao pé dos morros. */
export function placeRocks({ n, h }: Relief): Rock[] {
  const rand = rng(1970);
  const rocks: Rock[] = [];
  const height = (x: number, z: number) => h[((Math.round(((z + PERIOD / 2) / PERIOD) * n) + n) & (n - 1)) * n + ((Math.round(((x + PERIOD / 2) / PERIOD) * n) + n) & (n - 1))];
  const add = (x: number, z: number, r: number) => {
    const side = Math.abs(x);
    // No caminho da nave só pedrinhas: nada que pareça obstáculo.
    if (side > 200 || (side > 100 && r < SMALL) || (side - r < 5 && r > 0.2) || (side < 11 && r > 0.6)) return;
    rocks.push({ x, z: z - Math.round(z / PERIOD) * PERIOD, r });
  };
  for (let k = 0; k < 420; k++) {
    const u = rand() * 2 - 1;
    const [x, z] = [u * Math.abs(u) ** 0.5 * 150, (rand() - 0.5) * PERIOD];
    const steep = Math.hypot(height(x + 2, z) - height(x - 2, z), height(x, z + 2) - height(x, z - 2)) / 4;
    const count = 2 + 9 * rand() ** 2 + 14 * Math.min(1, steep * 2);
    const spread = 2 + 6 * rand();
    for (let i = 0; i < count; i++) {
      const [a, d] = [rand() * Math.PI * 2, spread * rand() ** 0.7];
      add(x + Math.cos(a) * d, z + Math.sin(a) * d, Math.min(1.9, 0.11 * (1 - rand()) ** (-1 / 1.75)));
    }
  }
  return rocks;
}
