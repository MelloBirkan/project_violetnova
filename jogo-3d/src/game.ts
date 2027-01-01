import { MathUtils, Vector3 } from 'three';
import { Sound } from './audio';
import { CFG, type World } from './config';
import { AutoQuality } from './quality';
import { loadRecord, saveRecord } from './record';
import { CameraRig } from './render/camera';
import { Dust } from './render/dust';
import { GateRocks } from './render/gates';
import { Guide } from './render/guide';
import { Ship } from './render/ship';
import { Sky } from './render/sky';
import { Stage } from './render/stage';
import { Terrain } from './render/terrain';
import type { Frame, Part, Tier } from './render/types';
import { fly } from './sim/bot';
import { Sim } from './sim/sim';
import { Hud } from './ui/hud';

export interface GameOptions {
  world: World;
  tier: Tier;
  autoQuality: boolean;
  /** Piloto automático, para testes e fotos. */
  bot: boolean;
  seed?: number;
}

export class Game {
  readonly sim: Sim;
  readonly stage: Stage;
  readonly quality: AutoQuality;
  readonly rig: CameraRig;
  private readonly ship: Ship;
  private readonly dust: Dust;
  private readonly parts: Part[];
  private readonly hud = new Hud();
  private readonly sound = new Sound();
  private readonly frame: Frame;
  private record: number;
  private seed: number;
  /** A pessoa saiu no meio do voo: o jogo espera ela voltar a apertar. */
  private paused = false;
  /** O dedo, o botão do mouse ou a tecla está apertado agora. */
  private pressed = false;
  /** Quadros desde que o som do motor ligou; -1 com ele desligado. */
  private roaring = -1;
  /** Balanço da nave parada, antes da largada. */
  private bob = 0;
  private last = 0;
  private acc = 0;
  private prevY = 0;
  private prevZ = 0;
  /** Tempo real desde a batida. */
  private deadFor = 0;
  private pressWhileLocked = -1;
  /** Queda da nave depois da batida: só desenho. */
  private readonly wreck = { v: new Vector3(), spin: new Vector3(), floor: 0, wall: 0, landed: false };

  constructor(canvas: HTMLCanvasElement, private readonly options: GameOptions) {
    this.seed = options.seed ?? (Math.random() * 2 ** 31) | 0;
    this.record = loadRecord(options.world);
    this.sim = new Sim(options.world, this.seed);
    this.stage = new Stage(canvas, options.tier);
    this.rig = new CameraRig(this.stage.camera);
    this.quality = new AutoQuality(this.stage, options.autoQuality);
    this.ship = new Ship(options.tier);
    this.dust = new Dust(options.tier);
    this.parts = [new Terrain(options.tier), new GateRocks(options.tier), new Sky(options.tier), new Guide(), this.dust, this.ship];
    this.stage.scene.add(...this.parts.map((p) => p.root));

    this.hud.onSound = () => this.toggleSound();
    this.hud.muted(this.sound.muted);

    const pause = () => {
      this.release();
      if (this.sim.phase !== 'playing') return;
      this.paused = true;
      this.hud.pause();
    };
    document.addEventListener('visibilitychange', () => document.hidden && pause());
    canvas.addEventListener('webglcontextlost', pause);
    window.addEventListener('blur', pause);
    // Virar o celular no meio do voo também pausa.
    matchMedia('(orientation: portrait)').addEventListener('change', pause);

    this.stage.onResize = (aspect) => this.rig.frame(aspect);
    this.stage.resize();

    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const calm = () => (this.rig.calm = motion.matches);
    motion.addEventListener('change', calm);
    calm();

    this.frame = {
      dt: 0,
      time: 0,
      phase: 'ready',
      ship: this.ship.root.position,
      vy: 0,
      thrust: false,
      speed: 0,
      gates: this.sim.gates,
      camera: this.stage.camera,
    };
  }

  /** Carrega os modelos e compila os materiais antes do primeiro quadro, para não travar depois. */
  async load(): Promise<void> {
    await this.ship.load();
    void this.sound.load();
    this.restart(false);
    this.draw(0, 0);
    await this.stage.renderer.compileAsync(this.stage.scene, this.stage.camera);
    this.stage.render();
    this.stage.ready = true;
    await this.quality.calibrate();
  }

  run(): void {
    this.hud.ready(this.record);
    this.stage.renderer.setAnimationLoop((now) => this.tick(now / 1000));
  }

  /** Destrava o som; o iPhone só aceita isso no fim do toque ou em tecla. */
  unlockSound(): void {
    this.sound.unlock();
  }

  toggleSound(): void {
    this.hud.muted(this.sound.toggle());
  }

  /** Apertou: larga, recomeça ou liga o motor. */
  press(): void {
    // O sistema tirou a tela do jogo e ainda não devolveu: voar agora seria às cegas.
    if (this.stage.renderer.getContext().isContextLost()) return;
    this.pressed = true;
    if (this.paused) {
      this.paused = false;
      this.hud.resume();
    }
    if (this.sim.phase !== 'dead') return this.sim.press();
    if (this.deadFor >= CFG.death.lockout) this.restart(true);
    else this.pressWhileLocked = this.deadFor;
  }

  release(): void {
    this.pressed = false;
    this.sim.release();
  }

