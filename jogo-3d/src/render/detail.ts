import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, type Texture } from 'three';
import { rng } from '../sim/rng';

/** Metros que um ladrilho do relevo fino cobre. */
export const DETAIL_SIZE = 16;

let cached: Texture | undefined;

/**
 * Ladrilho do relevo fino, feito uma vez ao abrir o jogo: RG = inclinação, B = altura,
 * A = variação de claridade. Crateras pequenas e grãos, sem emenda nas bordas.
 */
export function moonDetail(): Texture {
  if (cached) return cached;
  const n = 512;
  const h = new Float32Array(n * n);
  const tone = new Float32Array(n * n);
  const rand = rng(4242);

  const noise = (out: Float32Array, cells: number, amp: number) => {
    const grid = Float32Array.from({ length: cells * cells }, rand);
    const at = Int32Array.from({ length: n }, (_, i) => Math.floor((i / n) * cells));
    const ease = Float32Array.from({ length: n }, (_, i) => {
      const t = ((i / n) * cells) % 1;
      return t * t * (3 - 2 * t);
    });
    for (let y = 0; y < n; y++) {
      const r0 = at[y] * cells;
      const r1 = ((at[y] + 1) % cells) * cells;
      for (let x = 0; x < n; x++) {
        const c0 = at[x];
        const c1 = (c0 + 1) % cells;
        const a = grid[r0 + c0] + (grid[r0 + c1] - grid[r0 + c0]) * ease[x];
        const b = grid[r1 + c0] + (grid[r1 + c1] - grid[r1 + c0]) * ease[x];
        out[y * n + x] += (a + (b - a) * ease[y] - 0.5) * amp;
      }
    }
  };
  // A altura cai com o tamanho: poeira macia, com grão fino só para quebrar o liso.
  for (const [cells, amp] of [[5, 0.16], [11, 0.09], [27, 0.045], [67, 0.022], [160, 0.016]]) noise(h, cells, amp);
  for (const [cells, amp] of [[4, 0.35], [9, 0.25], [31, 0.2], [170, 0.45]]) noise(tone, cells, amp);

  const px = n / DETAIL_SIZE;
  /** Soma um relevo redondo; `shape` recebe a distância em raios, de 0 a 2. */
  const stamp = (r: number, shape: (d: number) => number, light = 0) => {
    const cx = rand() * n;
    const cy = rand() * n;
    const R = r * 2 * px;
    for (let y = Math.ceil(cy - R); y <= cy + R; y++)
      for (let x = Math.ceil(cx - R); x <= cx + R; x++) {
        const d = Math.sqrt((x - cx) ** 2 + (y - cy) ** 2) / (r * px);
        if (d >= 2) continue;
        const i = ((y + n) % n) * n + ((x + n) % n);
        h[i] += shape(d) * r;
        if (d < 1) tone[i] += light;
      }
  };
  const fade = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return 1 - t * t * (3 - 2 * t);
  };
  for (let i = 0; i < 300; i++) {
    const r = Math.min(1.3, 0.12 * (1 - rand()) ** -0.5);
    const age = rand();
    const fresh = age ** 6;
    const deep = 0.06 + 0.2 * age + 0.1 * fresh;
    stamp(r, (d) => -deep * fade(0, 1.25 - 0.2 * fresh, d) + deep * 0.25 * Math.exp(-(((d - 1.1) / 0.3) ** 2)));
  }
  // Pedrinhas pequenas demais para virar objeto.
  for (let i = 0; i < 260; i++) {
    const r = Math.min(0.14, 0.045 * (1 - rand()) ** -0.45);
    stamp(r, (d) => 0.5 * fade(0.2, 1.2, d), 0.3);
  }

  const data = new Uint8Array(n * n * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const sx = ((h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * px) / 2;
      const sy = ((h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * px) / 2;
      data[i * 4] = byte(sx * 0.5 + 0.5);
      data[i * 4 + 1] = byte(sy * 0.5 + 0.5);
      data[i * 4 + 2] = byte(h[i] * 1.6 + 0.5);
      data[i * 4 + 3] = byte(tone[i] + 0.5);
    }
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (cached = t);
}
