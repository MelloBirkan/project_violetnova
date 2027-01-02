import { describe, expect, test } from 'bun:test';
import { throttle } from '../src/render/ship';

/** Força do motor depois de `seconds` com o dedo na tela ou fora dela. */
const after = (from: number, thrust: boolean, seconds: number, rate = 60) => {
  let burst = from;
  for (let i = 0; i < Math.round(seconds * rate); i++) burst = throttle(burst, thrust, 1 / rate);
  return burst;
};

describe('o jato responde ao dedo', () => {
  test('no primeiro quadro já aparece, e em dois décimos está cheio', () => {
    for (const rate of [30, 60, 120]) {
      expect(throttle(0, true, 1 / rate)).toBeGreaterThan(0.7);
      expect(after(0, true, 0.2, rate)).toBeGreaterThan(0.95);
    }
  });

  test('ao soltar, morre: metade no primeiro décimo e quase nada em três', () => {
    for (const rate of [30, 60, 120]) {
      expect(after(1, false, 0.1, rate)).toBeLessThan(0.5);
      expect(after(1, false, 0.3, rate)).toBeLessThan(0.06);
    }
  });

  test('um toque curto não apaga nem passa do máximo', () => {
    expect(after(after(1, true, 0.05), true, 3)).toBeLessThanOrEqual(1);
    expect(throttle(0.9, true, 1 / 60)).toBeGreaterThan(0.9);
  });
});
