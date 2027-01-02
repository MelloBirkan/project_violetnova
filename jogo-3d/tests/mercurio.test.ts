import { describe, expect, test } from 'bun:test';
import { heightAt } from '../src/worlds/kit/land';
import { placeRocks } from '../src/worlds/lua/heightfield';
import { heightfield, PERIOD } from '../src/worlds/mercurio/heightfield';

const field = heightfield();
const ground = (x: number, z: number) => heightAt(field, x, z);

describe('chão de Mercúrio', () => {
  test('ao lado de um portal o chão não desce além do que o pé da rocha alcança', () => {
    let lowest = 0;
    for (let z = 0; z < PERIOD; z++) for (let x = -20; x <= 20; x++) lowest = Math.min(lowest, ground(x, -z));
    expect(lowest).toBeGreaterThan(-3);
  });

  test('no caminho da nave o chão fica a menos de 0,4 m de y = 0', () => {
    let worst = 0;
    for (let z = 0; z < PERIOD; z += 0.5) for (let x = -8; x <= 8; x += 0.5) worst = Math.max(worst, Math.abs(ground(x, -z)));
    expect(worst).toBeLessThan(0.4);
  });

  test('o relevo se repete sem emenda, com a escarpa e as crateras fundas dos lados', () => {
    for (const [x, z] of [[3.2, -7.7], [-61, 40.3], [255.9, -255.9]]) {
      expect(ground(x, z - PERIOD * 9)).toBeCloseTo(ground(x, z), 4);
      expect(Math.abs(ground(x, z) - ground(x + 0.1, z + 0.1))).toBeLessThan(0.3);
    }
    expect(field.h.reduce((a, b) => Math.min(a, b))).toBeLessThan(-8);
    expect(field.h.reduce((a, b) => Math.max(a, b))).toBeGreaterThan(5);
  });

  test('há cavidades claras à vista em qualquer ponto do caminho, e nenhuma vira lago', () => {
    const { n, cell, hollow } = field;
    for (let from = 0; from < PERIOD; from += 32) {
      let seen = 0;
      // O que a câmera vê pela frente: de 20 a 180 m, num leque.
      for (let ahead = 20; ahead < 180; ahead += 2) {
        for (let x = -0.7 * ahead; x < 0.7 * ahead; x += 2) {
          const [i, j] = [(x + PERIOD / 2) / cell, (PERIOD * 1.5 - from - ahead) / cell].map((v) => Math.round(v) & (n - 1));
          if (hollow[j * n + i] > 0.3) seen += 4;
        }
      }
      expect(seen).toBeGreaterThan(120);
    }
    expect(hollow.reduce((a, b) => Math.max(a, b))).toBeLessThan(5);
    expect(hollow.filter((v) => v > 0).length / hollow.length).toBeLessThan(0.02);
  });

  test('nenhuma pedra alta no caminho da nave', () => {
    for (const r of placeRocks(field)) if (Math.abs(r.x) - r.r < 5) expect(r.r).toBeLessThanOrEqual(0.2);
  });
});
