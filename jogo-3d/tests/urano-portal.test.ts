import { describe, expect, test } from 'bun:test';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import gems from '../public/mundos/urano/cristais.json';
import { CFG } from '../src/config';
import { rng } from '../src/sim/rng';
import { crown, unpack } from '../src/worlds/kit/arches';
import { mirror, whole } from '../src/worlds/kit/fracture';
import { ruin, splinters } from '../src/worlds/urano/splinters';

const steps = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
/** Largura do caminho da nave, com folga. */
const LANE = steps(-2.5, 2.5, 8);
const [LOW, HIGH] = CFG.world.gapY;
const TOP = CFG.world.ceiling + 0.4;
const solid = new MeshBasicMaterial({ side: DoubleSide });

/** O trecho do portal que cruza o caminho da nave: poucos triângulos, para os testes serem rápidos. */
function lane(g: BufferGeometry): Mesh {
  const [p, index] = [g.attributes.position, [...g.index!.array]];
  // Um cristal deitado atravessa o caminho inteiro sem ter nenhum ponto nele.
  const near = index.map((_, i) => i - (i % 3)).map((t) => [0, 1, 2].map((k) => p.getX(index[t + k]))).map((x) => Math.min(...x) < 3.6 && Math.max(...x) > -3.6);
  return new Mesh(g.clone().setIndex(index.filter((_, i) => near[i])), solid);
}

const cast = (m: Mesh, from: [number, number, number], to: [number, number, number]) => new Raycaster(new Vector3(...from), new Vector3(...to)).intersectObject(m);
const hits = (...ray: Parameters<typeof cast>) => cast(...ray).map((h) => h.point);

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

interface Solid {
  planes: { n: Vector3; d: number }[];
  /** As medidas de scripts/urano-portais.py: 24 números no gelo, 4 na laje. */
  gem: number[];
}

/** As peças de uma malha fechada, cada uma com os planos das faces dela. */
function solids(g: BufferGeometry): Map<number, Solid> {
  const { position, normal, color } = g.attributes;
  const out = new Map<number, Solid>();
  const faces = new Set<string>();
  for (let i = 0; i < position.count; i++) {
    const id = color.array[i * 4] + 256 * color.array[i * 4 + 1];
    const n = new Vector3().fromBufferAttribute(normal, i).normalize();
    const d = n.dot(new Vector3().fromBufferAttribute(position, i));
    const key = [id, ...n.toArray().map((v) => v.toFixed(2)), d.toFixed(1)].join();
    if (faces.has(key)) continue;
    faces.add(key);
    if (!out.has(id)) out.set(id, { planes: [], gem: gems[id] });
    out.get(id)!.planes.push({ n, d });
  }
  return out;
}

const inside = ({ planes }: Solid, p: Vector3) => planes.every(({ n, d }) => n.dot(p) < d + 0.08);

/** As peças que nada segura: nem têm o pé dentro de outra que fica nem, na fila da borda ou deitadas, encostam em alguma. */
function floating(all: readonly Solid[]): Solid[] {
  const held = new Set(all.filter((s) => s.gem.length === 4));
  let loose = all.filter((s) => !held.has(s));
  for (;;) {
    const caught = loose.filter(({ gem: [x, y, z, long, ax, ay, az, , ux, uy, uz, , wide] }) => {
      const foot = new Vector3(x, y, z);
      const axis = new Vector3(ax, ay, az);
      // O pé quebrado da fila de cima é a própria borda do vão: está à vista de propósito. O que a segura é o corpo dela.
      const edge = Math.abs(ay) < 0.1 || (Math.abs(x) < 5.6 && y > 2.3 && y < 4);
      const side = new Vector3(ux, uy, uz).multiplyScalar(wide);
      const around = [new Vector3(), side, side.clone().negate(), side.clone().cross(axis), axis.clone().cross(side)];
      const points = edge ? steps(0, 1, 16).flatMap((t) => around.map((o) => foot.clone().addScaledVector(axis, t * long).add(o))) : [foot];
      return points.some((p) => [...held].some((s) => inside(s, p)));
    });
    if (!caught.length) return loose;
    caught.forEach((s) => held.add(s));
    loose = loose.filter((s) => !held.has(s));
  }
}

/** Triângulos que a quebra de um portal pode ter, com os da sombra, por nível: é o que cabe na cena inteira sem passar do teto do nível. */
const BREAK = [9_500, 19_000, 23_000];

for (const tier of [0, 1, 2] as const) {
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

    for (const m of near) {
      const g = unpack(m);

      test(`${m.name}: nenhum cristal está solto no ar`, () => {
        const all = solids(g);
        expect(floating([...all.values()]).map((s) => s.gem.slice(0, 3))).toEqual([]);
        // A malha de longe tem menos peças: nenhuma pode ter perdido quem a segurava.
        const { color } = unpack(shapes.find((s) => s.name === `${m.name}-longe`)!).attributes;
        const ids = new Set(Array.from({ length: color.count }, (_, i) => color.array[i * 4] + 256 * color.array[i * 4 + 1]));
        expect(floating([...ids].map((id) => all.get(id)!)).map((s) => s.gem.slice(0, 3))).toEqual([]);
      });

      test(`${m.name}: a quebra cabe no peso e abre o caminho da câmera`, () => {
        const { broken, shade } = ruin(whole(g), rng(5), tier, 16);
        expect((broken.index!.count + shade.index!.count) / 3).toBeLessThan(BREAK[tier]);
        const { piece, position } = broken.attributes;
        const middle = new Set<number>();
        for (const i of broken.index!.array) if (piece.getW(i) < 0 && Math.abs(position.getX(i)) < 3.4 && position.getY(i) > -4.4) middle.add(i);
        expect([...middle].map((i) => [position.getX(i), position.getY(i)])).toEqual([]);
      });
    }

    for (const m of near)
      test(`${m.name}: o vão fecha em arco fora do caminho da nave, e não em quina de régua`, () => {
        const mesh = new Mesh(unpack(m), solid);
        const outline = (x: number) => steps(0, 3, 30).find((y) => hits(mesh, [x, y, 20], [0, 0, -1]).length) ?? 3;
        expect(Math.min(outline(-5.2), outline(5.2))).toBeLessThan(outline(0) - 0.6);
        expect(Math.max(outline(-5.6), outline(5.6))).toBeLessThan(outline(0) - 1.5);
      });

    for (const m of near)
      test(`${m.name}: a barriga da verga, que passa em cima da câmera, é quebrada e não lisa`, () => {
        const mesh = lane(unpack(m));
        const faces = steps(-2.5, 2.5, 20).flatMap((x) => steps(-3.2, 1.2, 22).map((z) => cast(mesh, [x, 0, z], [0, 1, 0])[0]?.face!.normal.y));
        expect(faces.filter((y) => y === undefined || Math.abs(y) > 0.998).length / faces.length).toBeLessThan(0.45);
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
