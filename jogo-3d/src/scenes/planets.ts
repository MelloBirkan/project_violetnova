import { Color, Euler, MathUtils, type Texture, type Vector4 } from 'three';
import type { WorldId } from '../data/worlds';
import type { Skin } from './planet';

type Tone = readonly [number, number, number];

/** Como cada mundo se parece e como a cabine o vê ao chegar. */
interface Body {
  /** Força do sol no chão. Os claros, como Vênus, pedem menos. */
  readonly light: Tone;
  readonly limb?: number;
  /** Polos achatados: raio de polo a polo dividido pelo do equador. */
  readonly flat?: number;
  readonly air?: Tone;
  readonly haze?: number;
  readonly height?: number;
  readonly dusk?: number;
  readonly dark?: Tone;
  /** Eixo na tela, em graus: quanto tomba para a esquerda e quanto o norte vem para a frente. */
  readonly roll: number;
  readonly nod: number;
  /** Raio na chegada, comparado ao dos outros: na janela baixa da cabine deitada e na alta, em pé. */
  readonly size?: readonly [wide: number, tall: number];
  /** Anéis, em raios do planeta: o pedaço que o perfil cobre. O par de Urano está em scripts/cenas.py. */
  readonly ring?: readonly [from: number, to: number];
  /** A luz que ele joga para dentro da cabine. */
  readonly glow: Tone;
}

export const BODIES: Record<WorldId, Body> = {
  terra: { light: [2.3, 2.25, 2.2], flat: 0.9966, air: [0.2, 0.46, 1], haze: 0.1, height: 0.011, dusk: 0.08, dark: [0.003, 0.005, 0.011], roll: 23, nod: 7, glow: [0.34, 0.58, 1] },
  mercurio: { light: [1.9, 1.8, 1.7], limb: 0.8, roll: 2, nod: 1, glow: [0.95, 0.84, 0.74] },
  venus: { light: [1.2, 1.15, 1.05], limb: 0.9, air: [1, 0.83, 0.56], haze: 0.09, height: 0.012, dusk: 0.05, roll: -3, nod: 0, glow: [1, 0.82, 0.5] },
  marte: { light: [1.75, 1.65, 1.6], flat: 0.994, air: [0.92, 0.66, 0.5], haze: 0.035, height: 0.01, roll: 25, nod: 5, glow: [1, 0.5, 0.28] },
  jupiter: { light: [1.35, 1.3, 1.25], limb: 0.95, flat: 0.935, air: [0.8, 0.66, 0.52], haze: 0.05, height: 0.004, roll: 3, nod: 3, size: [1.05, 1.12], glow: [1, 0.78, 0.56] },
  saturno: { light: [1.6, 1.54, 1.45], limb: 0.95, flat: 0.902, air: [0.86, 0.74, 0.52], haze: 0.05, height: 0.004, dark: [0.006, 0.005, 0.004], roll: 20, nod: 17, size: [1, 0.6], ring: [1.164, 2.34], glow: [1, 0.85, 0.58] },
  lua: { light: [2, 1.95, 1.9], limb: 0.6, roll: 4, nod: 4, glow: [0.8, 0.8, 0.8] },
  urano: { light: [1.25, 1.25, 1.25], limb: 0.9, flat: 0.977, air: [0.5, 0.86, 0.94], haze: 0.07, height: 0.006, roll: 76, nod: 24, size: [0.84, 0.72], ring: [1.6, 2.04], glow: [0.5, 0.9, 1] },
  netuno: { light: [1.9, 1.9, 1.9], limb: 0.95, flat: 0.983, air: [0.28, 0.5, 1], haze: 0.08, height: 0.006, roll: 28, nod: 8, glow: [0.26, 0.5, 1] },
};

/** O material de um mundo com os mapas dele. */
export function skinOf(id: WorldId, map: Texture, { cell, night, ring }: { cell?: Vector4; night?: Texture; ring?: Texture } = {}): Skin {
  const { light, limb, flat, air, haze, height, dusk, dark, ring: span } = BODIES[id];
  const color = (tone?: Tone) => tone && new Color(...tone);
  return {
    map, cell, night, limb, flat, haze, height, dusk,
    light: color(light)!, air: color(air), dark: color(dark),
    ring: ring && span && { map: ring, from: span[0], to: span[1] },
  };
}

/** Giro do planeta visto pela câmera, com `spin` graus de rotação em volta do próprio eixo. */
export function axis(id: WorldId, spin: number, out: Euler): Euler {
  const { roll, nod } = BODIES[id];
  return out.set(MathUtils.degToRad(nod), MathUtils.degToRad(spin), MathUtils.degToRad(roll), 'ZXY');
}
