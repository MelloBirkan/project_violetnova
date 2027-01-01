import type { Camera, Object3D, Vector3 } from 'three';
import type { Gate } from '../sim/gates';
import type { Phase } from '../sim/sim';

/** 0 = aparelho fraco, 1 = celular comum, 2 = computador ou celular forte. */
export type Tier = 0 | 1 | 2;

/** O que o desenho precisa saber em cada quadro. Quem avança é a nave, para -Z. */
export interface Frame {
  /** Segundos de animação desde o último quadro (já com câmera lenta e pausa). */
  dt: number;
  /** Segundos de animação acumulados. */
  time: number;
  phase: Phase;
  /** Posição da nave no mundo: x = 0, y = altura, z = -distância. */
  ship: Vector3;
  /** Velocidade vertical e para a frente, em m/s. */
  vy: number;
  /** O motor está ligado. */
  thrust: boolean;
  speed: number;
  gates: readonly Gate[];
  camera: Camera;
}

/** Cada parte do cenário é um objeto com raiz própria e uma atualização por quadro. */
export interface Part {
  readonly root: Object3D;
  update(f: Frame): void;
  /** Volta ao estado do começo da partida. */
  reset?(): void;
}
