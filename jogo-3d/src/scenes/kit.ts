import { BufferGeometry, Float32BufferAttribute, type Material, type Mesh, type Object3D, type Texture } from 'three';
import type { State } from '../flow/types';
import type { Ship } from '../render/ship';
import type { Stage } from '../render/stage';
import type { Tier } from '../render/types';

/** O que toda cena recebe do jogo. */
export interface Kit {
  readonly stage: Stage;
  readonly ship: Ship;
  readonly tier: Tier;
  /** Entre o desenho 3D e a interface: aqui moram os vídeos. */
  readonly layer: HTMLElement;
  /** A pessoa pediu menos movimento. */
  readonly calm: boolean;
  /** Entrega a imagem, que vai para a placa de vídeo já ou, com a nave na tela, só atrás da cortina: nada trava, nem o voo nem a cena quando ela aparece. */
  upload(map: Promise<Texture>): Promise<Texture>;
  /** Volta quando o mundo que vem já chegou: o que não faz falta logo baixa depois dele. */
  quiet(): Promise<void>;
}

/** Uma cena fora do voo. */
export interface Scene {
  /** O que entra na cena 3D enquanto esta aparece. */
  readonly root?: Object3D;
  load(): Promise<void>;
  enter(): void;
  update(state: State, dt: number): void;
  leave(): void;
  /** Devolve tudo. */
  dispose(): void;
}

/** O triângulo que cobre a tela, para os desenhos de tela cheia. */
export const FULL = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

/** Devolve geometrias e materiais de uma árvore. */
export function release(root: Object3D): void {
  root.traverse((o) => {
    const { geometry, material } = o as Mesh;
    geometry?.dispose();
    (material as Material | undefined)?.dispose();
  });
}
