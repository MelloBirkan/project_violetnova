import { CFG } from '../config';
import type { Sim } from './sim';

/** Piloto automático simples: segura ou solta conforme a velocidade que leva a nave ao meio do vão. */
export function fly(sim: Sim): void {
  const hold = wantsHold(sim);
  if (hold && !sim.holding) sim.press();
  else if (!hold) sim.release();
}

function wantsHold({ phase, y, v, z, speed, holding, physics, gates }: Sim): boolean {
  if (phase !== 'playing') return phase === 'ready';
  const i = gates.findIndex((g) => !g.passed);
  const g = gates[i];
  let aim = g.y;
  // Perto da saída, já se inclina para o próximo vão sem sair deste.
  const exit = (g.z - z + (CFG.gate.depth + CFG.ship.hit[2]) / 2) / Math.max(1, speed);
  if (exit < 0.35) aim += Math.max(-1, Math.min(1, gates[i + 1].y - g.y));
  const miss = aim - y - v * 0.05;
  const brake = physics.push - physics.gravity;
  const want = miss > 0 ? 0.8 * Math.sqrt(2 * physics.gravity * miss) : -0.6 * Math.sqrt(-2 * brake * miss);
  // Ligar o motor custa pelo menos o tranco: só vale a pena com essa folga.
  return v + (holding ? 0 : 0.5 * (physics.kick + physics.push * 0.075)) < want;
}
