import { expect, test } from 'bun:test';
import type { Mesh } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sheet from '../public/mundos/saturno/nuvens.json';
import { CFG } from '../src/config';
import type { Tier } from '../src/render/types';
import { rng } from '../src/sim/rng';
import { unpack } from '../src/worlds/kit/arches';
import { fracture, nuclei, whole } from '../src/worlds/kit/fracture';
import { FLOCKS, SEED } from '../src/worlds/saturno';
import { ROUND, scatter } from '../src/worlds/kit/clouds';

/** As malhas dos portais de um nível, pelo nome. */
async function portals(tier: number): Promise<Record<string, Mesh>> {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await Bun.file(`${folder}/portais-${tier}.glb`).arrayBuffer(), '');
  return Object.fromEntries((scene.children as Mesh[]).filter((m) => /^portal\d(-longe)?$/.test(m.name)).map((m) => [m.name, m]));
}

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
    for (const mesh of Object.values(await portals(tier))) {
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

/** O trecho reto mais comprido, em metros, da borda de cima (`side` 1) ou de baixo (-1) do vão, na faixa por onde a nave passa. */
function straightest(mesh: Mesh, side: 1 | -1): number {
  const { attributes, index } = unpack(mesh);
  const [p, of, step, half] = [attributes.position, index!.array, 0.05, 3];
  const edge = new Float32Array((2 * half) / step + 1).fill(Infinity);
  for (let i = 0; i < of.length; i++) {
    const [a, b] = [of[i], of[i % 3 === 2 ? i - 2 : i + 1]];
    const [xa, xb, ya, yb] = [p.getX(a), p.getX(b), p.getY(a) * side, p.getY(b) * side];
    // A aresta do triângulo vizinho vem no outro sentido: basta a que vai para a direita.
    if (xa >= xb || Math.min(ya, yb) < 1.5) continue;
    for (let k = Math.max(0, Math.ceil((xa + half) / step)); k < edge.length && k * step - half <= xb; k++)
      edge[k] = Math.min(edge[k], ya + ((yb - ya) * (k * step - half - xa)) / (xb - xa));
  }
  let [best, run] = [0, 0];
  for (let k = 2; k < edge.length; k++) best = Math.max(best, (run = Math.abs(edge[k] - 2 * edge[k - 1] + edge[k - 2]) < 1e-3 ? run + 1 : 0));
  return (best + 1) * step;
}

for (const [tier, limit] of [2.2, 1, 1].entries())
  test(`nível ${tier}: a borda do vão é de pedra, sem trecho reto comprido`, async () => {
    const meshes = await portals(tier);
    for (const k of [0, 1, 2, 3]) for (const side of [1, -1] as const) expect(straightest(meshes[`portal${k}`], side)).toBeLessThanOrEqual(limit);
  });

// Um portal aberto em pedaços, na tela e no mapa de sombra. Dos tetos de 60, 150 e 300 mil triângulos sobram 48, 130 e 240 mil para o resto da cena.
for (const [tier, limit] of [12_000, 20_000, 60_000].entries())
  test(`nível ${tier}: o portal desfeito cabe no que a cena aguenta`, async () => {
    const meshes = await portals(tier);
    for (const k of [0, 1, 2, 3]) {
      const [fine, coarse] = [meshes[`portal${k}`], meshes[`portal${k}-longe`]].map((m) => whole(unpack(m)));
      const rand = rng(k + 1);
      const cores = nuclei(fine, rand);
      // Abaixo do nível 2 é a malha de longe que se parte; nele, ela só faz a sombra (`lean`, em src/worlds/kit/arches.ts).
      const [seen, shade] = [tier < 2 ? coarse : fine, coarse].map((g) => fracture(g, cores, rand, tier as Tier).index!.count / 3);
      expect(seen + shade).toBeLessThanOrEqual(limit);
    }
  });
