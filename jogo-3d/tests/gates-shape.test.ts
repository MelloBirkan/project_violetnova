import { describe, expect, test } from 'bun:test';
import { CFG } from '../src/config';
import { CELL } from '../src/render/gates';
import { rockMesh, VARIANTS, type RockMesh } from '../src/render/rockShape';

type Axis = 0 | 1 | 2;

/** Todos os cruzamentos de uma reta paralela a `axis` com a malha. */
function crossings(m: RockMesh, axis: Axis, u: number, v: number): number[] {
  const [a, b] = ([0, 1, 2] as const).filter((k) => k !== axis);
  const at = (t: number, k: number) => m.position[m.index[t] * 3 + k];
  const out: number[] = [];
  for (let t = 0; t < m.index.length; t += 3) {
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

const range = (from: number, to: number, step: number) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const CORRIDOR = range(-2.5, 2.5, 0.31);

/** A malha que aparece de perto em cada nível de qualidade. */
for (const cell of Object.values(CELL).map(([near]) => near)) {
  describe(`rocha com células de ${cell} m`, () => {
    for (let v = 0; v < VARIANTS; v++) {
      // `up` transforma a peça de cima na de baixo: daqui em diante, a pedra fica no lado positivo.
      for (const [kind, up] of [['upper', 1], ['lower', -1]] as const) {
        const m = rockMesh(kind, v, cell);

        test(`${kind} ${v}: a borda visível é a borda que bate`, () => {
          for (const x of CORRIDOR)
            for (const z of range(-1.2, 1.2, 0.4)) {
              const edge = Math.min(...crossings(m, 1, x, z).map((y) => y * up));
              expect(edge).toBeGreaterThan(-0.15);
              expect(edge).toBeLessThan(0.4);
            }
        });

        test(`${kind} ${v}: a frente visível fica perto da frente que bate`, () => {
          for (const x of CORRIDOR)
            for (const y of range(0.7, 1.5, 0.2)) {
              const front = Math.max(...crossings(m, 2, x, y * up));
              expect(Math.abs(front - CFG.gate.depth / 2)).toBeLessThan(0.65);
            }
        });
      }

      test(`upper ${v}: passa do teto e deixa a janela livre`, () => {
        const m = rockMesh('upper', v, cell);
        const lowest = CFG.world.gapY[0] + CFG.gate.gap / 2;
        for (const x of CORRIDOR) expect(crossings(m, 2, x, CFG.world.ceiling + 0.4 - lowest).length).toBeGreaterThan(0);
        for (const y of range(-9, -3.5, 0.55)) for (const x of range(-5.4, 5.4, 0.6)) expect(crossings(m, 2, x, y)).toEqual([]);
      });
    }
  });
}
