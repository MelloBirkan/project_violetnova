import type { Color, Material, MeshLambertMaterialParameters, Vector3, WebGLProgramParametersWithUniforms } from 'three';
import type { Part, Tier } from '../render/types';
import type { Gate } from '../sim/gates';
import type { Assets } from './kit/assets';

/**
 * Luz de um mundo. O sol fica sempre no mesmo lugar, atrás e à esquerda da câmera (`SUN_DIR`), e a câmera nunca
 * vira: luz e sombra podem vir assadas nas texturas. De um mundo para outro mudam a cor e a força.
 * As cores são valores lineares, sem passar por sRGB: `new Color(r, g, b)`.
 */
export interface Look {
  readonly sun: Color;
  /** Largura do sol no céu comparada à que se vê da Terra (1, se não vier): alarga a penumbra. */
  readonly sunSize?: number;
  /** Luz espalhada: a que desce do céu e a que volta do chão. */
  readonly sky: Color;
  readonly ground: Color;
  /** O que a nave reflete: o alto do céu, a faixa logo acima do horizonte e o chão iluminado. */
  readonly mirror: { readonly zenith: Color; readonly horizon: Color; readonly ground: Color };
  /** Luz que chega à nave mesmo na sombra de um portal. */
  readonly fill: Color;
  /** Sem ar, o que está longe some atrás de um horizonte curvo. Com ar, some no ar (`kit/sky.ts`), e o chão é plano. */
  readonly curved: boolean;
}

/** O cenário de um mundo, pronto para entrar na cena. Cada um mora na sua pasta e só é baixado quando a nave vai para lá. */
export interface WorldScene {
  readonly look: Look;
  readonly assets: Assets;
  readonly parts: readonly Part[];
  /** Raspão na formação, em cima ou embaixo da nave. */
  graze(ship: Vector3, side: 'up' | 'down'): void;
  /** Batida da nave na formação ou no chão. */
  burst(at: Vector3): void;
  /** A formação se desfaz por causa de um tiro ou de uma batida em `at`. Volta inteira quando o portal é outro. */
  shatter(gate: Gate, at: Vector3): void;
}

export interface PaintOptions extends MeshLambertMaterialParameters {
  /** Mudança extra no shader, depois das que o mundo já faz. */
  patch?: (shader: WebGLProgramParametersWithUniforms) => void;
  /** Materiais com `patch` diferente precisam de nomes diferentes: é por eles que o three.js reaproveita o programa. */
  key?: string;
}

/** Como um mundo pinta o que é dele: `moonMaterial` onde não há ar, `air.material` onde há. */
export type Paint = (options: PaintOptions) => Material;

/** O que a pasta de cada mundo exporta. Quem tem relevo espera por ele, que é calculado fora do fio principal (`kit/away.ts`). */
export type MakeWorld = (tier: Tier) => WorldScene | Promise<WorldScene>;
