import { describe, expect, test } from 'bun:test';
import type { BufferGeometry, Mesh } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CFG } from '../src/config';
import { unpack } from '../src/worlds/kit/arches';
import { mirror, whole } from '../src/worlds/kit/fracture';

/** Meia largura do caminho da nave e a faixa em que a borda visível tem de ficar, a partir do meio do vão. */
const LANE = 2.5;
const EDGE = [2.55, 2.75];
/** Até onde a muralha vai, com o chão em 0 e o teto em 14,5. */
const TOP = 14.9;

type Triangle = [number, number, number][];

function* triangles(g: BufferGeometry): Generator<Triangle> {
  const [p, index] = [g.attributes.position.array, g.index!.array];
  for (let t = 0; t < index.length; t += 3) yield [0, 1, 2].map((k) => Array.from(p.slice(index[t + k] * 3, index[t + k] * 3 + 3))) as Triangle;
}

/** O pedaço do triângulo que fica entre dois valores de x. */
function slice(points: Triangle, from: number, to: number): Triangle {
  for (const [at, side] of [[from, 1], [to, -1]]) {
    const out: Triangle = [];
    points.forEach((a, i) => {
      const b = points[(i + 1) % points.length];
      const [da, db] = [(a[0] - at) * side, (b[0] - at) * side];
      if (da >= 0) out.push(a);
      if (da * db < 0) out.push(a.map((v, k) => v + ((b[k] - v) * da) / (da - db)) as [number, number, number]);
    });
    points = out;
  }
  return points;
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

for (const tier of [0, 1, 2]) {
  const file = Bun.file(`${import.meta.dir}/../public/mundos/terra/portais-${tier}.glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
  const meshes = new Map((scene.children as Mesh[]).map((m) => [m.name, m]));
  const names = [...meshes.keys()].filter((name) => /^portal\d$/.test(name));

  describe(`muralhas da Terra, nível ${tier}`, () => {
    for (const name of names)
      for (const far of ['', '-longe'])
        for (const flip of [false, true]) {
          const stone = whole(unpack(meshes.get(name + far)!));
          const all = [stone, whole(unpack(meshes.get(`${name}${far}-folhas`)!))].flatMap((g) => [...triangles(flip ? mirror(g) : g)]);
          const label = `${name}${far}${flip ? ' espelhada' : ''}`;

          test(`${label}: nada dentro do vão, e a borda começa onde a batida começa`, () => {
            const edges: number[] = [];
            for (const x of range(-LANE, LANE - 0.25, 0.25)) {
              const inside = all.flatMap((t) => slice(t, x, x + 0.25)).filter(([, , z]) => z < 4);
              for (const up of [1, -1]) edges.push(Math.min(...inside.map(([, y]) => y * up).filter((y) => y > 0)));
            }
            expect(Math.min(...edges)).toBeGreaterThanOrEqual(EDGE[0]);
            expect(Math.max(...edges)).toBeLessThanOrEqual(EDGE[1]);
          });

          test(`${label}: pedra de dentro do chão até acima do teto`, () => {
            const walls = [...triangles(flip ? mirror(stone) : stone)];
            const spans = range(-LANE, LANE - 0.5, 0.5).map((x) => walls.flatMap((t) => slice(t, x, x + 0.5)).map(([, y]) => y));
            const high = CFG.world.gapY[1];
            for (const y of spans) {
              expect(Math.min(...y) + high).toBeLessThan(0);
              // Com o vão no alto qualquer uma passa do teto; no mais baixo o jogo só usa as altas, e três bastam para não repetir.
              expect(Math.max(...y) + high).toBeGreaterThan(TOP);
            }
          });
        }

    for (const name of names)
      test(`${name}: a sombra tem o contorno da muralha, e a luz passa pelo vão`, () => {
        const [stone, shade] = ['-longe', '-sombra'].map((part) => [...triangles(unpack(meshes.get(name + part)!))]);
        const top = (all: Triangle[], x: number) => Math.max(...all.flatMap((t) => slice(t, x, x + 0.5)).map(([, y]) => y));
        for (const x of range(-9, 9, 1)) expect(Math.abs(top(stone, x) - top(shade, x))).toBeLessThan(1);
        for (const [, y] of shade.flatMap((t) => slice(t, -LANE, LANE))) expect(Math.abs(y)).toBeGreaterThan(EDGE[0]);
      });

    test('três muralhas passam do teto até com o vão mais baixo', () => {
      const tall = names.filter((name) => {
        const walls = [...triangles(unpack(meshes.get(name)!))];
        return range(-LANE, LANE - 0.5, 0.5).every((x) => Math.max(...walls.flatMap((t) => slice(t, x, x + 0.5)).map(([, y]) => y)) + CFG.world.gapY[0] > TOP);
      });
      expect(tall.length).toBeGreaterThanOrEqual(3);
    });
  });
}
