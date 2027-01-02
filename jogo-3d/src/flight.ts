import { MathUtils, Vector3 } from 'three';
import type { Sound } from './audio/sound';
import { CFG } from './config';
import type { Run } from './flow/types';
import type { CameraRig } from './render/camera';
import type { Items } from './render/items';
import type { Ship } from './render/ship';
import type { Shots } from './render/shots';
import type { Stage } from './render/stage';
import type { Frame } from './render/types';
import { fly } from './sim/bot';
import type { Gate } from './sim/gates';
import { Sim } from './sim/sim';
import type { Hit, SimEvent } from './sim/types';
import type { Aim } from './ui/aim';
import type { WorldScene } from './worlds/types';

/** O que continua de uma partida para a outra. */
export interface Crew {
  stage: Stage;
  rig: CameraRig;
  sound: Sound;
  ship: Ship;
  /** A mira no próximo vão. */
  aim: Aim;
  items: Items;
  shots: Shots;
}

/** Uma partida num mundo: liga a simulação ao desenho e ao som. O que vem depois dela é com o fluxo. */
export class Flight {
  readonly sim: Sim;
  /** O que se mexe a cada quadro. A nave vem por último: as outras partes leem onde ela está neste quadro. */
  private readonly parts: readonly { update(f: Frame): void; reset?(): void }[];
  private readonly frame: Frame;
  private acc = 0;
  private prevY: number;
  private prevZ = 0;
  /** Balanço da nave parada, antes da largada. */
  private bob = 0;
  /** Quadros desde que o som do motor ligou; -1 com ele desligado. */
  private roaring = -1;
  /** Tempo real desde a última batida e desde o fim da pausa. */
  private sinceHit = Infinity;
  private sincePause = Infinity;
  private readonly fallen = new WeakSet<Gate>();
  /** Queda da nave depois da última batida: só desenho. */
  private readonly wreck = { v: new Vector3(), spin: new Vector3(), floor: 0, wall: 0, landed: false };

  /** `tell` recebe cada acontecimento, na ordem. `bot`: quem joga é o piloto dos testes. */
  constructor(
    private readonly crew: Crew,
    private readonly world: WorldScene,
    setup: ConstructorParameters<typeof Sim>[0],
    private readonly tell: (event: SimEvent) => void,
    private readonly bot = false,
  ) {
    const { stage, rig, ship, aim, items, shots } = crew;
    const sim = (this.sim = new Sim(setup));
    this.prevY = sim.y;
    this.parts = [...world.parts, aim, items, shots, ship];
    stage.setLook(world.look);
    ship.setLook(world.look);
    items.setLook(world.look);
    ship.root.rotation.set(0, 0, 0);
    for (const p of this.parts) p.reset?.();
    rig.snap(sim.y, 1);
    this.frame = {
      dt: 0,
      time: 0,
      phase: sim.phase,
      ship: ship.root.position,
      vy: 0,
      thrust: false,
      speed: 0,
      range: sim.course.range,
      gates: sim.gates,
      items: sim.items,
      shots: sim.shots,
      shield: 0,
      weapon: 0,
      camera: stage.camera,
    };
  }

  /** O que a interface mostra da partida. */
  get run(): Run {
    const { score, goal, lives, maxLives, shield, weapon, phase } = this.sim;
    return { score, goal, lives, maxLives, shield, weapon, waiting: phase === 'ready' };
  }

  /** Um quadro inteiro, com `real` segundos de relógio. Com zero a cena fica parada, como na pausa. */
  advance(real: number): void {
    const { sim } = this;
    const dead = sim.phase === 'dead';
    this.sinceHit += real;
    this.sincePause = real ? this.sincePause + real : 0;
    // Da pausa o voo volta devagar: dá tempo de pôr o dedo na tela.
    let dt = real * (sim.phase === 'playing' ? MathUtils.lerp(0.1, 1, MathUtils.smoothstep(this.sincePause, 0, CFG.resume)) : 1);
    // Congela um instante no impacto. Na última batida, depois passa devagar e só então volta ao normal.
    if (this.sinceHit < CFG.hitStop) dt = 0;
    else if (dead && this.sinceHit < CFG.hitStop + CFG.death.slowFor) dt *= CFG.death.slow;
    this.acc += dt;
    while (this.acc >= CFG.step) {
      this.acc -= CFG.step;
      this.prevY = sim.y;
      this.prevZ = sim.z;
      if (this.bot) fly(sim);
      sim.step();
      for (const event of sim.events.splice(0)) this.react(event);
      // Com o escudo ligado ou no piloto automático, a rocha em que a nave encosta também se desfaz.
      for (const g of sim.gates) if (g.broken) this.topple(g, this.nose());
    }
    this.draw(dt, real);
  }

  private draw(dt: number, real: number): void {
    const { sim, frame, crew: { stage, rig, ship } } = this;
    frame.dt = dt;
    frame.time += dt;
    frame.phase = sim.phase;
    frame.gates = sim.gates;
    frame.items = sim.items;
    frame.shots = sim.shots;
    frame.shield = sim.shield;
    frame.weapon = sim.weapon;
    frame.vy = sim.v;
    frame.thrust = sim.holding;
    frame.speed = sim.speed;
    if (sim.phase === 'dead') this.fall(dt);
    else {
      // Entre dois passos da física, a posição é interpolada: o movimento fica liso em qualquer tela.
      const a = this.acc / CFG.step;
      this.bob = sim.phase === 'ready' ? Math.sin(frame.time * 1.5) * 0.16 : MathUtils.damp(this.bob, 0, 10, dt);
      ship.root.position.set(0, this.prevY + (sim.y - this.prevY) * a + this.bob, -(this.prevZ + (sim.z - this.prevZ) * a));
    }
    rig.update(frame, real);
    stage.followSun(ship.root.position.z);
    for (const p of this.parts) p.update(frame);
  }

