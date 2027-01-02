import { Euler, MathUtils, Quaternion, Vector3, type Group, type PerspectiveCamera } from 'three';
import { Spring } from '../render/spring';
import type { Kit } from './kit';
import { roomFor, tallest, textBoxes, type Spot } from './room';

const { degToRad } = MathUtils;

/** Campo de visão das cenas, em graus na vertical, e a altura de meia tela a 1 de distância. */
const FOV = 40;
export const T = Math.tan(degToRad(FOV / 2));

/** Põe a lente das cenas na câmera do jogo. O voo põe a dele de volta sozinho. */
export function fitLens(camera: PerspectiveCamera): void {
  if (camera.fov === FOV) return;
  camera.fov = FOV;
  camera.updateProjectionMatrix();
}

/** Direção de um ponto da tela, em frações a partir do canto de cima, a 1 de distância da câmera. */
export const toward = (x: number, y: number, aspect: number, out: Vector3): Vector3 => out.set((x * 2 - 1) * aspect * T, (1 - y * 2) * T, -1);

/** Onde a Violet fica na tela e para onde a câmera vira, em graus. */
export interface View extends Spot {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}
const KEYS = ['x', 'y', 'size', 'yaw', 'pitch', 'roll'] as const;

const euler = new Euler(0, 0, 0, 'YXZ');

/**
 * A câmera das cenas em que a Violet flutua. Ela fica na origem e quem anda é a câmera, para ela aparecer no lugar
 * pedido, desviada do texto que estiver na tela.
 */
export class Framing {
  /** Lugar e giro da câmera no espaço da cena. */
  readonly from = new Vector3();
  readonly eye = new Quaternion();
  private readonly springs: Record<(typeof KEYS)[number], Spring>;
  private want!: View;
  private view!: View;
  private time = 0;
  /** Quadros desde o último pedido, e se ele foi um corte. */
  private frame = 0;
  private cut = false;

  /** `speed`: a passagem entre dois lugares leva uns 5 dividido por ela, em segundos. */
  constructor(private readonly kit: Kit, private readonly root: Group, speed = 7.5) {
    this.springs = Object.fromEntries(KEYS.map((k) => [k, new Spring(speed, 1)])) as typeof this.springs;
  }

  /** Onde a Violet está ou vai parar. */
  get spot(): Spot {
    return this.view;
  }

  /** A interface já assentou, e o lugar da Violet é o definitivo. */
  get settled(): boolean {
    return this.frame > 20;
  }

  /** Vai para outro enquadramento; no corte, já aparece nele. */
  to(view: View, cut = false): void {
    this.want = this.view = view;
    this.frame = 0;
    this.cut = cut;
    if (cut) for (const k of KEYS) this.springs[k].set(view[k]);
  }

  update(dt: number): void {
    const { springs: s, kit } = this;
    const { width, height, camera } = kit.stage;
    this.time += dt;
    // A interface monta a tela nova depois das cenas: mede no quadro seguinte, e outra vez quando ela assenta.
    if (++this.frame === 2 || this.frame === 20) this.choose();
    const jump = kit.calm || (this.cut && this.frame === 2);
    for (const k of KEYS) jump ? s[k].set(this.view[k]) : s[k].to(this.view[k], dt);
    // A câmera respira: um vaivém que mal se nota.
    const breath = kit.calm ? 0 : 1;
    const t = this.time;
    euler.set(
      degToRad(s.pitch.x + breath * 0.3 * Math.sin(t * 0.21 + 1)),
      degToRad(s.yaw.x + breath * 0.45 * Math.sin(t * 0.16)),
      degToRad(s.roll.x + breath * 0.25 * Math.sin(t * 0.11)),
    );
    this.eye.setFromEuler(euler);
    const far = height / (s.size.x * tallest(width, height) * 2 * T);
    this.from.set((1 - 2 * s.x.x) * (width / height) * T * far, (2 * s.y.x - 1) * T * far, far).applyQuaternion(this.eye);
    fitLens(camera);
    camera.position.copy(this.from).applyQuaternion(this.root.quaternion);
    camera.quaternion.copy(this.root.quaternion).multiply(this.eye);
  }

  private choose(): void {
    const { width, height } = this.kit.stage;
    this.view = { ...this.want, ...roomFor(this.want, textBoxes(), width, height) };
  }
}
