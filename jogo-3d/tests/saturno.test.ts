import { expect, test } from 'bun:test';
import type { Mesh } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sheet from '../public/mundos/saturno/nuvens.json';
import { CFG } from '../src/config';
import { unpack } from '../src/worlds/kit/arches';
import { FLOCKS, SEED } from '../src/worlds/saturno';
import { ROUND, scatter } from '../src/worlds/kit/clouds';

const sprites = sheet as unknown as Record<string, { at: number[]; grid: number[]; cells: string }>;
const folder = `${import.meta.dir}/../public/mundos/saturno`;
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

test('toda nuvem dos bandos está na folha, com a malha certa', () => {
  for (const { left, right } of FLOCKS) for (const name of [...left, ...right]) expect(sprites[name]).toBeDefined();
  for (const { at, grid, cells } of Object.values(sprites)) {
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...at)).toBeLessThanOrEqual(1);
    expect(cells).toHaveLength(grid[0] * grid[1]);
    expect(cells).toContain('1');
  }
});

for (const tier of [0, 1, 2])
  test(`nível ${tier}: todo portal tem cristais, e nenhum entra no vão nem fica solto no caminho da nave`, async () => {
    const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await Bun.file(`${folder}/portais-${tier}.glb`).arrayBuffer(), '');
    for (const mesh of (scene.children as Mesh[]).filter((m) => /^portal\d(-longe)?$/.test(m.name))) {
      const { position: p, color } = unpack(mesh).attributes;
      let corners = 0;
      for (let i = 0; i < p.count; i++) {
        // O zero no azul da tinta é a marca dos cristais.
        if (color.getZ(i) > 0.05) continue;
        corners++;
        const [x, y, z] = [Math.abs(p.getX(i)), Math.abs(p.getY(i)), p.getZ(i)];
        expect(x > WINDOW || y > CFG.gate.gap / 2).toBe(true);
        expect(x > 2.5 || z < 5.4).toBe(true);
      }
      expect(corners).toBeGreaterThan(100);
    }
  });
