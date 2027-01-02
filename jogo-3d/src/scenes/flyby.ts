import { Matrix4, Quaternion, Vector3, type Camera } from 'three';
import type { Ship } from '../render/ship';
import type { Frame } from '../render/types';

const matrix = new Matrix4();
const turn = new Quaternion();
const ahead = new Vector3();
const UP = new Vector3(0, 1, 0);
const NOSE = new Vector3(0, 0, -1);

/** A NOVA-22 de passagem: a mesma nave do voo, com o motor ligado, em qualquer lugar de uma cena. */
export class Flyby {
  private readonly frame: Frame;

  constructor(private readonly ship: Ship, camera: Camera) {
    this.frame = { dt: 0, time: 0, phase: 'playing', ship: ship.root.position, vy: 0, thrust: true, speed: 0, range: 0, gates: [], items: [], shots: [], shield: 0, weapon: 0, camera };
  }

  /** `way` é para onde o nariz aponta, e `bank` quanto a asa esquerda abaixa; os dois no espaço de `scene`. */
  fly(at: Vector3, way: Vector3, bank: number, scene: Quaternion, dt: number): void {
    const { root } = this.ship;
    root.visible = true;
    root.quaternion.setFromRotationMatrix(matrix.lookAt(at, ahead.copy(at).add(way), UP)).multiply(turn.setFromAxisAngle(NOSE, -bank)).premultiply(scene);
    root.position.copy(at).applyQuaternion(scene);
    this.frame.dt = dt;
    this.frame.time += dt;
    this.ship.update(this.frame);
  }

  hide(): void {
    this.ship.root.visible = false;
  }

  /** Devolve a nave como o voo a deixou. */
  leave(): void {
    const { root } = this.ship;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    this.ship.reset();
  }
}
