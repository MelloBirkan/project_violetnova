import { Color, type Texture } from 'three';
import type { Look } from '../worlds/types';
import { SUN_DIR } from './stage';

/** O que o vidro e o metal dos colecionáveis refletem: o desenho vem assado (`scripts/itens.py`), as cores são as do mundo. */
export const mirror = {
  uAround: { value: null as Texture | null },
  uZenith: { value: new Color() },
  uHorizon: { value: new Color() },
  uGround: { value: new Color() },
  /** Só a cor do sol: a força é a mesma em todo mundo, para a peça ser reconhecida de longe em qualquer um. */
  uSun: { value: new Color() },
};

export function setMirror({ mirror: m, sun }: Look): void {
  mirror.uZenith.value.copy(m.zenith);
  mirror.uHorizon.value.copy(m.horizon);
  mirror.uGround.value.copy(m.ground);
  mirror.uSun.value.copy(sun).multiplyScalar(1 / Math.max(sun.r, sun.g, sun.b));
}

export const MIRROR_GLSL = /* glsl */ `
uniform sampler2D uAround;
uniform vec3 uZenith, uHorizon, uGround, uSun;
const vec3 SUN = vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4))});

// O que se vê na direção d: céu, serras e chão. Quanto maior o lod, mais embaçado.
vec3 around(vec3 d, float lod) {
  vec3 t = textureLod(uAround, vec2(atan(d.x, -d.z) * 0.159155 + 0.5, acos(clamp(d.y, -1.0, 1.0)) * 0.31831), lod).rgb;
  return mix(mix(uHorizon, uZenith, smoothstep(0.0, 0.7, d.y)) * 2.0 * t.r, uGround * 2.0 * t.b, t.g);
}

// Duas luzes de estúdio que não existem no mundo: é o recorte delas que dá forma ao vidro e ao aço debaixo de um céu preto.
// soft é a largura da beirada delas, em radianos.
vec3 studio(vec3 d, float soft) {
  float wide = 0.05 + soft, dim = 0.3 / (0.3 + soft);
  float top = smoothstep(wide, -wide, length(d.xz - vec2(-0.6, 0.12)) - 0.22) * step(0.0, d.y);
  float strip = smoothstep(wide, -wide, abs(d.z + 0.1) - 0.25) * smoothstep(wide, -wide, abs(d.y - 0.1) - 0.68) * step(0.0, d.x);
  return vec3(0.9, 0.95, 1.0) * (top * 8.0 + strip * 0.7) * dim;
}

float fresnel(float c) {
  float k = 1.0 - clamp(c, 0.0, 1.0);
  return k * k * k * k * k;
}
`;
