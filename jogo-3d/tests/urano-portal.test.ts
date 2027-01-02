import { describe, expect, test } from 'bun:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import gems from '../public/mundos/urano/cristais.json';
import { CFG } from '../src/config';
import { rng } from '../src/sim/rng';
import { crown, unpack } from '../src/worlds/kit/arches';
import { mirror, whole } from '../src/worlds/kit/fracture';
import { splinters } from '../src/worlds/urano/splinters';

const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
/** Largura do caminho da nave, com folga. */
const LANE = steps(-2.5, 2.5, 8);
const [LOW, HIGH] = CFG.world.gapY;
const TOP = CFG.world.ceiling + 0.4;
const solid = new MeshBasicMaterial({ side: DoubleSide });

/** O trecho do portal que cruza o caminho da nave: poucos triângulos, para os testes serem rápidos. */
function lane(g: BufferGeometry): Mesh {
  const [p, index] = [g.attributes.position, [...g.index!.array]];
  const near = index.map((_, i) => i - (i % 3)).map((t) => [0, 1, 2].some((k) => Math.abs(p.getX(index[t + k])) < 3.6));
  return new Mesh(g.clone().setIndex(index.filter((_, i) => near[i])), solid);
}

const hits = (m: Mesh, from: [number, number, number], to: [number, number, number]) =>
  new Raycaster(new Vector3(...from), new Vector3(...to)).intersectObject(m).map((h) => h.point);

/** O volume de cada pedaço de uma malha fechada, pela chave que `of` dá a cada ponto. */
function volumes(g: BufferGeometry, of: (i: number) => string): Map<string, number> {
  const [p, index, out] = [g.attributes.position, g.index!.array, new Map<string, number>()];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < index.length; t += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, index[t + k]));
    const key = of(index[t]);
    out.set(key, (out.get(key) ?? 0) + a.dot(b.cross(c)) / 6);
  }
  return out;
}

for (const tier of [0, 1, 2]) {
  const file = Bun.file(`${import.meta.dir}/../public/mundos/urano/portais-${tier}.glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
  const shapes = scene.children as Mesh[];
  const near = shapes.filter((m) => !m.name.endsWith('-longe'));

  describe(`cristais de Urano, nível ${tier}`, () => {
    test('há três formas ou mais para o vão mais baixo', () => {
      expect(near.filter((m) => crown(unpack(m)) + LOW > TOP).length).toBeGreaterThanOrEqual(3);
    });

    test('todo cristal tem as medidas dele na tabela', () => {
      for (const m of shapes) {
        const { color } = unpack(m).attributes;
        for (let i = 0; i < color.count; i++) {
          const [low, high, , kind] = color.array.subarray(i * 4, i * 4 + 4);
          expect(gems[low + 256 * high]).toHaveLength(kind ? 24 : 4);
        }
      }
    });

    for (const { name } of near)
      test(`${name}: as lascas somam o volume do cristal de que saíram`, () => {
        const g = unpack(near.find((m) => m.name === name)!);
        const broken = splinters(g, rng(5));
        const gem = (c: ArrayLike<number>) => (i: number) => `${c[i * 4] + 256 * c[i * 4 + 1]}`;
        const before = volumes(g, gem(g.attributes.color.array));
        const after = volumes(broken, gem(broken.attributes.color.array));
        expect(after.size).toBe(before.size);
        for (const [id, v] of before) expect(Math.abs(after.get(id)! - v)).toBeLessThan(0.02 + 0.03 * v);
        // Cada lasca é fechada e tem o miolo dela por dentro.
        const { piece } = broken.attributes;
        for (const v of volumes(broken, (i) => [0, 1, 2].map((k) => piece.array[i * 4 + k].toFixed(3)).join()).values()) expect(v).toBeGreaterThan(-1e-3);
      });

    for (const shape of shapes)
      for (const flip of [false, true]) {
        const far = shape.name.endsWith('-longe');
        const whole_ = flip ? mirror(whole(unpack(shape))) : unpack(shape);
        const m = lane(whole_);
        const name = `${shape.name}${flip ? ' espelhado' : ''}`;

        test(`${name}: nada dentro do vão no caminho da nave`, () => {
          for (const x of LANE) for (const y of steps(-2.5, 2.5, 6)) expect(hits(m, [x, y, 20], [0, 0, -1])).toEqual([]);
        });

        // De longe a borda é um traço: vale a de perto, que é a que se vê na hora de passar.
        test.skipIf(far)(`${name}: a borda está entre 2,55 e 2,75 m do meio`, () => {
          for (const x of LANE)
            for (const up of [1, -1]) {
              const edge = Math.min(...steps(-1.5, 1.5, 10).flatMap((z) => hits(m, [x, 0, z], [0, up, 0]).map((p) => Math.abs(p.y))));
              expect(edge).toBeGreaterThan(2.55);
              expect(edge).toBeLessThan(2.75);
            }
        });

        test(`${name}: há cristal ou laje do mar até passar do teto`, () => {
          for (const gap of [LOW, HIGH]) {
            if (crown(whole_) + gap < TOP) continue;
            for (const x of LANE)
              for (const y of [...steps(-gap, -2.95, 12), ...steps(2.95, TOP - gap, 12)]) expect(hits(m, [x, y, 20], [0, 0, -1])).not.toEqual([]);
          }
        });
      }
  });
}
