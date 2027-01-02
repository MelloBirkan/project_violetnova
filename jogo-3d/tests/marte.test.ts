import { describe, expect, test } from 'bun:test';
import { Vector3, type BufferGeometry, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { Tier } from '../src/render/types';
import { rng } from '../src/sim/rng';
import { ACROSS, unpack } from '../src/worlds/kit/arches';
import { crossed, fracture, nuclei, sturdy, whole } from '../src/worlds/kit/fracture';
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

/** Triângulos que um portal partido pode pôr na tela, por nível; a sombra, feita pela malha de longe, cabe em metade disso. */
const RUIN: Record<Tier, number> = { 0: 17000, 1: 34000, 2: 46000 };

/** Metros quadrados de superfície de cada pedaço: o que não é parede. Com quase nada, ele é um espinho. */
function skins(ruin: BufferGeometry): number[] {
  const { position, piece, sheetUv } = ruin.attributes;
  const index = ruin.index!.array;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const areas = new Map<string, number>();
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]];
    [a, b, c].forEach((v, k) => v.fromArray(position.array, corners[k] * 3));
    const id = [piece.getX(corners[0]), piece.getY(corners[0]), piece.getZ(corners[0])].join();
    const skin = corners.every((i) => sheetUv.getY(i) >= 0) ? b.sub(a).cross(c.sub(a)).length() / 2 : 0;
    areas.set(id, (areas.get(id) ?? 0) + skin);
  }
  return [...areas.values()];
}

for (const world of ['marte', 'venus'])
  for (const tier of [0, 1, 2] as const)
    test(`${world}, nível ${tier}: o portal se parte sem braços de papel nem espinhos, e dentro da conta`, async () => {
      const file = Bun.file(`${import.meta.dir}/../public/mundos/${world}/portais-${tier}.glb`);
      const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
      const mesh = (name: string) => whole(unpack(scene.getObjectByName(name) as Mesh));
      const size = (g: BufferGeometry) => g.index!.count / 3;
      for (let k = 0; k < 4; k++) {
        const fine = mesh(`portal${k}`);
        const rand = rng(k + 1);
        const cores = sturdy(fine, nuclei(fine, rand));
        const cut = crossed(fine, cores, ACROSS[tier]);
        const { position } = cut.attributes;
        const at = Array.from({ length: position.count }, (_, i) => new Vector3().fromArray(position.array, i * 3));
        const home = at.map((v) => cores.reduce((best, c, j) => (c.distanceToSquared(v) < cores[best].distanceToSquared(v) ? j : best), 0));
        const index = cut.index!.array;
        let arm = 0;
        index.forEach((i, n) => {
          const j = index[n % 3 < 2 ? n + 1 : n - 2];
          if (home[i] !== home[j]) arm = Math.max(arm, at[i].distanceTo(at[j]));
        });
        expect(arm).toBeLessThanOrEqual(ACROSS[tier]);
        const ruin = fracture(cut, cores, rand, tier);
        expect(size(ruin)).toBeLessThan(RUIN[tier]);
        // `sturdy` mede por amostras: um ou outro pedaço fica abaixo do corte dele.
        expect(Math.min(...skins(ruin))).toBeGreaterThan(1.5);
        expect(size(fracture(mesh(`portal${k}-longe`), cores, rand, tier))).toBeLessThan(RUIN[tier] / 2);
      }
    });
