import { describe, expect, test } from 'bun:test';
import { CFG } from '../src/config';
import { LEVELS } from '../src/data/levels';
import { worldOf, WORLDS, type WorldId } from '../src/data/worlds';
import { wantsThrust } from '../src/sim/bot';
import { INSIDE } from '../src/sim/gates';
import { rng } from '../src/sim/rng';
import { Sim, type FlightSetup } from '../src/sim/sim';

/**
 * Uma pessoa boa de jogo, em segundos e metros: o atraso entre ver e mexer o dedo, o aperto mais curto, o menor tempo com o dedo
 * levantado, e o erro no instante de apertar ou soltar e na altura em que ela vê cada vão (desvios-padrão).
 */
const HAND = { react: 0.2, hold: 0.06, rest: 0.08, timing: 0.03, aim: 0.4 };

/** Um movimento do dedo: quando ela quis, quando o dedo obedece e se é para apertar. */
interface Move {
  meant: number;
  real: number;
  on: boolean;
}

/** Joga como uma pessoa: sabe como a nave se comporta e planeja o dedo com antecedência. O que falha é a mão e o olho. */
class Person {
  readonly sim: Sim;
  private readonly rand: () => number;
  /** Erro de mira em cada vão. */
  private readonly misses = new Map<number, number>();
  private readonly moves: Move[] = [];
  private last: Move = { meant: -1, real: -1, on: false };
  private now = 0;

  constructor(flight: FlightSetup) {
    this.sim = new Sim(flight);
    this.rand = rng(flight.seed * 7919);
    this.plan(HAND.react, 0, true);
  }

  step(): void {
    const { sim, moves } = this;
    while (moves.length && moves[0].real <= this.now) {
      if (moves.shift()!.on) sim.press();
      else sim.release();
    }
    sim.step();
    this.now += CFG.step;
    if (sim.phase !== 'dead') this.decide();
  }

  private decide(): void {
    const { last, sim } = this;
    const taps = sim.control === 'toque';
    const when = this.now + HAND.react;
    const least = taps ? HAND.hold + HAND.rest : last.on ? HAND.hold : HAND.rest;
    if (when - last.meant < least) return;
    const on = wantsThrust(this.foresee(when));
    if (taps ? on : on !== last.on) this.plan(when, least, on);
  }

  private plan(meant: number, least: number, on: boolean): void {
    const real = Math.max(this.last.real + least, meant + this.noise() * HAND.timing);
    this.moves.push((this.last = { meant, real, on }));
  }

  /** Onde a nave vai estar quando o dedo obedecer, com o que já foi decidido. */
  private foresee(when: number): Sim {
    const { control, gates, physics, speed } = this.sim;
    let { holding, phase, v, y } = this.sim;
    let t = this.now;
    const glide = (until: number) => {
      const dt = until - t;
      const push = holding ? physics.push : 0;
      const rise = push - physics.gravity;
      if (phase === 'playing') {
        y = Math.min(CFG.world.ceiling, y + (v - (push + physics.gravity) / (2 * CFG.original.fps)) * dt + (rise * dt * dt) / 2);
        v += rise * dt;
      }
      t = until;
    };
    for (const { meant, on } of this.moves) {
      if (meant > t) glide(meant);
      if (on) {
        v += physics.kick;
        phase = 'playing';
      }
      holding = on && control === 'segurar';
    }
    glide(when);
    const z = this.sim.z + speed * HAND.react;
    // Olha para o meio de um vão até sair dele; só então para o do seguinte.
    const gate = gates.find((g) => !g.passed && z - g.z <= INSIDE)!;
    const seen = { ...gate, y: gate.y + this.miss(gate.index) };
    return { phase, control, holding, physics, speed, v, y, z, auto: false, gates: [seen, seen], items: [] as Sim['items'] } as Sim;
  }

  private miss(gate: number): number {
    if (!this.misses.has(gate)) this.misses.set(gate, this.noise() * HAND.aim);
    return this.misses.get(gate)!;
  }

  /** Sorteio em forma de sino, com desvio-padrão 1. */
  private noise(): number {
    return Math.sqrt(-2 * Math.log(1 - this.rand())) * Math.cos(2 * Math.PI * this.rand());
  }
}

/** Pontos de `runs` partidas, em ordem. Cada uma para na última batida ou na meta do mundo. */
function scores(flight: Omit<FlightSetup, 'seed'>, runs: number): number[] {
  return Array.from({ length: runs }, (_, i) => {
    const person = new Person({ ...flight, seed: i + 1 });
    while (person.sim.phase !== 'dead' && person.sim.score < flight.world.goal) person.step();
    return person.sim.score;
  }).sort((a, b) => a - b);
}

/** Quantas de `runs` partidas chegam à meta. */
const arrive = (flight: Omit<FlightSetup, 'seed'>, runs: number) => scores(flight, runs).filter((score) => score >= flight.world.goal).length;

describe('uma pessoa boa de jogo', () => {
  for (const id of ['mercurio', 'marte', 'lua'] as WorldId[]) {
    const world = worldOf(id);
    const flight = { world, level: LEVELS.facil, control: 'segurar' } as const;
    /** Portais seguidos até a primeira batida, na partida do meio. */
    const streak = (thrust: number) => scores({ ...flight, world: { ...world, thrust }, lives: 1, endless: true }, 40)[20];

    test(`${world.name}, Fácil: chega à meta, na maioria das vezes sem bater; com a força do original, não`, () => {
      expect(arrive(flight, 40)).toBeGreaterThanOrEqual(39);
      expect(streak(world.thrust)).toBe(world.goal);
      expect(streak(1)).toBeLessThan(world.goal);
    });
  }

  test('Júpiter: no Fácil quase todos chegam à meta, e nos outros níveis um bom tanto; com a força do original, quase ninguém', () => {
    const world = worldOf('jupiter');
    const flight = { world, level: LEVELS.facil, control: 'segurar' } as const;
    expect(arrive(flight, 40)).toBeGreaterThanOrEqual(37);
    expect(arrive({ ...flight, level: LEVELS.medio }, 40)).toBeGreaterThanOrEqual(14);
    expect(arrive({ ...flight, level: LEVELS.dificil }, 40)).toBeGreaterThanOrEqual(10);
    expect(arrive({ ...flight, world: { ...world, thrust: world.factor, push: world.factor } }, 40)).toBeLessThanOrEqual(4);
  });

  test('no modo toque, chega à meta em todos os mundos e níveis', () => {
    for (const level of Object.values(LEVELS)) {
      for (const world of WORLDS) {
        expect(arrive({ world, level, control: 'toque' }, 10)).toBeGreaterThanOrEqual(9);
      }
    }
  });
});
