import { CFG, type Physics } from '../config';
import type { Level } from '../data/levels';
import { order, type World } from '../data/worlds';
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
  /** Não há mais o que atravessar: ficou para trás ou foi destruído por um tiro. */
  passed: boolean;
  /** A formação se desfez: já não há rocha para bater, só os pedaços. */
  broken: boolean;
}

/** O percurso de um mundo num nível. */
export interface Course {
  /** Velocidade da nave para a frente, sempre a mesma, como no original. */
  speed: number;
  /** Metros entre um portal e o seguinte. */
  spacing: number;
  /** Metros entre um colecionável e o seguinte. */
  items: number;
  /** Velocidade do tiro. Passa a da nave pelo mesmo tanto do original, em tempo de chegada à rocha. */
  shot: number;
  /** Metros à frente do bico em que o tiro se apaga. No original ele saía da tela ali; o que vale é o tempo de voo até esse ponto. */
  range: number;
}

/** O que vale é o tempo entre portais, igual ao do original; a distância só não deixa uma rocha colar na outra. */
export function courseFor(world: World, level: Level): Course {
  const { original, rhythm, cruise, gate } = CFG;
  const i = order(world.id);
  const pace = 1 + rhythm.hurry * i;
  const seconds = (rhythm.gates * level.distance) / pace;
  const speed = Math.max(cruise.earth + cruise.step * i, gate.closest / seconds);
  return {
    speed,
    spacing: speed * seconds,
    items: (speed * rhythm.items) / pace,
    shot: speed * (1 + original.shot / (original.scroll * pace)),
    range: (speed * original.range) / (original.fps * original.scroll * pace),
  };
}

/** Distância entre os centros da nave e do portal em que ela entra no vão, ou sai dele. */
export const INSIDE = (CFG.gate.depth + CFG.ship.hit[2]) / 2;

/** Toques por segundo que qualquer pessoa consegue dar. */
export const TAPS = 6;

/** Quanto a nave sobe ou desce em `t` segundos, saindo e chegando sem velocidade vertical, no modo de controle mais fraco. */
export function swing({ gravity: g, kick, push }: Physics, t: number): number {
  const fall = (g * t * t) / 2;
  const hold = fall * (1 - g / push) + (kick * kick) / (2 * push);
  const taps = fall * (1 - g / (kick * TAPS)) + (g * t) / (2 * TAPS);
  return Math.min(hold, taps);
}

/**
 * Maior mudança de altura entre um portal e o seguinte: o que dá para fazer com folga de meio a meio dos vãos,
 * e mais 1 m, porque o vão perdoa quem passa fora do meio.
 */
export function reach(p: Physics, { speed, spacing }: Course): number {
  const free = (spacing - 2 * INSIDE) / speed;
  return 0.85 * swing(p, free - 0.15) + 1;
}

/** Sequência infinita e sempre possível de portais. */
export function* gateStream(seed: number, p: Physics, course: Course): Generator<Gate, never> {
  const rand = rng(seed);
  const [lo, hi] = CFG.world.gapY;
  const most = reach(p, course);
  let y: number = CFG.ship.startY;
  for (let index = 0; ; index++) {
    // Como no original, qualquer altura ao alcance é sorteada com a mesma chance.
    const a = Math.max(lo, y - most);
    const b = Math.min(hi, y + most);
    y = a + rand() * (b - a);
    yield { index, z: CFG.gate.first + index * course.spacing, y, gap: CFG.gate.gap, look: rand(), passed: false, broken: false };
  }
}
