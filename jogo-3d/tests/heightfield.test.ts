import { describe, expect, test } from 'bun:test';
import { heightAt } from '../src/worlds/kit/land';
import { heightfield, PERIOD, placeRocks } from '../src/worlds/lua/heightfield';

const groundHeight = (x: number, z: number) => heightAt(heightfield(), x, z);

describe('chão da Lua', () => {
  test('ao lado de um portal o chão não desce além do que o pé da rocha alcança', () => {
    let lowest = 0;
    for (let z = 0; z < PERIOD; z++) for (let x = -20; x <= 20; x++) lowest = Math.min(lowest, groundHeight(x, -z));
    expect(lowest).toBeGreaterThan(-3);
  });

  test('no caminho da nave o chão fica a menos de 0,4 m de y = 0', () => {
    let worst = 0;
    for (let z = 0; z < PERIOD; z += 0.5) for (let x = -8; x <= 8; x += 0.5) worst = Math.max(worst, Math.abs(groundHeight(x, -z)));
    expect(worst).toBeLessThan(0.4);
  });

  test('o relevo cresce para os lados e se repete sem emenda', () => {
    const { h } = heightfield();
    expect(h.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(8);
    for (const [x, z] of [[3.2, -7.7], [-61, 40.3], [255.9, -255.9]]) {
      expect(groundHeight(x, z - PERIOD * 9)).toBeCloseTo(groundHeight(x, z), 4);
      expect(Math.abs(groundHeight(x, z) - groundHeight(x + 0.1, z + 0.1))).toBeLessThan(0.25);
    }
  });

  test('nenhuma pedra alta no caminho da nave', () => {
    for (const r of placeRocks(heightfield())) if (Math.abs(r.x) - r.r < 5) expect(r.r).toBeLessThanOrEqual(0.2);
  });
});
