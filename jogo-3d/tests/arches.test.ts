import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import type { BufferGeometry, Mesh } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CFG } from '../src/config';
import { crown, unpack } from '../src/worlds/kit/arches';
import { mirror, whole } from '../src/worlds/kit/fracture';

type Axis = 0 | 1 | 2;

/** Todos os cruzamentos de uma reta paralela a `axis` com a malha. */
function crossings(m: BufferGeometry, axis: Axis, u: number, v: number): number[] {
  const [a, b] = ([0, 1, 2] as const).filter((k) => k !== axis);
  const [p, index] = [m.attributes.position.array, m.index!.array];
  const at = (t: number, k: number) => p[index[t] * 3 + k];
  const out: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const [x0, y0] = [at(t, a) - u, at(t, b) - v];
    const [x1, y1] = [at(t + 1, a) - u, at(t + 1, b) - v];
    const [x2, y2] = [at(t + 2, a) - u, at(t + 2, b) - v];
    const [w0, w1, w2] = [x1 * y2 - x2 * y1, x2 * y0 - x0 * y2, x0 * y1 - x1 * y0];
    if (Math.min(w0, w1, w2) < 0 && Math.max(w0, w1, w2) > 0) continue;
    const sum = w0 + w1 + w2;
    if (sum) out.push((w0 * at(t, axis) + w1 * at(t + 1, axis) + w2 * at(t + 2, axis)) / sum);
  }
  return out;
}

/** Só os triângulos perto do caminho da nave: são um quinto da malha. */
function corridor(m: BufferGeometry): BufferGeometry {
  const [p, index] = [m.attributes.position.array, m.index!.array];
  const keep: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const x = [0, 1, 2].map((k) => p[index[t + k] * 3]);
    if (Math.min(...x) < 3.1 && Math.max(...x) > -3.1) keep.push(index[t], index[t + 1], index[t + 2]);
  }
  return m.clone().setIndex(keep);
}

const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const CORRIDOR = range(-1.9, 1.9, 0.19);
const HALF = CFG.gate.gap / 2;
/** Onde procurar os pés de um portal, e o mais baixo que o relevo chega ali. */
const FEET: Record<string, { x: number; lowest: number }> = { terra: { x: 9, lowest: -1 } };

const folder = `${import.meta.dir}/../public/mundos`;
for (const path of [...new Glob('*/portais-*.glb').scanSync(folder)].sort()) {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await Bun.file(`${folder}/${path}`).arrayBuffer(), '');
  const arches = (scene.children as Mesh[]).filter((m) => /^portal\d$/.test(m.name));
  const { x: foot, lowest } = FEET[path.split('/')[0]] ?? { x: 13, lowest: -3 };
  // As torres de Júpiter são volumes: a malha é só o miolo, por dentro da nuvem, e quem confere o resto é tests/jupiter-portal.test.ts.
  const hidden = path.startsWith('jupiter/');
  // Onde há folhagem no caminho da nave, a borda que se vê é a dela: quem confere é o teste do próprio mundo.
  const bare = !hidden && !scene.children.some((m) => m.name.endsWith('-folhas') && corridor(unpack(m as Mesh)).index!.count);

  describe(path, () => {
    test.if(!hidden)('há forma para qualquer altura de vão, sem repetir as duas anteriores', () => {
      const tops = arches.map((m) => crown(unpack(m)));
      const lowest = CFG.world.gapY[0];
      expect(tops.filter((top) => top + lowest > CFG.world.ceiling + 0.4).length).toBeGreaterThanOrEqual(3);
    });

    test.if(!hidden)('os pés entram no chão até no vão mais alto', () => {
      const all = (scene.children as Mesh[]).filter((m) => /^portal\d(-longe)?$/.test(m.name)).map(unpack);
      for (const m of all) for (const x of [-foot, foot]) expect(crossings(m, 2, x, lowest - CFG.world.gapY[1] - 0.2)).not.toEqual([]);
    });

    for (const mesh of arches)
      for (const flip of [false, true]) {
        const m = corridor(flip ? mirror(whole(unpack(mesh))) : unpack(mesh));
        const name = `${mesh.name}${flip ? ' espelhado' : ''}`;

        test.if(bare)(`${name}: a borda visível é a borda que bate`, () => {
          // Folga da pedra além da linha que bate, em cima e embaixo: em cada x conta a parte que mais avança no vão.
          const slack = [1, -1].flatMap((up) =>
            CORRIDOR.map((x) => Math.min(...range(-1.6, 1.6, 0.4).flatMap((z) => crossings(m, 1, x, z).map((y) => y * up).filter((y) => y > 0))) - HALF),
          );
          expect(Math.min(...slack)).toBeGreaterThan(-0.15);
          expect(Math.max(...slack)).toBeLessThan(0.35);
        });

        test.if(bare)(`${name}: a frente visível fica perto da frente que bate`, () => {
          for (const x of CORRIDOR)
            for (const y of [-HALF - 1.1, -HALF - 0.8, HALF + 0.8, HALF + 1.1])
              expect(Math.abs(Math.max(...crossings(m, 2, x, y)) - CFG.gate.depth / 2)).toBeLessThan(0.75);
        });

        test(`${name}: a janela está livre`, () => {
          for (const y of range(-2, 2, 0.5)) for (const x of range(-3, 3, 0.5)) expect(crossings(m, 2, x, y)).toEqual([]);
        });
      }
  });
}
