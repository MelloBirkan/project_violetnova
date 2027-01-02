import { describe, expect, test } from 'bun:test';
import { CFG } from '../src/config';
import { fold } from '../src/ui/aim';

const gate = { y: 7, gap: CFG.gate.gap };
/** Até onde a nave pode estar do meio do vão sem bater: a mesma conta da simulação. */
const limit = (gate.gap - CFG.ship.hit[1]) / 2 + CFG.gate.forgive;

describe('mira', () => {
  test('no meio do vão a linha fica reta', () => {
    for (const k of [-0.6, 0, 0.6]) expect(fold(gate.y + k * limit, gate)).toBe(0);
  });
  test('avisa antes do limite, apontando para dentro do vão', () => {
    expect(fold(gate.y + 0.93 * limit, gate)).toBeLessThan(0);
    expect(fold(gate.y - 0.93 * limit, gate)).toBeGreaterThan(0);
    expect(Math.abs(fold(gate.y + 0.99 * limit, gate))).toBeLessThan(0.51);
  });
  test('onde a nave bateria, vira seta inteira', () => {
    expect(fold(gate.y + 1.001 * limit, gate)).toBe(-1);
    expect(fold(gate.y - 1.001 * limit, gate)).toBe(1);
  });
});
