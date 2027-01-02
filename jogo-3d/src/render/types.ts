import type { Camera, Object3D, Vector3 } from 'three';
import type { Gate } from '../sim/gates';
import type { Phase } from '../sim/sim';
import type { Item, Shot } from '../sim/types';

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
  /** Metros à frente do bico em que um tiro se apaga. */
  range: number;
  gates: readonly Gate[];
  items: readonly Item[];
  shots: readonly Shot[];
  /** Segundos que restam do escudo e da arma; zero quando desligados. */
  shield: number;
  weapon: number;
  camera: Camera;
}

/** Cada parte do cenário é um objeto com raiz própria e uma atualização por quadro. */
export interface Part {
  readonly root: Object3D;
  /** Baixa o que precisa. Só depois disto entra na cena. */
  load?(): Promise<void>;
  update(f: Frame): void;
  /** Volta ao estado do começo da partida. */
  reset?(): void;
  /** Devolve o que não está na árvore da raiz nem em `Assets`. */
  dispose?(): void;
}
