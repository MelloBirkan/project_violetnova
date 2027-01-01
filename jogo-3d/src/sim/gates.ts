import { CFG, type Physics } from '../config';
import { rng } from './rng';

export interface Gate {
  index: number;
  /** Distância percorrida até o centro do portal. */
  z: number;
  /** Centro e altura do vão. */
  y: number;
  gap: number;
  /** 0..1, para o desenho escolher a variação da rocha. */
  look: number;
  passed: boolean;
}

/** Velocidade da nave para a frente, sempre a mesma, como no original. */
export const CRUISE = CFG.gate.spacing / CFG.gate.seconds;

/** Maior mudança de altura que dá para fazer, com folga, entre um portal e o seguinte. */
export function reach(p: Physics): { up: number; down: number } {
  const t = (CFG.gate.spacing - CFG.gate.depth - CFG.ship.hit[2]) / CRUISE - 0.25;
  // Subir: segura, solta e chega ao alto sem velocidade.
  // Descer: cai logo depois de um tranco. Um motor forte demais (?forca) não pode fechar os vãos de baixo.
  const up = (t * t) / 2 / (1 / (p.push - p.gravity) + 1 / p.gravity);
  const fall = (p.gravity * t * t) / 2;
  const down = Math.max(fall / 2, fall - p.kick * t);
  return { up: 0.85 * up, down: 0.85 * down };
}

/** Sequência infinita e sempre possível de portais. */
export function* gateStream(seed: number, p: Physics): Generator<Gate, never> {
  const rand = rng(seed);
  const [lo, hi] = CFG.world.gapY;
  const { up, down } = reach(p);
  let y: number = CFG.ship.startY;
  for (let index = 0; ; index++) {
    // Como no original, qualquer altura ao alcance é sorteada com a mesma chance.
    const a = Math.max(lo, y - down);
    const b = Math.min(hi, y + up);
    y = a + rand() * (b - a);
    yield { index, z: CFG.gate.first + index * CFG.gate.spacing, y, gap: CFG.gate.gap, look: rand(), passed: false };
  }
}
