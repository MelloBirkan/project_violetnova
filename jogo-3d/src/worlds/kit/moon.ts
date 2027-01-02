import { MeshLambertMaterial } from 'three';
import { bendShader } from '../../render/bend';
import { softSun } from '../../render/stage';
import type { PaintOptions } from '../types';

/**
 * Como a poeira lunar reflete a luz (Lunar-Lambert mais o brilho de oposição em volta da sombra
 * de quem olha). O Lambert comum deixa a Lua com cara de gesso.
 */
const BRDF_GLSL = /* glsl */ `
float moonPhase(float x) { return 0.29 + 0.68 * exp(-1.1 * x) + 0.20 * exp(-10.0 * x); }
void RE_Direct_Moon(const in IncidentLight l, const in vec3 p, const in vec3 n, const in vec3 v,
  const in vec3 cc, const in LambertMaterial m, inout ReflectedLight r) {
  float c = dot(n, l.direction);
  // Cada grão faz sombra no vizinho e recebe um resto de luz dele: com o sol raspando, a luz some aos poucos, sem corte preto.
  float mu0 = max(c, 0.0) + 0.03;
  float mu = max(dot(n, v), 0.05);
  float x = sqrt(max(0.0, 2.0 - 2.0 * dot(v, l.direction)));
  float L = saturate(1.0 - x * (1.13 - x * (0.86 - 0.33 * x)));
  float D = mix(mu0, min(2.0 * mu0 / (mu0 + mu), 1.5), L) * smoothstep(-0.14, 0.34, c);
  r.directDiffuse += l.color * m.diffuseColor * RECIPROCAL_PI * D * moonPhase(x);
}
#undef RE_Direct
#define RE_Direct RE_Direct_Moon
`;

/** O material dos mundos sem ar: reflexão da poeira lunar e horizonte curvo. */
export function moonMaterial({ patch, key = '', ...params }: PaintOptions = {}): MeshLambertMaterial {
  const material = new MeshLambertMaterial(params);
  material.onBeforeCompile = (shader) => {
    bendShader(shader);
    if (!params.transparent) softSun(shader);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_lambert_pars_fragment>',
      `#include <lights_lambert_pars_fragment>\n${BRDF_GLSL}`,
    );
    patch?.(shader);
  };
  material.customProgramCacheKey = () => `lua|${key}`;
  return material;
}
