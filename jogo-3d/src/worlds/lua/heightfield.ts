import { rng } from '../../sim/rng';
import type { Relief } from '../kit/land';
import { SMALL, type Rock } from '../kit/scatter';

/** O relevo se repete a cada tantos metros, em x e em z. */
export const PERIOD = 512;

export interface Crater {
  x: number;
  z: number;
  /** Raio em metros. */
  r: number;
  /** 0 = gasta e macia, 1 = recém-aberta. */
  fresh: number;
  /** Quanto da fundura sobrou depois de milhões de anos de poeira. */
  depth: number;
}

export interface Heightfield extends Relief {
  /** Metros entre duas alturas. */
  readonly cell: number;
  readonly craters: Crater[];
}

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Soma um ruído suave e periódico com `cells` ondulações por lado. */
export function addNoise(out: Float32Array, n: number, cells: number, amp: number, rand: () => number): void {
  const grid = Float32Array.from({ length: cells * cells }, () => rand() * 2 - 1);
  const row = new Float32Array(cells + 3);
  const spline = (t: number) => [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
  const at = Int32Array.from({ length: n }, (_, i) => Math.floor((i * cells) / n));
  const weight = Float32Array.from({ length: n * 4 }, (_, k) => spline((((k >> 2) * cells) / n) % 1)[k & 3]);
  // A média da curva encolhe o ruído; 2,2 devolve a amplitude pedida.
  const gain = amp * 2.2;
  for (let j = 0; j < n; j++) {
    for (let c = 0; c < cells + 3; c++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += grid[((at[j] + k) % cells) * cells + (c % cells)] * weight[j * 4 + k];
      row[c] = v * gain;
    }
    for (let i = 0; i < n; i++) {
      const c = at[i];
      const w = i * 4;
      out[j * n + i] += row[c] * weight[w] + row[c + 1] * weight[w + 1] + row[c + 2] * weight[w + 2] + row[c + 3] * weight[w + 3];
    }
  }
}

/**
 * Corte de uma cratera por (distância / raio)², em diâmetros. A nova é uma tigela de um quinto do diâmetro,
 * com borda elevada e o material jogado em volta; a gasta é só uma covinha.
 */
const LUT = 512;
const PROFILE = (() => {
  const fresh = new Float32Array(LUT + 2);
  const worn = new Float32Array(LUT + 2);
  for (let i = 0; i < LUT; i++) {
    const d = 2 * Math.sqrt(i / LUT);
    // A borda é o encontro arredondado da tigela com o manto.
    const [bowl, blanket] = [-0.16 + 0.22 * d ** 2.3, 0.06 * Math.max(0.7, d) ** -3.1 * (1 - smooth(1, 2, d))];
    fresh[i] = -Math.log(Math.exp(-80 * bowl) + Math.exp(-80 * blanket)) / 80;
    worn[i] = -0.085 * (1 - smooth(0, 1.15, d)) + 0.016 * Math.exp(-(((d - 1.1) / 0.3) ** 2));
  }
  return { fresh, worn };
})();

export function addCrater({ n, cell, h }: Heightfield, { x, z, r, fresh, depth }: Crater, oval: number, turn: number): void {
  const cx = (x + PERIOD / 2) / cell;
  const cz = (z + PERIOD / 2) / cell;
  const R = (r * 2) / cell;
  const k = LUT / (R * R);
  const size = r * 2 * depth;
  // Nenhuma cratera é um círculo perfeito.
  const a2 = oval * Math.cos(turn);
  const b2 = oval * Math.sin(turn);
  for (let j = Math.ceil(cz - R); j <= cz + R; j++) {
    const row = ((j + n) & (n - 1)) * n;
    const dz = j - cz;
    for (let i = Math.ceil(cx - R); i <= cx + R; i++) {
      const dx = i - cx;
      const q = (dx * dx * (1 + a2) + dz * dz * (1 - a2) + 2 * dx * dz * b2) * k;
      if (q >= LUT) continue;
      const a = q | 0;
      const t = q - a;
      const now = PROFILE.fresh[a] + (PROFILE.fresh[a + 1] - PROFILE.fresh[a]) * t;
      const old = PROFILE.worn[a] + (PROFILE.worn[a + 1] - PROFILE.worn[a]) * t;
      h[row + ((i + n) & (n - 1))] += (old + (now - old) * fresh) * size;
    }
  }
}

/**
 * O relevo. No caminho da nave o chão fica a menos de 0,4 m × `loose` de y = 0. A malha usa 1, para a batida no chão
 * ser justa; a sombra assada por scripts/lua-chao.py usa mais, para as crateras de lá parecerem fundas.
 * Mudou alguma coisa aqui, é preciso assar de novo.
 */
export function relief(n: number, loose = 1): Heightfield {
  const f: Heightfield = { n, period: PERIOD, cell: PERIOD / n, h: new Float32Array(n * n), craters: [] };
  const { h } = f;
  const rand = rng(1969);
  /** Multiplica o que já foi somado por uma curva que só depende da distância ao centro do caminho. */
  const shape = (curve: (x: number) => number) => {
    const w = Float32Array.from({ length: n }, (_, i) => curve(Math.abs(i * f.cell - PERIOD / 2)));
    for (let k = 0; k < h.length; k++) h[k] *= w[k & (n - 1)];
  };
  /** Uma grade sorteada por tamanho dá a distribuição real: cada metade do raio, quatro vezes mais crateras. */
  const craters = (cell: number, fill: number) => {
    const cells = PERIOD / cell;
    for (let c = 0; c < cells * cells; c++) {
      const u = rand();
      const [jx, jz, age] = [rand(), rand(), rand()];
      const [oval, turn] = [rand() * 0.22, rand() * 6.3];
      if (rand() > fill) continue;
      const crater = {
        x: ((c % cells) + jx) * cell - PERIOD / 2,
        z: (Math.floor(c / cells) + jz) * cell - PERIOD / 2,
        r: cell * (0.14 + 0.24 * u * u),
        fresh: age ** 4,
        depth: 0.25 + 0.75 * age,
      };
      f.craters.push(crater);
      addCrater(f, crater, oval, turn);
    }
  };

  addNoise(h, n, 4, 15, rand);
  addNoise(h, n, 9, 8, rand);
  shape((x) => smooth(30, 170, x));
  // Mais morro do que vale: o horizonte ganha contorno sem abrir buracos ao lado do caminho.
  for (let k = 0; k < h.length; k++) h[k] = Math.sqrt(h[k] * h[k] + 9) * 0.6 + h[k] * 0.6 - 1.8;
  craters(128, 0.8);
  craters(64, 0.7);
  craters(32, 0.9);
  shape((x) => smooth(5, 24, x));
  addNoise(h, n, 21, 0.5, rand);
  addNoise(h, n, 47, 0.16, rand);
  craters(16, 0.8);
  craters(8, 0.7);
  const room = Float32Array.from({ length: n }, (_, i) => loose * (0.38 + (Math.max(0, Math.abs(i * f.cell - PERIOD / 2) - 9) / 6) ** 1.6));
  for (let k = 0; k < h.length; k++) h[k] /= Math.sqrt(1 + (h[k] / room[k & (n - 1)]) ** 2);
  return f;
}

let cached: Heightfield | undefined;

/** O relevo da malha, feito uma vez. A primeira chamada decide a resolução. */
export function heightfield(n: 512 | 1024 = 1024): Heightfield {
  return (cached ??= relief(n));
}

/** Sorteia as pedras: muitas pequenas, poucas grandes, juntas em volta das crateras novas. */
export function placeRocks(field: Heightfield): Rock[] {
  const rand = rng(1972);
  const rocks: Rock[] = [];
  const add = (x: number, z: number, max: number) => {
    const r = Math.min(max, 0.1 * (1 - rand()) ** (-1 / 1.9));
    const side = Math.abs(x);
    // No caminho da nave só pedrinhas: nada que pareça obstáculo.
    if (side > PERIOD / 2 || (side > 100 && r < SMALL) || (side - r < 5 && r > 0.2) || (side < 11 && r > 0.6)) return;
    rocks.push({ x, z: z - Math.round(z / PERIOD) * PERIOD, r });
  };
  for (let i = 0; i < 2400; i++) {
    const u = rand() * 2 - 1;
    const x = u * Math.abs(u) ** 0.6 * 160;
    add(x, (rand() - 0.5) * PERIOD, Math.abs(x) > 20 ? 2.2 : 1.1);
  }
  for (const c of field.craters) {
    if (c.fresh < 0.3 || c.r < 1.5) continue;
    const count = Math.min(60, 3 + c.r * c.r * c.fresh * 1.1);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const d = c.r * (0.75 + 1.9 * rand() ** 2);
      add(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, Math.min(1.9, 0.16 + c.r * 0.15));
    }
  }
  return rocks;
}
