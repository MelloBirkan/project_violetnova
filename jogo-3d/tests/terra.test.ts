import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { physicsFor } from '../src/config';
import { worldOf } from '../src/data/worlds';
import type { Tier } from '../src/render/types';
import { heightAt } from '../src/worlds/kit/land';
import { landing } from '../src/worlds/terra/bits';
import { CLUMPS, PATCHES, TILE } from '../src/worlds/terra/ground';
import { grid, LAYERS, SNAP, VIEWS } from '../src/worlds/terra/meadow';
import { LANE, makeRelief } from '../src/worlds/terra/relief';
import { CLEARING, plantWoods, TREE } from '../src/worlds/terra/woods';

const TIERS: Tier[] = [0, 1, 2];
const relief = makeRelief();

describe('Terra', () => {
  test('no caminho da nave o chão é quase plano, e dos lados sobem colinas mansas', () => {
    let [lane, top, steep] = [0, 0, 0];
    for (let z = 0; z < relief.period; z += 2)
      for (let x = -200; x <= 200; x += 2) {
        const y = heightAt(relief, x, z);
        if (Math.abs(x) < LANE) lane = Math.max(lane, Math.abs(y));
        top = Math.max(top, y);
        steep = Math.max(steep, Math.abs(heightAt(relief, x + 2, z) - y) / 2, Math.abs(heightAt(relief, x, z + 2) - y) / 2);
      }
    expect(lane).toBeLessThan(0.15);
    expect(top).toBeGreaterThan(8);
    expect(top).toBeLessThan(20);
    expect(steep).toBeLessThan(0.75);
  });

  test('cada fileira de touceiras cai sempre no mesmo lugar do mundo', () => {
    for (const tier of TIERS) for (const [, step] of LAYERS[tier]) expect((SNAP / step) % 1).toBeCloseTo(0, 9);
  });

  test('o capim cabe no orçamento de triângulos de cada nível', () => {
    const wide = (aspect: number) => VIEWS.findIndex((v) => v >= Math.tan((25 * Math.PI) / 180) * aspect);
    for (const tier of TIERS) {
      const { cells, counts } = grid(tier);
      expect(cells.length).toBe(counts.at(-1)! * 3);
      // Computador em 16:9; celular deitado de 19,5:9.
      expect(counts[wide(tier === 2 ? 16 / 9 : 19.5 / 9)] * 2).toBeLessThan([10_000, 45_000, 100_000][tier]);
    }
  });

  test('o que voa na batida pousa na hora certa', () => {
    const g = physicsFor(worldOf('terra')).gravity;
    for (const [y, vy, drag] of [[0.2, 9, 0.5], [6, -2, 3.4], [1, 0, 0.5]]) {
      let [h, v, t] = [y, vy, 0];
      for (const dt = 1e-4; h > 0; t += dt) {
        v += (-g - drag * v) * dt;
        h += v * dt;
      }
      expect(landing(y, vy, drag)).toBeCloseTo(t, 2);
    }
  });

  test('o script que assa e o jogo usam as mesmas medidas', () => {
    const script = readFileSync(new URL('../scripts/terra-campo.py', import.meta.url), 'utf8');
    const value = (name: string) => Number(script.match(new RegExp(`^${name} = ([\\d.]+)`, 'm'))?.[1]);
    expect(['TILE', 'CLUMPS', 'PATCHES', 'TREE'].map(value)).toEqual([TILE, CLUMPS, PATCHES, TREE]);
  });

  test('nenhuma árvore fica perto do caminho da nave', () => {
    const trees = plantWoods(relief);
    expect(trees.length).toBeGreaterThan(60);
    for (const { x } of trees) expect(Math.abs(x)).toBeGreaterThan(CLEARING);
  });

  test('o mundo inteiro cabe no orçamento de download de cada nível', () => {
    const folder = new URL('../public/mundos/terra/', import.meta.url);
    for (const tier of TIERS) {
      const files = readdirSync(folder).filter((f) => !/-\d\./.test(f) || f.includes(`-${tier}.`));
      const mb = files.reduce((sum, f) => sum + statSync(new URL(f, folder)).size / 1e6, 0);
      expect(mb).toBeLessThan([1.2, 2.5, 5][tier]);
    }
  });
});
