import { Color, Group, Quaternion, Vector3 } from 'three';
import type { ScreenId, State } from '../flow/types';
import { SUN_DIR } from '../render/stage';
import { rng } from '../sim/rng';
import { Assets } from '../worlds/kit/assets';
import type { Look } from '../worlds/types';
import { Flyby } from './flyby';
import { Framing, T, toward, type View } from './framing';
import { release, type Kit, type Scene } from './kit';
import { Planet, WHOLE } from './planet';
import { Backdrop, field, Stars, type Star } from './stars';
import { Violet } from './violet';

/** De onde vem a luz, vista pela câmera da abertura: da direita, do alto e do fundo. */
const LIGHT = new Vector3(0.84, SUN_DIR.y, -0.3).normalize();

/** O enquadramento de cada tela, deitada e em pé. */
const VIEWS: Partial<Record<ScreenId, { readonly wide: View; readonly tall: View }>> = {
  opening: { wide: { x: 0.56, y: 0.5, size: 0.62, yaw: 0, pitch: 0, roll: 0 }, tall: { x: 0.5, y: 0.5, size: 0.96, yaw: 0, pitch: 0, roll: 0 } },
  menu: { wide: { x: 0.71, y: 0.56, size: 0.72, yaw: -3, pitch: 0, roll: 1.5 }, tall: { x: 0.53, y: 0.35, size: 0.84, yaw: -1, pitch: -6, roll: 2 } },
  level: { wide: { x: 0.78, y: 0.56, size: 0.56, yaw: -7, pitch: -1.5, roll: 5 }, tall: { x: 0.68, y: 0.25, size: 0.56, yaw: 5, pitch: -6, roll: -3 } },
  music: { wide: { x: 0.74, y: 0.48, size: 0.6, yaw: -12, pitch: -1.5, roll: 7 }, tall: { x: 0.66, y: 0.28, size: 0.6, yaw: -5, pitch: -6, roll: -3 } },
  credits: { wide: { x: 0.76, y: 0.55, size: 0.66, yaw: 9, pitch: -3.5, roll: 5 }, tall: { x: 0.62, y: 0.2, size: 0.56, yaw: 4, pitch: -8, roll: 4 } },
};

/** Corpos do céu: centro e raio em frações da altura da tela da abertura; o centro conta a partir do canto de cima. */
interface Sky {
  readonly giant: readonly [number, number, number];
  readonly dark: readonly [number, number, number];
  /** Começo e fim da passagem da nave: lugar na tela e distância em metros. */
  readonly pass: readonly [readonly [number, number, number], readonly [number, number, number]];
  /** Quanto ela se inclina, para mostrar as costas. */
  readonly bank: number;
}
const WIDE_SKY: Sky = {
  giant: [0.127, 0.202, 0.225],
  // Entre o texto e a Violet: mais à direita ele encostaria no capacete.
  dark: [0.6, 0.106, 0.075],
  // Sai pelo alto, antes de chegar ao nome do jogo.
  pass: [[1.12, 0.28, 50], [0.42, -0.1, 24]],
  bank: 0.62,
};
const TALL_SKY: Sky = {
  giant: [0.02, 0.3, 0.19],
  dark: [0.84, 0.205, 0.046],
  // Por trás da Violet e pela frente do gigante: é a única faixa sem texto em todas as telas.
  pass: [[1.1, 0.5, 46], [-0.3, 0.35, 29]],
  bank: 0.6,
};

/** Estrelas com brilho em cruz, onde nem a abertura nem o menu têm palavra. */
const BRIGHT = [[0.05, 0.48], [0.747, 0.02], [0.947, 0.375], [0.86, 0.93]];

/** A luz da cena: um sol quente e forte de um lado, e do outro o pouco que o planeta carmesim devolve. */
const LOOK: Look = {
  sun: new Color(4.7, 4.3, 4.05),
  sky: new Color(0.34, 0.38, 0.5),
  ground: new Color(0.3, 0.1, 0.12),
  mirror: { zenith: new Color(0.02, 0.025, 0.05), horizon: new Color(0.2, 0.13, 0.17), ground: new Color(0.26, 0.07, 0.09) },
  fill: new Color(0.34, 0.33, 0.38),
  curved: false,
};

const UP = new Vector3(0, 1, 0);
const FAR = 900;
/** Segundos de uma passagem da nave e de espera até a próxima. */
const PASS = 34;
const WAIT = 5;

const way = new Vector3();
const at = new Vector3();

/** Abertura e menus: a Violet flutua diante de um planeta carmesim, e cada tela é um passo da câmera para outro lado. */
export class Space implements Scene {
  readonly root = new Group();
  private readonly assets = new Assets('cenas');
  private readonly violet = new Violet(this.assets);
  private readonly framing: Framing;
  private readonly ship: Flyby;
  private readonly planets: Planet[] = [];
  private stars?: Stars;
  private sky = WIDE_SKY;
  private width = 0;
  private height = 0;
  private time = 0;
  /** A primeira passagem já começa com a nave à vista. */
  private pass = PASS * 0.55;
  private screen?: ScreenId;
  /** A fala da NOVA-22 que está no menu. */
  private nova?: number;

