import { describe, expect, test } from 'bun:test';
import { heightAt } from '../src/worlds/kit/land';
import { PERIOD, placeRocks, relief } from '../src/worlds/marte/relief';

const field = relief(1024);
const height = (x: number, z: number) => heightAt(field, x, z);

describe('chão de Marte', () => {
  test('no caminho da nave o chão fica a menos de 0,4 m de y = 0', () => {
    let worst = 0;
    for (let z = 0; z < PERIOD; z += 0.5) for (let x = -8; x <= 8; x += 0.5) worst = Math.max(worst, Math.abs(height(x, -z)));
    expect(worst).toBeLessThan(0.4);
  });

  test('ao lado de um portal o chão não desce além do que o pé da rocha alcança', () => {
    let lowest = 0;
    for (let z = 0; z < PERIOD; z++) for (let x = -20; x <= 20; x++) lowest = Math.min(lowest, height(x, -z));
    expect(lowest).toBeGreaterThan(-3);
  });

  test('o relevo cresce para os lados, sem tapar as mesas pintadas, e se repete sem emenda', () => {
    const highest = field.h.reduce((a, b) => Math.max(a, b));
    expect(highest).toBeGreaterThan(4);
    expect(highest).toBeLessThan(12);
    for (const [x, z] of [[3.2, -7.7], [-61, 40.3], [255.9, -255.9]]) {
      expect(height(x, z - PERIOD * 9)).toBeCloseTo(height(x, z), 4);
      expect(Math.abs(height(x, z) - height(x + 0.1, z + 0.1))).toBeLessThan(0.25);
    }
  });

  test('o aparelho fraco vê o mesmo relevo, com metade dos pontos', () => {
    const coarse = relief(512);
    for (const [x, z] of [[0, 0], [40, -96], [-120, 32]]) expect(heightAt(coarse, x, z)).toBeCloseTo(height(x, z), 1);
  });

  test('nenhuma pedra alta no caminho da nave', () => {
    for (const r of placeRocks()) if (Math.abs(r.x) - r.r < 5) expect(r.r).toBeLessThanOrEqual(0.2);
  });
});
