import type { Vector3 } from 'three';
import { rng } from '../sim/rng';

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

/** Uma pedra solta, já no lugar. `y` é o chão embaixo dela. */
export interface Rock {
  x: number;
  y: number;
  z: number;
  /** Raio em metros. */
  r: number;
}

export interface Heightfield {
  /** Amostras por lado e metros entre elas. A amostra (i, j) fica em (i, j) * cell - PERIOD / 2. */
  n: number;
  cell: number;
  /** Altura em metros. */
  h: Float32Array;
  /** Claridade da poeira: 1 = comum, mais = material novo jogado por uma cratera. */
  tone: Float32Array;
  craters: Crater[];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Soma um ruído suave e periódico com `cells` ondulações por lado. */
function addNoise(out: Float32Array, n: number, cells: number, amp: number, rand: () => number): void {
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
 * Corte de uma cratera por (distância / raio)², em diâmetros: nova (bacia funda, borda viva)
 * e gasta. `tone` clareia a borda e escurece o fundo, que recebe menos luz do chão em volta.
 */
const LUT = 512;
const PROFILE = (() => {
  const fresh = new Float32Array(LUT + 2);
  const worn = new Float32Array(LUT + 2);
  const tone = new Float32Array(LUT + 2);
  for (let i = 0; i < LUT; i++) {
    const d = 2 * Math.sqrt(i / LUT);
    fresh[i] = d < 1 ? -0.16 + 0.21 * d * d : 0.05 * d ** -3.17 * (1 - smooth(1, 2, d));
    worn[i] = -0.085 * (1 - smooth(0, 1.15, d)) + 0.016 * Math.exp(-(((d - 1.1) / 0.3) ** 2));
    tone[i] = -0.2 * (1 - smooth(0.2, 1, d)) + 0.2 * Math.exp(-(((d - 1.05) / 0.22) ** 2));
  }
  return { fresh, worn, tone };
})();

function addCrater(f: Heightfield, { x, z, r, fresh, depth }: Crater): void {
  const { n, cell, h, tone } = f;
  const cx = (x + PERIOD / 2) / cell;
  const cz = (z + PERIOD / 2) / cell;
  const R = (r * 2) / cell;
  const k = LUT / (R * R);
  const size = r * 2 * depth;
  for (let j = Math.ceil(cz - R); j <= cz + R; j++) {
    const row = ((j + n) & (n - 1)) * n;
    const dz = (j - cz) ** 2;
    for (let i = Math.ceil(cx - R); i <= cx + R; i++) {
      const q = ((i - cx) ** 2 + dz) * k;
      if (q >= LUT) continue;
      const a = q | 0;
      const t = q - a;
      const now = PROFILE.fresh[a] + (PROFILE.fresh[a + 1] - PROFILE.fresh[a]) * t;
      const old = PROFILE.worn[a] + (PROFILE.worn[a + 1] - PROFILE.worn[a]) * t;
      const o = row + ((i + n) & (n - 1));
      h[o] += (old + (now - old) * fresh) * size;
      tone[o] += PROFILE.tone[a] * depth;
    }
  }
}

/** Claridade dos raios de material em volta de uma cratera, por direção. */
const RAYS = Float32Array.from({ length: 256 }, (_, i) => {
  const a = (i / 128) * Math.PI;
  return 0.3 + 0.7 * Math.max(0, (0.5 + 0.5 * Math.sin(a * 5 + Math.sin(a * 2) * 2)) * (0.6 + 0.4 * Math.sin(a * 13)));
});

/** Material claro em volta de uma cratera nova. */
function addEjecta(f: Heightfield, { x, z, r, fresh }: Crater, turn: number): void {
  const { n, cell, tone } = f;
  const cx = (x + PERIOD / 2) / cell;
  const cz = (z + PERIOD / 2) / cell;
  const R = Math.min(n / 2 - 1, (r * 5) / cell);
  for (let j = Math.ceil(cz - R); j <= cz + R; j++) {
    const row = ((j + n) & (n - 1)) * n;
    const dz = j - cz;
    for (let i = Math.ceil(cx - R); i <= cx + R; i++) {
      const dx = i - cx;
      const q = (dx * dx + dz * dz) / (R * R);
      if (q >= 1) continue;
      // Ângulo aproximado, de 0 a 4: bem mais barato que atan2 em um milhão de pontos.
      const p = dz / (Math.abs(dx) + Math.abs(dz) + 1e-6);
      const ray = RAYS[((dx < 0 ? 2 - p : 4 + p) * 64 + turn) & 255];
      tone[row + ((i + n) & (n - 1))] += 0.34 * fresh * (q < 0.04 ? 0.75 : ray * (1 - Math.sqrt(q)) ** 2 * 1.6);
    }
  }
}

let cached: Heightfield | undefined;

/** O relevo inteiro, feito uma vez. A primeira chamada decide a resolução. */
export function heightfield(n: 512 | 1024 = 1024): Heightfield {
  if (cached) return cached;
  const f: Heightfield = { n, cell: PERIOD / n, h: new Float32Array(n * n), tone: new Float32Array(n * n).fill(1), craters: [] };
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
      if (rand() > fill) continue;
      const crater = {
        x: ((c % cells) + jx) * cell - PERIOD / 2,
        z: (Math.floor(c / cells) + jz) * cell - PERIOD / 2,
        r: cell * (0.14 + 0.24 * u * u),
        fresh: age ** 5,
        depth: 0.25 + 0.75 * age,
      };
      f.craters.push(crater);
      addCrater(f, crater);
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
  craters(16, 0.75);
  craters(8, 0.6);
  craters(4, 0.5);

  // No caminho da nave o chão fica a menos de 0,4 m de y = 0, para a batida no chão ser justa.
  const room = Float32Array.from({ length: n }, (_, i) => 0.38 + (Math.max(0, Math.abs(i * f.cell - PERIOD / 2) - 9) / 6) ** 1.6);
  for (let k = 0; k < h.length; k++) h[k] /= Math.sqrt(1 + (h[k] / room[k & (n - 1)]) ** 2);

  for (const [cells, amp] of [[5, 0.16], [13, 0.09], [37, 0.06]]) addNoise(f.tone, n, cells, amp, rand);
  for (const c of f.craters) if (c.fresh > 0.5 && c.r > 2) addEjecta(f, c, rand() * 256);
  return (cached = f);
}

/** Altura do chão em qualquer ponto do mundo. */
export function groundHeight(x: number, z: number): number {
  const { n, cell, h } = heightfield();
  const u = (x + PERIOD / 2) / cell;
  const v = (z + PERIOD / 2) / cell;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = (a: number, b: number) => h[(((b % n) + n) % n) * n + (((a % n) + n) % n)];
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * (u - i);
  const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * (u - i);
  return top + (low - top) * (v - j);
}

/**
 * Mapa do chão para o material: RG = inclinação, B = metros acima (claro) ou abaixo (escuro) do raio
 * de sol que raspa o relevo, A = claridade. Guardar a distância em vez de sim ou não deixa a borda
 * da sombra lisa de perto. As pedras entram no cálculo, então as de longe também fazem sombra.
 */
export function bakeSurface(f: Heightfield, rocks: readonly Rock[], sun: Vector3): Uint8Array<ArrayBuffer> {
  const { n, cell, h, tone } = f;
  const top = h.slice();
  for (const { x, y, z, r } of rocks) {
    const [cx, cz, R] = [(x + PERIOD / 2) / cell, (z + PERIOD / 2) / cell, r / cell];
    for (let j = Math.ceil(cz - R); j <= cz + R; j++)
      for (let i = Math.ceil(cx - R); i <= cx + R; i++) {
        const d = ((i - cx) ** 2 + (j - cz) ** 2) / (R * R);
        const k = ((j + n) & (n - 1)) * n + ((i + n) & (n - 1));
        if (d < 1) top[k] = Math.max(top[k], y + r * 0.75 * Math.sqrt(1 - d));
      }
  }

  const data = new Uint8Array(n * n * 4);
  // O sol fica mais em z do que em x: a sombra desce a grade linha por linha.
  const step = Math.sign(sun.z);
  const side = (sun.x / sun.z) * step;
  const drop = (sun.y / Math.abs(sun.z)) * cell;
  const whole = Math.floor(side);
  const part = side - whole;
  let prev = new Float32Array(n).fill(-1e3);
  let next = new Float32Array(n);
  // A volta a mais no começo traz a sombra que entra pela emenda.
  for (let k = Math.round(n * 1.3); k >= 0; k--) {
    const j = (((step > 0 ? k : n - 1 - k) % n) + n) % n;
    for (let i = 0; i < n; i++) {
      const a = prev[(i + whole + n) & (n - 1)];
      const b = prev[(i + whole + 1 + n) & (n - 1)];
      const ray = a + (b - a) * part - drop;
      const o = j * n + i;
      next[i] = Math.max(ray, top[o]);
      if (k < n) data[o * 4 + 2] = Math.max(0, Math.min(255, (h[o] - ray) * 127.5 + 127.5));
    }
    [prev, next] = [next, prev];
  }

  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const o = j * n + i;
      const sx = (h[j * n + ((i + 1) & (n - 1))] - h[j * n + ((i + n - 1) & (n - 1))]) / (2 * cell);
      const sz = (h[((j + 1) % n) * n + i] - h[((j + n - 1) % n) * n + i]) / (2 * cell);
      data[o * 4] = slopeByte(sx);
      data[o * 4 + 1] = slopeByte(sz);
      data[o * 4 + 3] = Math.max(0, Math.min(255, tone[o] * 128));
    }
  return data;
}

/** Raiz quadrada: mais precisão nas encostas suaves, que o sol baixo revela. */
const slopeByte = (s: number) => Math.round(127.5 + 127.5 * Math.sign(s) * Math.sqrt(Math.min(1, Math.abs(s) / 1.5)));
