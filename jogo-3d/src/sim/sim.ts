import { CFG, physicsFor, type Physics, type World } from '../config';
import { CRUISE, gateStream, type Gate } from './gates';

export type Phase = 'ready' | 'playing' | 'dead';
export type SimEvent =
  | { type: 'start' }
  | { type: 'press' }
  | { type: 'gate'; score: number }
  | { type: 'near'; side: 'up' | 'down' }
  | { type: 'hit'; what: 'top' | 'bottom' | 'ground' };

/** Até onde os portais existem à frente; eles nascem atrás do horizonte. */
export const GATE_HORIZON = 500;

/**
 * A partida inteira, sem nada de desenho: só números e passo fixo.
 * Com a mesma semente e os mesmos comandos, o resultado é sempre igual.
 */
export class Sim {
  readonly physics: Physics;
  phase: Phase = 'ready';
  y: number = CFG.ship.startY;
  v = 0;
  z = 0;
  speed = 0;
  /** Segundos desde a largada. */
  time = 0;
  score = 0;
  gates: Gate[] = [];
  events: SimEvent[] = [];
  /** Menor folga vertical dentro do portal atual. */
  private clearance = Infinity;
  private nearSide: 'up' | 'down' = 'up';
  /** O motor está ligado: a pessoa está segurando. */
  holding = false;
  private kickQueued = false;
  private stream!: Generator<Gate, never>;

  constructor(readonly world: World, seed = 1) {
    this.physics = physicsFor(world);
    this.reset(seed);
  }

  reset(seed: number): void {
    this.phase = 'ready';
    this.y = CFG.ship.startY;
    this.v = this.z = this.speed = this.time = this.score = 0;
    this.gates = [];
    this.events = [];
    this.clearance = Infinity;
    this.holding = this.kickQueued = false;
    this.stream = gateStream(seed, this.physics);
    this.fill();
  }

  /** Apertou: vale no próximo passo da física (no máximo 8 ms depois), mesmo que solte antes dele. */
  press(): void {
    if (this.phase !== 'dead') this.holding = this.kickQueued = true;
  }

  release(): void {
    this.holding = false;
  }

  /** O próximo vão que a nave ainda precisa atravessar. */
  nextGate(): Gate {
    return this.gates.find((g) => !g.passed)!;
  }

  step(): void {
    const dt = CFG.step;
    if (this.phase === 'dead') return;
    if (this.kickQueued) {
      this.kickQueued = false;
      if (this.phase === 'ready') {
        this.phase = 'playing';
        this.events.push({ type: 'start' });
      }
      // Como no original, o tranco soma à velocidade que a nave já tem.
      this.v += this.physics.kick;
      this.events.push({ type: 'press' });
    }
    if (this.phase !== 'playing') return;

    this.time += dt;
    const launch = Math.min(1, this.time / CFG.launch);
    this.speed = CRUISE * launch * (2 - launch);

    // Integração exata da parábola: o passo não altera a altura da subida.
    const v0 = this.v;
    this.v += ((this.holding ? this.physics.push : 0) - this.physics.gravity) * dt;
    this.y += ((v0 + this.v) / 2) * dt;
    this.z += this.speed * dt;

    if (this.y > CFG.world.ceiling) {
      this.y = CFG.world.ceiling;
      this.v = Math.min(0, this.v);
    }
    this.collide();
    this.fill();
  }

  private collide(): void {
    const half = CFG.ship.hit[1] / 2;
    if (this.y - half <= CFG.world.ground + 0.25) return this.die('ground');
    const reachZ = (CFG.gate.depth + CFG.ship.hit[2]) / 2;
    for (const g of this.gates) {
      if (g.passed) continue;
      const dz = this.z - g.z;
      if (dz < -reachZ) break;
      if (dz > reachZ) {
        g.passed = true;
        this.score++;
        this.events.push({ type: 'gate', score: this.score });
        if (this.clearance < CFG.nearMiss) this.events.push({ type: 'near', side: this.nearSide });
        this.clearance = Infinity;
        continue;
      }
      const top = g.y + g.gap / 2 - (this.y + half);
      const bottom = this.y - half - (g.y - g.gap / 2);
      if (top < -CFG.gate.forgive) return this.die('top');
      if (bottom < -CFG.gate.forgive) return this.die('bottom');
      const c = Math.min(top, bottom);
      if (c < this.clearance) {
        this.clearance = c;
        this.nearSide = top < bottom ? 'up' : 'down';
      }
    }
  }

  private die(what: 'top' | 'bottom' | 'ground'): void {
    this.phase = 'dead';
    this.holding = false;
    this.events.push({ type: 'hit', what });
  }

  private fill(): void {
    while (this.gates.length && this.gates[0].z < this.z - 60) this.gates.shift();
    while (!this.gates.length || this.gates[this.gates.length - 1].z < this.z + GATE_HORIZON)
      this.gates.push(this.stream.next().value);
  }
}