  private restart(play: boolean): void {
    this.seed = this.options.seed ?? (Math.random() * 2 ** 31) | 0;
    this.sim.reset(this.seed);
    this.prevY = this.sim.y;
    this.prevZ = this.sim.z;
    this.acc = this.deadFor = this.bob = 0;
    this.wreck.landed = false;
    this.pressWhileLocked = -1;
    this.ship.root.rotation.set(0, 0, 0);
    for (const p of this.parts) p.reset?.();
    this.rig.snap(this.sim.y, play ? 0 : 1);
    if (!play) return;
    this.sim.press();
    // Apertou e já soltou enquanto a batida passava: vale só o tranco.
    if (!this.pressed) this.sim.release();
  }

  private tick(now: number): void {
    const real = Math.min(now - this.last, 1);
    this.last = now;
    this.quality.sample(real);
    this.advance(this.paused ? 0 : Math.min(real, CFG.maxFrame));
    this.stage.render();
  }

  /** Um quadro inteiro. Os testes chamam direto, com tempo controlado. */
  advance(real: number): void {
    let dt = real;
    if (this.sim.phase === 'dead') {
      this.deadFor += real;
      // Congela um instante no impacto, depois passa devagar, depois volta ao normal.
      if (this.deadFor < CFG.hitStop) dt = 0;
      else if (this.deadFor < CFG.hitStop + CFG.death.slowFor) dt = real * CFG.death.slow;
      const waited = CFG.death.lockout - this.pressWhileLocked;
      if (this.deadFor >= CFG.death.lockout && this.pressWhileLocked >= 0 && waited <= CFG.death.buffer) this.restart(true);
      else if (this.options.bot && this.deadFor > 1.2) this.restart(true);
    }
    this.acc += dt;
    while (this.acc >= CFG.step) {
      this.acc -= CFG.step;
      this.prevY = this.sim.y;
      this.prevZ = this.sim.z;
      if (this.options.bot) fly(this.sim);
      this.sim.step();
      this.react();
    }
    this.draw(dt, real);
  }

  private draw(dt: number, real: number): void {
    const { sim, frame, ship } = this;
    frame.dt = dt;
    frame.time += dt;
    frame.phase = sim.phase;
    frame.gates = sim.gates;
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
    this.rig.update(frame, real);
    this.stage.followSun(ship.root.position.z);
    for (const p of this.parts) p.update(frame);
    // Um toque mais curto que um quadro ainda precisa ser ouvido: o som dura pelo menos até o quadro seguinte.
    if (this.roaring >= 0 && !sim.holding && this.roaring++ > 0) {
      this.roaring = -1;
      this.sound.release();
    }
    this.sound.update(sim.v, sim.phase === 'playing' && !this.paused);
  }

  private react(): void {
    const { sim } = this;
    for (const e of sim.events) {
      switch (e.type) {
        case 'start':
          this.hud.playing(this.record === 0);
          this.sound.start();
          break;
        case 'press':
          this.ship.press();
          this.roaring = 0;
          this.sound.press();
          break;
        case 'gate':
          this.hud.score(e.score);
          // Guarda já: a pessoa pode fechar a página no meio do voo.
          if (e.score > this.record && !this.options.bot) saveRecord(this.options.world, e.score);
          this.ship.cheer();
          this.sound.gate(e.score);
          break;
        case 'near':
          this.ship.scare(e.side);
          this.dust.graze(this.ship.root.position, e.side);
          this.rig.shake(0.3);
          this.sound.near(e.side);
          break;
        case 'hit':
          this.crash(e.what);
          break;
      }
    }
    sim.events.length = 0;
  }

  private crash(what: 'top' | 'bottom' | 'ground'): void {
    const { sim } = this;
    this.deadFor = 0;
    const isNew = sim.score > this.record;
    if (isNew) {
      this.record = sim.score;
      this.sound.record();
    }
    this.hud.over(sim.score, this.record, isNew);
    this.sound.hit();
    this.ship.hit();
    this.rig.shake(1);
    this.dust.burst(this.ship.root.position);
    // Bateu já dentro do portal: cai em cima da rocha de baixo, à vista, e não volta para trás dela.
    const ledge = what !== 'ground' && sim.gates.find((g) => sim.z - g.z > -2.6 && sim.z - g.z < 3.4);
    const back = what === 'ground' ? -sim.speed * 0.35 : ledge ? 0 : sim.speed * 0.16;
    // Fora do portal, a rocha seguinte é uma parede: a nave para nas pedras do pé.
    const wall = sim.gates.find((g) => g.z > sim.z - 2.6);
    this.wreck.wall = ledge || !wall ? -Infinity : CFG.gate.depth / 2 + 3.4 - wall.z;
    this.wreck.floor = ledge ? ledge.y - ledge.gap / 2 + 0.6 : 0.7;
    this.wreck.v.set((Math.random() - 0.5) * 2, what === 'top' ? -1.5 : ledge ? 1.4 : 3.4, back);
    this.wreck.spin.set(what === 'top' ? -0.8 : 1.3, (Math.random() - 0.5) * 1.5, (Math.random() - 0.5) * 3);
  }

  private fall(dt: number): void {
    const { position: p, rotation: r } = this.ship.root;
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
    // No chão, a nave assenta sobre a barriga: a Violet fica à vista.
    if (this.wreck.landed) {
      r.x = MathUtils.damp(r.x, 0.1, 6, dt);
      r.z = MathUtils.damp(r.z, r.z < 0 ? -0.28 : 0.28, 6, dt);
    }
  }
}
