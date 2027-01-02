import { expect, test } from 'bun:test';
import sheet from '../public/mundos/jupiter/nuvens.json';
import { CFG } from '../src/config';
import { FLOCKS, SEED } from '../src/worlds/jupiter';
import { bolt, ROUND, scatter } from '../src/worlds/kit/clouds';

const sprites = sheet as unknown as Record<string, { at: number[]; shape: number[]; grid: number[]; cells: string }>;
/** Metade do vão mais estreito que um portal pode ter, em metros. */
const WINDOW = 5.5;
/** O espaçamento das nuvens em cada nível de qualidade. */
const THIN = [1.7, 1.15, 1];

test('nenhuma nuvem tapa o vão de um portal', () => {
  for (const thin of THIN)
    // A câmera voa em x = 0: o que está mais perto que o portal e fora da largura do vão nunca aparece na frente dele.
    for (const c of scatter(FLOCKS, SEED, thin)) expect(c.left < 0 ? -c.left - c.width : c.left).toBeGreaterThanOrEqual(WINDOW);
});

test('as nuvens vêm em ordem de distância e sempre iguais', () => {
  const clouds = scatter(FLOCKS, SEED);
  expect(clouds).toEqual(scatter(FLOCKS, SEED));
  for (let i = 1; i < clouds.length; i++) expect(clouds[i].far).toBeGreaterThanOrEqual(clouds[i - 1].far);
  expect(clouds[0].far).toBeGreaterThanOrEqual(0);
  expect(clouds.at(-1)!.far).toBeLessThan(ROUND);
});

test('um voo de 20 portais, no mundo de portais mais espaçados, não vê a mesma nuvem duas vezes', () => {
  expect(ROUND).toBeGreaterThan(CFG.gate.first + 20 * 90);
});

test('toda nuvem dos bandos está na folha, com a malha certa', () => {
  for (const { left, right } of FLOCKS) for (const name of [...left, ...right]) expect(sprites[name]).toBeDefined();
  for (const { at, grid, cells } of Object.values(sprites)) {
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...at)).toBeLessThanOrEqual(1);
    expect(cells).toHaveLength(grid[0] * grid[1]);
    expect(cells).toContain('1');
  }
});

test('o relâmpago acende no máximo uma vez a cada quatro segundos e nunca de repente', () => {
  const DIM = 0.03;
  let [last, before, flashes] = [-10, 0, 0];
  for (let i = 0; i < 20 * 60 * 60; i++) {
    const { glow } = bolt(i / 60);
    if (glow >= DIM && before < DIM) {
      expect(i / 60 - last).toBeGreaterThan(4);
      last = i / 60;
      flashes++;
    }
    expect(glow - before).toBeLessThan(0.35);
    before = glow;
  }
  expect(flashes).toBeGreaterThan(80);
});
