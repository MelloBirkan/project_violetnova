import { describe, expect, test } from 'bun:test';
import { inflateSync } from 'node:zlib';
import { CFG } from '../src/config';
import type { Tier } from '../src/render/types';
import { blank, crest, HI, LO, SHAPES, size, unfold, ZERO } from '../src/worlds/jupiter/volume';

const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
/** Largura do caminho da nave, com folga. */
const LANE = steps(-2.5, 2.5, 8);
const HALF = CFG.gate.gap / 2;
const [LOW, HIGH] = CFG.world.gapY;
const TOP = CFG.world.ceiling + 0.4;

/** Os pontos de uma folha, quatro números cada um. O bun abre o webp mas só o devolve em arquivo: passa por um PNG, que se lê à mão. */
async function pixels(path: string): Promise<{ data: Uint8Array; width: number }> {
  const png = Buffer.from(await new Bun.Image(await Bun.file(path).arrayBuffer()).png().bytes());
  const [width, height, channels] = [png.readUInt32BE(16), png.readUInt32BE(20), { 0: 1, 2: 3, 6: 4 }[png[25]]!];
  const parts: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) if (png.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  const raw = inflateSync(Buffer.concat(parts));
  const row = width * channels;
  const flat = new Uint8Array(row * height);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < row; x++) {
      const left = x < channels ? 0 : flat[y * row + x - channels];
      const up = y ? flat[(y - 1) * row + x] : 0;
      const corner = y && x >= channels ? flat[(y - 1) * row + x - channels] : 0;
      const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
      const guess = [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : corner][raw[y * (row + 1)]];
      flat[y * row + x] = raw[y * (row + 1) + 1 + x] + guess;
      if (x % channels === 0) data[(y * width + x / channels) * 4] = flat[y * row + x];
    }
  return { data, width };
}

for (const tier of [0, 1, 2] as Tier[]) {
  const data = blank(tier);
  for (let k = 0; k < SHAPES; k++) {
    const sheet = await pixels(`${import.meta.dir}/../public/mundos/jupiter/torre-${k}-${tier}.webp`);
    unfold(sheet.data, sheet.width, tier, k, data);
  }
  const [nx, ny, nz] = size(tier);

  /** Se há nuvem num ponto da torre `k`, lido entre os oito vizinhos, como na placa de vídeo. Fora da caixa vale a beirada dela. */
  const cloud = (k: number, ...p: [number, number, number]): boolean => {
    const at = p.map((v, i) => Math.min(Math.max(((v - LO[i]) / (HI[i] - LO[i])) * [nx, ny, nz][i] - 0.5, 0), [nx, ny, nz][i] - 1.001));
    const [x, y, z] = at.map(Math.floor);
    let sum = 0;
    for (let c = 0; c < 8; c++) {
      const d = [c & 1, (c >> 1) & 1, c >> 2];
      const weight = d.reduce((w, on, i) => w * (on ? at[i] - Math.floor(at[i]) : 1 - at[i] + Math.floor(at[i])), 1);
      sum += weight * data[(((k * nz + z + d[2]) * ny + y + d[1]) * nx + x + d[0]) * 4];
    }
    return sum < ZERO * 255;
  };
  const DEEP = steps(LO[2], HI[2], 60);

  describe(`torres de Júpiter, nível ${tier}`, () => {
    const tops = Array.from({ length: SHAPES }, (_, k) => crest(data, tier, k));

    test('há forma para qualquer altura de vão, sem repetir as duas anteriores', () => {
      expect(tops.filter((top) => top + LOW > TOP).length).toBeGreaterThanOrEqual(3);
    });

    for (let k = 0; k < SHAPES; k++) {
      test(`torre ${k}: a janela está livre`, () => {
        for (const [x0, y0] of [[2.5, 2.5], [3, 2]]) for (const x of steps(-x0, x0, 12)) for (const y of steps(-y0, y0, 10)) expect(DEEP.some((z) => cloud(k, x, y, z))).toBe(false);
      });

      test(`torre ${k}: a borda está entre 2,55 e 2,75 m do meio`, () => {
        for (const x of LANE)
          for (const up of [1, -1]) {
            const edge = steps(2, 3.5, 150).find((y) => DEEP.some((z) => cloud(k, x, up * y, z)))!;
            expect(edge).toBeGreaterThan(2.55);
            expect(edge).toBeLessThan(2.75);
          }
      });

      test(`torre ${k}: a frente visível fica perto da frente que bate`, () => {
        for (const x of LANE)
          for (const y of [-HALF - 1.1, -HALF - 0.8, HALF + 0.8, HALF + 1.1]) expect(Math.abs(Math.max(...DEEP.filter((z) => cloud(k, x, y, z))) - CFG.gate.depth / 2)).toBeLessThan(0.75);
      });

      test(`torre ${k}: há nuvem do mar até passar do teto`, () => {
        for (const gap of [LOW, HIGH]) {
          if (tops[k] + gap < TOP) continue;
          for (const x of LANE) for (const y of [...steps(-gap, -2.95, 12), ...steps(2.95, TOP - gap, 12)]) expect(DEEP.some((z) => cloud(k, x, y, z))).toBe(true);
        }
      });

      test(`torre ${k}: na linha da nave, sobra lugar para os colecionáveis à frente e atrás`, () => {
        for (const x of LANE) for (const y of steps(LO[1], HI[1], 60)) for (const z of steps(5.4, HI[2], 8)) expect(cloud(k, x, y, z)).toBe(false);
      });

      test(`torre ${k}: os dois pés chegam ao fundo da caixa, e dali o jogo os estica até o mar`, () => {
        for (const side of [-1, 1]) expect(steps(8, 14, 12).some((x) => DEEP.some((z) => cloud(k, side * x, LO[1], z)))).toBe(true);
      });
    }
  });
}
