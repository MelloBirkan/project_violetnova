import { expect, test } from 'bun:test';
import { Box3, type Mesh } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { unpack } from '../src/worlds/kit/arches';
import { SMALL } from '../src/worlds/kit/stones';
import { placeRocks, relief } from '../src/worlds/lua/heightfield';
import { LEAST } from '../src/worlds/lua/terrain';

/** Medida de cada peça da Lua em cada nível: esquerda, direita e alto, em metros. */
const sizes = new Map<string, number[][]>();
for (const tier of [0, 1, 2]) {
  const file = Bun.file(`${import.meta.dir}/../public/mundos/lua/portais-${tier}.glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
  for (const mesh of scene.children as Mesh[]) {
    const { position } = unpack(mesh).attributes;
    const { min, max } = new Box3().setFromArray(position.array as Float32Array);
    const name = mesh.name.replace('-longe', '');
    sizes.set(name, [...(sizes.get(name) ?? []), [min.x, max.x, max.y]]);
  }
}

// O nível 0 já perdeu quase todas as pedras de um pé na troca da forma de longe pela de perto.
test.each([...sizes])('%s tem o mesmo tamanho de longe e de perto, nos três níveis', (name, boxes) => {
  expect(boxes).toHaveLength(6);
  for (const side of [0, 1, 2]) {
    const all = boxes.map((box) => box[side]);
    expect(Math.max(...all) - Math.min(...all)).toBeLessThan(name.startsWith('pedras') ? 1 : 0.6);
  }
});

// Com a lista das pequenas vazia, o número de triângulos a desenhar sai NaN.
test('sobram pedras soltas pequenas e grandes nos três níveis', () => {
  const rocks = placeRocks(relief(512));
  for (const least of LEAST) {
    const left = rocks.filter((rock) => rock.r >= least);
    expect(left.some((rock) => rock.r < SMALL)).toBe(true);
    expect(left.some((rock) => rock.r >= SMALL)).toBe(true);
  }
});