  constructor(private readonly kit: Kit) {
    this.framing = new Framing(kit, this.root);
    this.ship = new Flyby(kit.ship, kit.stage.camera);
    // O sol do jogo não sai do lugar: quem gira é a cena, com a câmera junto.
    this.root.rotation.y = Math.atan2(SUN_DIR.x, SUN_DIR.z) - Math.atan2(LIGHT.x, LIGHT.z);
  }

  async load(): Promise<void> {
    const { kit, assets } = this;
    const [clouds, rings] = await Promise.all([
      kit.upload(assets.texture(kit.tier ? 'carmesim.webp' : 'carmesim-leve.webp', { color: true, repeat: true, anisotropy: 4 })),
      kit.upload(assets.texture('carmesim-aneis.webp', { color: true })),
      this.violet.load(kit),
    ]);
    const giant = new Planet({
      map: clouds,
      cell: WHOLE,
      light: new Color(2.5, 2.1, 2),
      dark: new Color(0.09, 0.065, 0.1),
      air: new Color(0.8, 0.2, 0.185),
      haze: 0.035,
      height: 0.018,
      dusk: 0.08,
      ring: { map: rings, from: 1.2, to: 2.18 },
    });
    // O eixo dos anéis na tela e quanto eles se abrem para a câmera.
    giant.turn.setFromUnitVectors(UP, at.set(0.625, 0.75, 0.15).normalize()).multiply(new Quaternion().setFromAxisAngle(UP, 2.3));
    giant.sun.set(0.71, 0.4, -0.5);
    // Contra a estrela, só a beirada acende; o resto é a luz do gigante, que vem da esquerda.
    const dark = new Planet({ map: clouds, cell: WHOLE, light: new Color(1.5, 1.35, 1.4), dark: new Color(0.075, 0.034, 0.04), bounce: new Vector3(-1.3, 0.1, -0.4), air: new Color(0.95, 0.3, 0.3), haze: 0.02, height: 0.014, dusk: 0.05 });
    dark.turn.setFromUnitVectors(UP, at.set(-0.4, 0.9, 0.1).normalize());
    dark.sun.set(-0.12, 0.72, -0.8);
    this.planets.push(giant, dark);

    const bright: Star[] = BRIGHT.map(([x, y]) => ({ at: [x, y, 0], color: [1, 0.12, 0.18], size: 1.5, cross: 27 }));
    this.stars = new Stars([...bright, ...field(rng(22), [450, 620, 800][kit.tier])]);
    this.stars.renderOrder = -10;
    giant.renderOrder = dark.renderOrder = -5;
    this.root.add(new Backdrop(new Color(0.0066, 0.0068, 0.0108), new Color(0.046, 0.048, 0.05), new Vector3(0.66, 0.38, -1), new Color(0.007, 0.012, 0.022)), this.stars, giant, dark, this.violet);
  }

  enter(): void {
    this.kit.stage.setLook(LOOK);
    this.kit.ship.setLook(LOOK);
    this.screen = undefined;
    this.violet.play();
  }

  update({ screen, nova }: State, dt: number): void {
    const { stage, calm } = this.kit;
    this.time += dt;
    if (stage.width !== this.width || stage.height !== this.height) this.layout();
    const view = VIEWS[screen.id];
    if (view && (screen.id !== this.screen || nova?.id !== this.nova)) {
      // Quando a cena acaba de entrar a câmera já está no lugar: não vem de outra tela.
      this.framing.to(this.sky === WIDE_SKY ? view.wide : view.tall, !this.screen);
      this.screen = screen.id;
      this.nova = nova?.id;
    }
    this.framing.update(dt);
    this.violet.face(this.framing.eye, dt, calm);
    for (const p of this.planets) p.aim(this.framing.from);
    this.stars!.set(calm ? 0 : this.time);
    this.fly(dt);
  }

  leave(): void {
    this.violet.pause();
    this.ship.leave();
  }

  dispose(): void {
    this.violet.dispose();
    this.assets.dispose();
    release(this.root);
  }

  /** O céu é montado para a forma da tela: em pé ele não é um pedaço do céu deitado. */
  private layout(): void {
    const { width, height, pixelRatio } = this.kit.stage;
    this.width = width;
    this.height = height;
    const aspect = width / height;
    const sky = (this.sky = aspect > 1 ? WIDE_SKY : TALL_SKY);
    for (const [planet, [x, y, r]] of [[this.planets[0], sky.giant], [this.planets[1], sky.dark]] as const) {
      toward(x, y, aspect, planet.place).multiplyScalar(FAR);
      planet.radius = r * 2 * T * FAR;
    }
    this.stars!.fit(width, height, pixelRatio);
    this.screen = undefined;
  }

  private fly(dt: number): void {
    this.pass = (this.pass + dt) % (PASS + WAIT);
    const k = this.pass / PASS;
    if (k > 1) return this.ship.hide();
    const [[x0, y0, d0], [x1, y1, d1]] = this.sky.pass;
    const aspect = this.width / this.height;
    toward(x0, y0, aspect, at).multiplyScalar(d0);
    toward(x1, y1, aspect, way).multiplyScalar(d1).sub(at);
    at.addScaledVector(way, k);
    // Uma curva bem aberta, e a asa acompanha.
    at.y += 1.6 * Math.sin(k * Math.PI);
    this.ship.fly(at, way, this.sky.bank + 0.12 * Math.sin(k * 9), this.root.quaternion, dt);
  }
}
