import { CFG, physicsFor, type Physics } from '../config';
import type { Control, Level } from '../data/levels';
import type { World } from '../data/worlds';
import { wantsThrust } from './bot';
import { courseFor, gateStream, INSIDE, type Course, type Gate } from './gates';
import { itemStream, type Spot } from './items';
import type { Hit, Item, Shot, SimEvent } from './types';

export type Phase = 'ready' | 'playing' | 'dead';

/** Tudo que define uma partida. */
export interface FlightSetup {
  world: World;
  level: Level;
  control: Control;
  seed: number;
  /** Vidas com que a nave chega a este mundo; sem isto, as do começo do nível. */
  lives?: number;
  /** O voo sem fim (`?livre`): sem meta e sem colecionáveis. */
  endless?: boolean;
}

/** Até onde os portais existem à frente; eles nascem atrás do horizonte. */
const GATE_HORIZON = 500;
/** Onde nascem os colecionáveis: de longe, são só um ponto. */
const SIGHT = 200;
/** O que fica para trás some depois destes metros. */
const BEHIND = 60;

/** Do meio da nave à ponta do bico. */
const NOSE = CFG.ship.visual[2] / 2;
/** Metade da altura da nave que colide. */
const HALF = CFG.ship.hit[1] / 2;
/** Mais baixo que isto, a nave está no chão. */
const FLOOR = CFG.world.ground + 0.25 + HALF;
/** Distância entre os centros em que a nave encosta num colecionável. Vale o tamanho que se vê, e mais um pouco. */
const TOUCH = { y: (CFG.ship.visual[1] + CFG.item.size) / 2 + CFG.item.slack, z: (CFG.ship.visual[2] + CFG.item.size) / 2 };

/**
 * A partida inteira, sem nada de desenho: só números e passo fixo.
 * Com a mesma semente e os mesmos comandos, o resultado é sempre igual.
 */
export class Sim {
  readonly physics: Physics;
  readonly course: Course;
  /** Pontos que completam o mundo. */
  readonly goal: number;
  readonly maxLives: number;
  control: Control;
  phase: Phase = 'ready';
  /** O mundo está completo: o piloto automático leva a nave, e nada mais conta nem machuca. */
  auto = false;
  y: number = CFG.ship.startY;
  v = 0;
  z = 0;
  speed = 0;
  /** Segundos desde a largada. */
  time = 0;
  score = 0;
  lives = 0;
  /** Segundos que restam do escudo e da arma; zero quando desligados. */
  shield = 0;
  weapon = 0;
  gates: Gate[] = [];
  items: Item[] = [];
  shots: Shot[] = [];
  /** O motor está empurrando. No modo toque só existe o tranco, e isto fica sempre falso. */
  holding = false;
  events: SimEvent[] = [];
  private kickQueued = false;
  private fireQueued = false;
  /** Segundos até a arma poder atirar de novo. */
  private cooldown = 0;
  private fired = 0;
  /** Menor folga vertical dentro do portal atual. */
  private clearance = Infinity;
  private nearSide: 'up' | 'down' = 'up';
  private gateStream!: ReturnType<typeof gateStream>;
  private itemStream!: ReturnType<typeof itemStream>;
  /** O próximo colecionável a nascer. */
  private spot!: Spot;

  constructor(private readonly flight: FlightSetup) {
    const { world, level, control, seed, endless } = flight;
    this.physics = physicsFor(world);
    this.course = courseFor(world, level);
    this.goal = endless ? Infinity : world.goal;
    this.maxLives = level.maxLives;
    this.control = control;
    this.reset(seed);
  }

  reset(seed: number): void {
    const { level, lives = level.lives } = this.flight;
    this.phase = 'ready';
    this.y = CFG.ship.startY;
    this.v = this.z = this.speed = this.time = this.score = this.shield = this.weapon = this.cooldown = this.fired = 0;
    this.lives = lives;
    this.gates = [];
    this.items = [];
    this.shots = [];
    this.events = [];
    this.clearance = Infinity;
    this.auto = this.holding = this.kickQueued = this.fireQueued = false;
    this.gateStream = gateStream(seed, this.physics, this.course);
    this.itemStream = itemStream(seed, this.physics, this.course);
    this.spot = this.itemStream.next().value;
    this.fill();
  }

