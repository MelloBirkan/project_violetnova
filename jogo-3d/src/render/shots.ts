import { Group, MathUtils, Vector3 } from 'three';
import { CFG } from '../config';
import type { Shot } from '../sim/types';
import { bendDrop } from './bend';
import type { Ship } from './ship';
import { Spill } from './spill';
import { Shape, Streaks } from './streaks';
import type { Frame, Part, Tier } from './types';

/** Velocidade do tiro em relação à nave, em m/s: de 53 a 72 no Fácil e no Médio, 96 no Difícil. Um valor do meio basta ao rastro e às faíscas. */
const PACE = 62;
/** Tiros desenhados ao mesmo tempo: em qualquer mundo um tiro vive 0,7 s, e sai um a cada 0,15 s. */
const DARTS = 8;
/** Metade da profundidade de uma formação: a face dela fica um pouco antes do centro. */
const FACE = CFG.gate.depth / 2;
/** Segundos do clarão no bico e no impacto. */
const [MUZZLE, IMPACT] = [0.09, 0.22];

/** Tiros: dardos de plasma, clarão no bico, luz no chão e na rocha, e o impacto. */
export class Shots implements Part {
  readonly root = new Group();
  private readonly streaks: Streaks;
  /** Cada dardo ilumina o chão e a rocha, e ainda há o clarão no bico e o impacto. */
  private readonly spill = new Spill(2 * DARTS);
  private readonly sparks: number;
  /** Onde foi o último impacto, e há quanto tempo. */
  private readonly struck = new Vector3();
  private struckFor = 9;
  private firedFor = 9;
  /** Força e forma do último clarão no bico, de 0 a 1. */
  private flare = 1;
  private flash = 0;
  private speed = 0;
  /** Onde a câmera está, em z. */
  private eye = 0;
  /** Até o primeiro quadro do voo, em que tudo é desenhado uma vez, apagado: sem isso o primeiro tiro travaria a tela. */
  private fresh = true;

  constructor(tier: Tier, private readonly ship: Ship) {
    this.sparks = [18, 36, 60][tier];
    this.streaks = new Streaks(DARTS + 2, this.sparks * 3);
    this.streaks.renderOrder = 3;
    this.root.add(this.spill, this.streaks);
  }

  /**
   * A nave atirou: clarão no bico e coice. O dardo aparece sozinho, pelo quadro.
   * Em rajada o clarão encolhe: seis clarões grandes por segundo fazem mal a quem é sensível a luz piscando.
   */
  fire(_shot: Shot): void {
    this.flare = MathUtils.clamp(this.firedFor / 0.4, 0.35, 1);
    this.flash = Math.random();
    this.firedFor = 0;
    this.ship.recoil(this.flare);
  }

  /** O tiro acertou a formação em `at`. */
  blast(at: Vector3): void {
    const { streaks } = this;
    // A rocha é irregular e passa da caixa em que o tiro bate: o impacto fica um pouco à frente, para não nascer dentro dela.
    const z = at.z + 1.8;
    const y = at.y - bendDrop(this.eye - z);
    this.struck.set(at.x, y, z);
    this.struckFor = 0;
    streaks.spawn(Shape.Flash, at.x, y, z, 0, 0, 0, IMPACT, 1.5, 0);
    for (let i = 1; i < this.sparks; i++) {
      // Leque em volta do tiro. Uma em cada três segue com ele, pelo buraco que abriu; as outras ricocheteiam para o lado da nave.
      const a = Math.random() * 2 * Math.PI;
      const wide = 3 + 20 * Math.random() ** 1.5;
      const along = i % 3 ? 16 * Math.random() : -0.6 * (this.speed + PACE) * Math.random();
      streaks.spawn(Shape.Spark, at.x, y, z, Math.cos(a) * wide, Math.sin(a) * wide + 3, along, 0.3 + 0.65 * Math.random(), 0.03 + 0.05 * Math.random() ** 3, 0.085);
    }
  }

  reset(): void {
    this.streaks.wipe();
    this.struckFor = this.firedFor = 9;
  }

  update(f: Frame): void {
    const { streaks, spill, ship } = this;
    const { nose } = ship;
    this.speed = f.speed;
    this.eye = f.camera.position.z;
    this.struckFor += f.dt;
    this.firedFor += f.dt;
    streaks.begin(f.time);
    spill.begin(ship.root.position.y);

    if (this.fresh) {
      streaks.move(Shape.Dart, nose.x, nose.y, nose.z, 0, 0, 0, 0, 0, 0);
      spill.floor(CFG.world.ground, nose.z, 0, 1e-9);
      this.fresh = false;
    }
    if (ship.armed > 0) streaks.move(Shape.Lamp, nose.x, nose.y + 0.1, nose.z, 0, 0, 0, 0.26, 0, ship.armed);
    if (this.firedFor < MUZZLE) {
      const left = 1 - this.firedFor / MUZZLE;
      streaks.move(Shape.Flash, nose.x, nose.y + 0.05, nose.z - 0.35, 0, 0, -9, (0.24 + 0.16 * left) * this.flare, 0.02, this.flash);
      spill.floor(nose.y, nose.z - 1, 0, 3 * left * this.flare);
    }

    for (const shot of f.shots) {
      const z = -shot.z;
      const ahead = nose.z - z;
      // Sai da ponta do bico e entra na linha do tiro da simulação, que passa pelo meio da nave.
      const gap = (nose.y - shot.y) * Math.exp(-ahead / 7);
      // No mundo sem ar o chão se curva, e o dardo desce com ele para acertar onde a simulação diz.
      const drop = bendDrop(this.eye - z);
      const y = shot.y + gap - drop;
      // O rastro cresce até o tamanho inteiro: nunca começa atrás do bico.
      const trail = Math.min(7.5, Math.max(ahead, 0.4));
      // No último terço do alcance ele se apaga: afina, encurta e ilumina menos.
      const left = MathUtils.smoothstep(f.range - ahead, 0, f.range / 3);
      if (!left) continue;
      streaks.move(Shape.Dart, 0, y, z, 0, (-gap / 7) * PACE, -PACE, 0.15 * left, (trail * left) / PACE, (shot.id * 0.618) % 1);
      spill.floor(y + drop, z, trail, 2.2 * left);
      for (const gate of f.gates) {
        if (gate.z + FACE <= shot.z - trail) continue;
        // Com a formação já em cima da nave, a luz nela cobriria meia tela.
        spill.rock(y, z, trail, FACE - gate.z, 3.2 * left * MathUtils.smoothstep(nose.z + gate.z - FACE, 4, 20));
        break;
      }
    }
    if (this.struckFor < IMPACT * 1.5) {
      const left = (1 - this.struckFor / (IMPACT * 1.5)) ** 2;
      spill.floor(this.struck.y, this.struck.z, 0, 9 * left);
      spill.rock(this.struck.y, this.struck.z, 0, this.struck.z - 1.8, 14 * left);
    }
    streaks.end();
    spill.end();
  }
}
