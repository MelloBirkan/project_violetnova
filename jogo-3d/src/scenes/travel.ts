import { Color, Euler, Group, Vector3 } from 'three';
import type { WorldId } from '../data/worlds';
import type { State } from '../flow/types';
import { rng } from '../sim/rng';
import { Assets } from '../worlds/kit/assets';
import { Cabin } from './cabin';
import { fitLens, T, toward } from './framing';
import { release, type Kit, type Scene } from './kit';
import { Planet } from './planet';
import { axis, BODIES, skinOf } from './planets';
import { Backdrop, Stars, tint, type Star } from './stars';

/** Velocidade na saída, em metros por segundo, e em quantos segundos a nave freia. */
const SPEED = 260;
const BRAKE = 0.95;
/** Comprimento do túnel de estrelas. */
const DEPTH = 320;
/** Na volta ao mesmo mundo a viagem dura um segundo: começa quase no fim. */
const NEAR = 2.4;

/**
 * Quanto o planeta já cresceu na janela. Chega junto com a freada e depois cresce cada vez mais devagar, sem nunca
 * passar de 1: por mais que o mundo demore a carregar, o disco continua inteiro no vão. Para quem pediu menos
 * movimento ele já está lá, parado: crescer também é movimento.
 */
export const arrival = (t: number): number => 1 - 0.76 * Math.exp(-t / BRAKE) - 0.1 * Math.exp(-t / 9);

const turn = new Euler();
const eye = new Vector3();

/** A viagem na cabine: o planeta de destino cresce na janela enquanto as estrelas deixam de riscar. */
export class Travel implements Scene {
  readonly root = new Group();
  private readonly assets = new Assets('cenas', true);
  private readonly cabin: Cabin;
  private planet?: Planet;
  private stars?: Stars;
  private time = 0;
  private width = 0;
  private height = 0;

  constructor(private readonly kit: Kit, private readonly to: WorldId) {
    this.cabin = new Cabin(kit, this.assets, BODIES[to].size);
  }

  async load(): Promise<void> {
    const { kit, assets, to } = this;
    const body = BODIES[to];
    const map = (file: string, anisotropy = 4) => kit.upload(assets.texture(`${file}.webp`, { color: true, anisotropy }));
    const [skin, night, ring] = await Promise.all([
      map(kit.tier === 2 ? to : `${to}-leve`),
      // As luzes das cidades são dados, não cor: um canal só.
      to === 'terra' ? kit.upload(assets.texture('terra-noite.webp', { gray: true, anisotropy: 2 })) : undefined,
      // O perfil dos anéis só tem uma direção: o filtro de lado atrapalharia a média.
      body.ring && map(`${to}-aneis`, 1),
      this.cabin.load(),
    ]);
    const planet = (this.planet = new Planet(skinOf(to, skin, { night, ring })));
    // O sol fica atrás do ombro esquerdo: dia de um lado, noite do outro.
    planet.sun.set(-0.82, 0.36, 0.44);
    planet.renderOrder = -5;

    const random = rng(7);
    const stars: Star[] = Array.from({ length: [260, 420, 560][kit.tier] }, () => {
      const big = random() ** 5;
      const force = 0.25 + 0.9 * big;
      const [r, g, b] = tint(random);
      return { at: [(random() - 0.5) * 330, (random() - 0.5) * 260, -random() * DEPTH], color: [r * force, g * force, b * force], size: 0.6 + 0.7 * big };
    });
    this.stars = new Stars(stars, DEPTH);
    this.stars.renderOrder = -10;
    this.root.add(new Backdrop(new Color(0.0045, 0.005, 0.0085), new Color(0.016, 0.018, 0.026), new Vector3(-0.5, 0.3, -1), new Color(0.004, 0.006, 0.012)), this.stars, planet, this.cabin);
  }

  enter(): void {
    this.time = 0;
    this.width = 0;
  }

  update({ screen }: State, dt: number): void {
    const { kit, cabin, planet, stars } = this;
    const { width, height, pixelRatio, camera } = kit.stage;
    if (width !== this.width || height !== this.height) {
      this.width = width;
      this.height = height;
      stars!.fit(width, height, pixelRatio);
      cabin.fit(width, height);
    }
    camera.position.set(0, 0, 0);
    camera.quaternion.identity();
    fitLens(camera);
    const travel = screen.id === 'travel' ? screen : undefined;
    if (!this.time && travel?.again) this.time = NEAR;
    const t = (this.time += dt);

    // Distância andada: a velocidade cai pela metade a cada pouco e nunca para de vez.
    const slow = Math.exp(-t / BRAKE);
    const speed = SPEED * slow + 0.5;
    stars!.set(t, kit.calm ? t * 0.5 : SPEED * BRAKE * (1 - slow) + 0.5 * t, kit.calm ? 0 : speed * 0.085);

    const { x, y, radius } = cabin.planet;
    const arrive = kit.calm ? 1 : arrival(t);
    const far = 1000;
    toward(x / width, y / height, width / height, planet!.place).multiplyScalar(far);
    planet!.radius = (radius / height) * arrive * 2 * T * far;
    planet!.turn.setFromEuler(axis(this.to, -5 + 0.7 * t, turn));
    planet!.aim(eye);

    cabin.glow.setRGB(...BODIES[this.to].glow).multiplyScalar(0.85 * arrive * arrive);
    // Sem o mundo pronto, a barra espera perto do fim.
    const fill = Math.min(travel?.ready ? 1 : 0.8, 1 - Math.exp(-t / 1.9) + 0.04 * t);
    cabin.live(t, fill, kit.calm ? 0 : 0.00022 + 0.0011 * slow);
  }

  leave(): void {}

  dispose(): void {
    this.assets.dispose();
    release(this.root);
  }
}