  /** Apertou: vale no próximo passo da física (no máximo 8 ms depois), mesmo que solte antes dele. */
  press(): void {
    if (this.phase !== 'dead' && !this.auto) this.thrust(true);
  }

  release(): void {
    if (!this.auto) this.holding = false;
  }

  /** Atira assim que a arma puder. Sem arma, não faz nada. */
  fire(): void {
    if (this.weapon > 0) this.fireQueued = true;
  }

  setControl(control: Control): void {
    this.control = control;
    this.release();
  }

  step(): void {
    if (this.auto) this.thrust(wantsThrust(this));
    if (this.kickQueued) this.kick();
    if (this.phase !== 'playing') return;
    this.time += CFG.step;
    this.move();
    // A batida vem por último, como no original: no mesmo instante, o tiro já abriu caminho e a vida extra já conta.
    this.shoot();
    this.collect();
    this.cross();
    this.wear();
    this.fill();
  }

  /** O piloto automático tem o motor inteiro, qualquer que seja o modo de controle da pessoa. */
  private thrust(on: boolean): void {
    if (on && !this.holding) this.kickQueued = true;
    this.holding = on && (this.auto || this.control === 'segurar');
  }

  private kick(): void {
    this.kickQueued = false;
    if (this.phase === 'ready') {
      this.phase = 'playing';
      this.events.push({ type: 'start' });
    }
    // Como no original, o tranco soma à velocidade que a nave já tem.
    this.v += this.physics.kick;
    this.events.push({ type: 'press' });
  }

  private move(): void {
    const dt = CFG.step;
    const launch = Math.min(1, this.time / CFG.launch);
    this.speed = this.course.speed * launch * (2 - launch);
    this.z += this.speed * dt;

    const { gravity } = this.physics;
    const push = this.holding ? this.physics.push : 0;
    const before = this.v;
    this.v += (push - gravity) * dt;
    // No pygame, em cada quadro, a gravidade entra antes de a nave andar e o empuxo entra depois: a altura fica
    // meio quadro atrás da parábola.
    const late = (push + gravity) / (2 * CFG.original.fps);
    this.y += ((before + this.v) / 2 - late) * dt;
    if (this.y > CFG.world.ceiling) {
      this.y = CFG.world.ceiling;
      this.v = Math.min(0, this.v);
    }
  }

  /** Protegida, a nave não se machuca: a rocha em que ela encosta se desfaz, e o chão só segura. */
  private get safe(): boolean {
    return this.shield > 0 || this.auto;
  }

  /** Portais e chão. */
  private cross(): void {
    for (const g of this.gates) {
      if (g.passed) continue;
      const dz = this.z - g.z;
      if (dz < -INSIDE) break;
      if (dz > INSIDE) {
        this.pass(g);
        continue;
      }
      if (g.broken) continue;
      const top = g.y + g.gap / 2 - (this.y + HALF);
      const bottom = this.y - HALF - (g.y - g.gap / 2);
      const least = Math.min(top, bottom);
      if (least < -CFG.gate.forgive) {
        if (!this.safe) return this.hit(top < bottom ? 'top' : 'bottom', g);
        g.broken = true;
      } else if (least < this.clearance) {
        this.clearance = least;
        this.nearSide = top < bottom ? 'up' : 'down';
      }
    }
    if (this.y > FLOOR) return;
    if (!this.safe) return this.hit('ground');
    this.y = FLOOR;
    this.v = Math.max(0, this.v);
  }

  /** Ficou para trás: vale 1 ponto, mesmo depois de bater nele. */
  private pass(g: Gate): void {
    g.passed = true;
    const near = this.clearance < CFG.nearMiss && !g.broken && !this.shield;
    this.clearance = Infinity;
    if (this.auto) return;
    this.events.push({ type: 'gate', score: ++this.score });
    if (near) this.events.push({ type: 'near', side: this.nearSide });
    this.checkGoal();
  }

