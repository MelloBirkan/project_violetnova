import { describe, expect, test } from 'bun:test';
import { heightAt } from '../src/worlds/kit/land';
import { PERIOD, placeRocks, relief } from '../src/worlds/venus/relief';

const land = relief(PERIOD);
const height = (x: number, z: number) => heightAt(land, x, z);

describe('chão de Vênus', () => {
  test('ao lado de um portal o chão não desce além do que o pé da rocha alcança', () => {
    let lowest = 0;
    for (let z = 0; z < PERIOD; z++) for (let x = -20; x <= 20; x++) lowest = Math.min(lowest, height(x, -z));
    expect(lowest).toBeGreaterThan(-3);
  });

  test('no caminho da nave o chão fica a menos de 0,4 m de y = 0', () => {
    let worst = 0;
    for (let z = 0; z < PERIOD; z += 0.5) for (let x = -8; x <= 8; x += 0.5) worst = Math.max(worst, Math.abs(height(x, -z)));
    expect(worst).toBeLessThan(0.4);
  });

  test('os morros de lava velha crescem para os lados e o relevo se repete sem emenda', () => {
    expect(land.h.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(4);
    for (const [x, z] of [[3.2, -7.7], [-61, 40.3], [255.9, -255.9]]) {
      expect(height(x, z - PERIOD * 9)).toBeCloseTo(height(x, z), 4);
      expect(Math.abs(height(x, z) - height(x + 0.1, z + 0.1))).toBeLessThan(0.25);
    }
  });

  test('nenhuma pedra alta no caminho da nave', () => {
    const rocks = placeRocks(land);
    expect(rocks.length).toBeGreaterThan(500);
    for (const r of rocks) if (Math.abs(r.x) - r.r < 5) expect(r.r).toBeLessThanOrEqual(0.2);
  });
});
