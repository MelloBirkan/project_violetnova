import { describe, expect, test } from 'bun:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry, type Intersection } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CFG } from '../src/config';
import { crown, unpack } from '../src/worlds/kit/arches';
import { mirror, whole } from '../src/worlds/kit/fracture';

const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
/** Largura do caminho da nave, com folga. */
const LANE = steps(-2.5, 2.5, 8);
const [LOW, HIGH] = CFG.world.gapY;
const TOP = CFG.world.ceiling + 0.4;
const solid = new MeshBasicMaterial({ side: DoubleSide });

/** O trecho da torre que cruza o caminho da nave: poucos triângulos, para os testes serem rápidos. */
function lane(g: BufferGeometry): Mesh {
  const [p, index] = [g.attributes.position, [...g.index!.array]];
  const near = index.map((_, i) => i - (i % 3)).map((t) => [0, 1, 2].some((k) => Math.abs(p.getX(index[t + k])) < 3.6));
  return new Mesh(g.clone().setIndex(index.filter((_, i) => near[i])), solid);
}

type Point = [number, number, number];
const hits = (m: Mesh, from: Point, to: Point) => new Raycaster(new Vector3(...from), new Vector3(...to)).intersectObject(m);

/** Onde a casca acaba o vértice é transparente e o shader a desfaz: dali para a beirada já não é nuvem que se veja. */
function opaque({ object, face, barycoord }: Intersection): boolean {
  const { color } = (object as Mesh).geometry.attributes;
  const [a, b, c] = [face!.a, face!.b, face!.c].map((i) => color.getW(i));
  return new Vector3(a, b, c).dot(barycoord!) > 0.5;
}

for (const tier of [0, 1, 2]) {
  const file = Bun.file(`${import.meta.dir}/../public/mundos/jupiter/portais-${tier}.glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
  const towers = scene.children as Mesh[];

  describe(`torres de Júpiter, nível ${tier}`, () => {
    test('há três formas ou mais para o vão mais baixo', () => {
      const tall = towers.filter((m) => !m.name.endsWith('-longe') && crown(unpack(m)) + LOW > TOP);
      expect(tall.length).toBeGreaterThanOrEqual(3);
    });

    for (const tower of towers)
      for (const flip of [false, true]) {
        const far = tower.name.endsWith('-longe');
        const shape = flip ? mirror(whole(unpack(tower))) : unpack(tower);
        const m = lane(shape);
        const name = `${tower.name}${flip ? ' espelhada' : ''}`;

        test(`${name}: nada dentro do vão no caminho da nave`, () => {
          for (const x of LANE) for (const y of steps(-2.5, 2.5, 6)) expect(hits(m, [x, y, 20], [0, 0, -1])).toEqual([]);
        });

        // De longe a borda é um traço: vale a de perto, que é a que se vê na hora de passar.
        if (!far)
          test(`${name}: a borda está entre 2,55 e 2,75 m do meio`, () => {
            for (const x of LANE)
              for (const up of [1, -1]) {
                const edge = Math.min(...steps(-1.5, 1.5, 10).flatMap((z) => hits(m, [x, 0, z], [0, up, 0]).filter(opaque).map((h) => Math.abs(h.point.y))));
                expect(edge).toBeGreaterThan(2.55);
                expect(edge).toBeLessThan(2.75);
              }
          });

        test(`${name}: há nuvem do mar até passar do teto`, () => {
          for (const gap of [LOW, HIGH]) {
            if (crown(shape) + gap < TOP) continue;
            for (const x of LANE)
              for (const y of [...steps(-gap, -2.95, 12), ...steps(2.95, TOP - gap, 12)]) expect(hits(m, [x, y, 20], [0, 0, -1]).some(opaque)).toBe(true);
          }
        });

        test(`${name}: na linha da nave, sobra lugar para os colecionáveis à frente e atrás`, () => {
          for (const x of LANE)
            for (const y of steps(-HIGH, TOP - LOW, 30)) for (const { point } of hits(m, [x, y, 20], [0, 0, -1])) expect(Math.abs(point.z)).toBeLessThan(5.4);
        });
      }
  });
}