  /** O som do motor e do vento, a cada quadro. Chame também quando o voo está parado ou coberto: é o que o cala. */
  hum(flying: boolean): void {
    const { sim, crew: { sound } } = this;
    // Um toque mais curto que um quadro ainda precisa ser ouvido: o som dura pelo menos até o quadro seguinte.
    if (this.roaring >= 0 && (!flying || (!sim.holding && this.roaring++ > 0))) {
      this.roaring = -1;
      sound.release();
    } else if (this.roaring < 0 && flying && sim.holding) {
      // Voltou da pausa com o dedo ainda apertado: o motor empurra, e tem que soar.
      this.roaring = 0;
      sound.press();
    }
    sound.update(sim.v, flying && sim.phase !== 'dead');
  }

  private react(event: SimEvent): void {
    const { world, crew: { rig, ship, sound, items, shots } } = this;
    switch (event.type) {
      case 'start':
        sound.start();
        break;
      case 'press':
        ship.press();
        this.roaring = 0;
        sound.press();
        break;
      case 'gate':
        sound.gate(event.score);
        break;
      case 'goal':
        items.leave();
        break;
      case 'near':
        world.graze(ship.root.position, event.side);
        rig.shake(0.3);
        sound.near(event.side);
        break;
      case 'hit':
        this.sinceHit = 0;
        sound.hit(!event.lives);
        if (event.lives === 1) sound.warn();
        rig.shake(event.lives ? 0.7 : 1);
        if (!event.lives) this.crash(event.what);
        else if (event.gate === null) world.burst(this.nose());
        else {
          ship.knock();
          this.topple(this.gate(event.gate), this.nose(event.what));
        }
        break;
      case 'shield':
        sound.shield(event.on);
        break;
      case 'item':
        items.take(event.item);
        sound.item(event.item.kind);
        break;
      case 'weapon':
        sound.weapon(event.on);
        break;
      case 'shot':
        shots.fire(event.shot);
        sound.shot();
        break;
      case 'blast': {
        const gate = this.gate(event.gate);
        const at = new Vector3(0, event.shot.y, CFG.gate.depth / 2 - gate.z);
        shots.blast(at);
        this.topple(gate, at);
        rig.shake(0.25);
        sound.blast();
      }
    }
    this.tell(event);
  }

  private gate(index: number): Gate {
    return this.sim.gates.find((g) => g.index === index)!;
  }

  /** A ponta da nave que encostou na rocha. */
  private nose(what: Hit = 'bottom'): Vector3 {
    const { y, z } = this.crew.ship.root.position;
    return new Vector3(0, y + (CFG.ship.hit[1] / 2) * (what === 'top' ? 1 : -1), z - CFG.ship.hit[2] / 2);
  }

  /** A formação se desfaz, uma vez só. */
  private topple(gate: Gate, at: Vector3): void {
    if (this.fallen.has(gate)) return;
    this.fallen.add(gate);
    this.world.shatter(gate, at);
  }

  private crash(what: Hit): void {
    const { sim, wreck, crew: { ship } } = this;
    ship.hit();
    this.world.burst(ship.root.position);
    // Bateu já dentro do portal: cai em cima da rocha de baixo, à vista, e não volta para trás dela.
    const ledge = what !== 'ground' && sim.gates.find((g) => sim.z - g.z > -2.6 && sim.z - g.z < 3.4);
    const back = what === 'ground' ? -sim.speed * 0.35 : ledge ? 0 : sim.speed * 0.16;
    // Fora do portal, a rocha seguinte é uma parede: a nave para nas pedras do pé.
    const wall = sim.gates.find((g) => g.z > sim.z - 2.6);
    wreck.wall = ledge || !wall ? -Infinity : CFG.gate.depth / 2 + 3.4 - wall.z;
    wreck.floor = ledge ? ledge.y - ledge.gap / 2 + 0.6 : 0.7;
    wreck.v.set((Math.random() - 0.5) * 2, what === 'top' ? -1.5 : ledge ? 1.4 : 3.4, back);
    wreck.spin.set(what === 'top' ? -0.8 : 1.3, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 3);
  }

  private fall(dt: number): void {
    const { position: p, rotation: r } = this.crew.ship.root;
    const { v, spin, floor, wall } = this.wreck;
    // Mais depressa do que a nave cai na Lua: ninguém quer esperar para tentar de novo.
    v.y -= Math.max(5.5, this.sim.physics.gravity) * dt;
    p.addScaledVector(v, dt);
    r.x += spin.x * dt;
    r.y += spin.y * dt;
    r.z += spin.z * dt;
    if (p.z < wall) {
      p.z = MathUtils.damp(p.z, wall, 30, dt);
      v.z = Math.abs(v.z) * 0.2;
    }
    if (p.y < floor) {
      p.y = floor;
      this.wreck.landed = true;
      v.set(v.x * 0.6, Math.abs(v.y) * 0.3, v.z * 0.6);
      spin.multiplyScalar(0.45);
    }
    // No chão, a nave assenta sobre a barriga.
    if (this.wreck.landed) {
      r.x = MathUtils.damp(r.x, 0.1, 6, dt);
      r.z = MathUtils.damp(r.z, r.z < 0 ? -0.28 : 0.28, 6, dt);
    }
  }
}
