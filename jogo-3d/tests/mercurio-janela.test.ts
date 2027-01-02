import { describe, expect, test } from 'bun:test';
import type { Gate } from '../src/sim/gates';
import { windowOf } from '../src/worlds/mercurio/window';

const row = (spacing: number): Gate[] =>
  Array.from({ length: 8 }, (_, index) => ({ index, z: 50 + index * spacing, y: 6, gap: 5, look: 0.5, passed: false, broken: false }));

/** Quanto a rocha a `z` metros de percurso está desbotada quando a nave está em `ship`. */
const paleAt = (gates: Gate[], ship: number, z: number) => {
  const { near, far, pale } = windowOf(gates, ship);
  return z < near ? 0 : z < far ? pale : 1;
};

describe('janela clara dos portais de Mercúrio', () => {
  // Do Difícil ao Fácil: metros entre os portais, e metros depois de um em que o seguinte já tem de estar escuro.
  for (const [spacing, after] of [[36, 7], [50, 15], [85, 34]]) {
    const gates = row(spacing);

    test(`com ${spacing} m entre eles, o próximo é escuro e os de trás dele, claros`, () => {
      for (const next of [1, 2, 3, 4]) {
        // De depois do anterior, antes do meio do caminho, até perto de cruzar este.
        for (let ship = gates[next - 1].z + after; ship < gates[next].z - 8; ship += 0.5) {
          expect(paleAt(gates, ship, gates[next].z)).toBe(0);
          expect(paleAt(gates, ship, gates[next + 1].z)).toBe(1);
          expect(paleAt(gates, ship, gates[next + 2].z)).toBe(1);
        }
      }
    });

    test(`com ${spacing} m entre eles, nenhum portal muda de tom de repente`, () => {
      // Um quadro a 30 por segundo, na nave mais rápida.
      const step = 1;
      for (const g of gates.slice(0, 6)) {
        for (let ship = 0; ship < gates[5].z; ship += step) {
          // A rocha de um portal ocupa uns metros para a frente e para trás do meio dele.
          for (const d of [-6, 0, 6]) expect(Math.abs(paleAt(gates, ship + step, g.z + d) - paleAt(gates, ship, g.z + d))).toBeLessThan(0.15);
        }
      }
    });
  }

  test('no Fácil, escurecer leva mais de um segundo e um quarto', () => {
    const gates = row(85);
    const mid = (limit: number) => Array.from({ length: 800 }, (_, i) => gates[1].z - 20 + i * 0.1).find((ship) => paleAt(gates, ship, gates[2].z) <= limit)!;
    // A 24 metros por segundo, e sem contar as pontas, que mal se notam.
    expect((mid(0.02) - mid(0.98)) / 24).toBeGreaterThan(1.25);
  });

  test('sem portal à frente, nada desbota', () => {
    expect(windowOf([], 10).pale).toBe(0);
    expect(windowOf(row(40).slice(0, 1), 10).pale).toBe(0);
  });
});