  private hit(what: Hit, gate?: Gate): void {
    this.lives--;
    this.events.push({ type: 'hit', what, gate: gate?.index ?? null, lives: this.lives });
    if (!this.lives) {
      this.phase = 'dead';
      this.holding = false;
      return;
    }
    if (gate) gate.broken = true;
    const { fps, knock } = CFG.original;
    this.v = (what === 'top' ? -knock : knock) * fps * CFG.pixel;
    this.shield = CFG.shield;
    this.events.push({ type: 'shield', on: true });
  }

  /** Com os pontos do mundo, o piloto automático assume na hora e a arma se recolhe. */
  private checkGoal(): void {
    if (this.auto || this.score < this.goal) return;
    this.auto = true;
    this.weapon = 0;
    this.fireQueued = false;
    this.events.push({ type: 'goal' });
  }

  private collect(): void {
    if (this.auto) return;
    for (const item of this.items) {
      if (item.taken || Math.abs(item.z - this.z) > TOUCH.z || Math.abs(item.y - this.y) > TOUCH.y) continue;
      item.taken = true;
      const full = item.kind === 'vida' && this.lives === this.maxLives;
      if (item.kind === 'vida' && !full) this.lives++;
      this.events.push({ type: 'item', item, lives: this.lives, full });
      if (item.kind !== 'arma') continue;
      this.weapon = CFG.weapon.seconds;
      this.events.push({ type: 'weapon', on: true });
    }
  }

  private shoot(): void {
    this.cooldown -= CFG.step;
    if (this.fireQueued && this.cooldown <= 0) {
      this.fireQueued = false;
      this.cooldown = CFG.weapon.every;
      const shot = { id: this.fired++, z: this.z + NOSE, y: this.y };
      this.shots.push(shot);
      this.events.push({ type: 'shot', shot });
    }
    this.shots = this.shots.filter((shot) => {
      shot.z += this.course.shot * CFG.step;
      // Dentro do vão, passa direto e segue para o portal seguinte.
      const g = this.gates.find((x) => !x.passed && !x.broken && Math.abs(shot.z - x.z) < CFG.gate.depth / 2 && Math.abs(shot.y - x.y) > x.gap / 2);
      if (g) this.blast(g, shot);
      return !g && shot.z < this.z + NOSE + this.course.range;
    });
  }

  /** O tiro acertou: a formação inteira se desfaz e vale 2 pontos, sem o de passar por ela. */
  private blast(g: Gate, shot: Shot): void {
    g.broken = g.passed = true;
    if (!this.auto) this.score += 2;
    this.events.push({ type: 'blast', gate: g.index, shot, score: this.score });
    this.checkGoal();
  }

  /** O escudo e a arma acabam com o tempo. */
  private wear(): void {
    if (this.shield > 0) {
      this.shield = Math.max(0, this.shield - CFG.step);
      if (!this.shield) this.events.push({ type: 'shield', on: false });
    }
    if (this.weapon > 0) {
      this.weapon = Math.max(0, this.weapon - CFG.step);
      if (!this.weapon) this.events.push({ type: 'weapon', on: false });
    }
  }

  private fill(): void {
    const { gates, items, z } = this;
    while (gates.length && gates[0].z < z - BEHIND) gates.shift();
    while (!gates.length || gates[gates.length - 1].z < z + GATE_HORIZON) gates.push(this.gateStream.next().value);
    if (this.flight.endless) return;
    while (items.length && items[0].z < z - BEHIND) items.shift();
    while (this.spot.z < z + SIGHT) {
      const { id, y, z: at, luck } = this.spot;
      items.push({ id, kind: this.kindOf(luck), z: at, y, taken: false });
      this.spot = this.itemStream.next().value;
    }
  }

  /** A espécie sai quando o colecionável nasce. Como no original, a arma só vem com a arma desligada. */
  private kindOf(luck: number): Item['kind'] {
    const { lifeChance, weaponChance } = this.flight.level;
    if (luck < lifeChance) return 'vida';
    return luck < lifeChance + weaponChance && !this.weapon ? 'arma' : 'dados';
  }
}
