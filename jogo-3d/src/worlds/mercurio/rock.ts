import { FrontSide } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { heightAt } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { heightfield } from './heightfield';

/** Portais de Mercúrio: matacões grandes e gastos, presos numa massa só, com pó claro nos patamares. */
export const mercuryArches = (tier: Tier, assets: Assets): Arches =>
  new Arches({
    tier,
    assets,
    ground: (x, z) => heightAt(heightfield(), x, z),
    gravity: physicsFor(worldOf('mercurio')).gravity,
    farShade: true,
    material: (patch) => moonMaterial({ vertexColors: true, shadowSide: FrontSide, key: `portal${tier}`, patch }),
    skin: {
      grain: 2.1,
      // Matacão entra redondo no chão: a rampa das paredes da Lua viraria lasca entre um e outro.
      flare: 0,
      paint: /* glsl */ `
        tone *= mix(0.16 + 0.74 * m, 0.4 + 0.34 * m, dust);
        // O sol bate quase de frente e achataria a pedra: a face que se afasta dele escurece mais depressa, e o volume aparece.
        sun *= mix(0.4, 1.3, smoothstep(0.1, 0.95, sun));
        // No pé, a rocha some debaixo do pó do chão.
        float foot = (1.0 - inner) * (1.0 - smoothstep(0.0, 0.55, vRockY + 0.9 * (m - 0.5)));
        tone = mix(tone, 0.034, foot);
        sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun), foot * 0.85);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.8);
        diffuseColor.rgb = tone * mix(vColor.rgb * vec3(1.4, 1.41, 1.55), vec3(1.14, 0.9, 0.82), foot);
        // Os portais depois do próximo desbotam para o cinza-claro: o vão é sempre uma janela clara numa moldura escura.
        later = smoothstep(uNext + 4.0, uNext + 48.0, vViewPosition.z);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.063, 0.0555, 0.052), 0.55 * later);`,
      head: 'float later;',
      shade: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.46, 0.375, 0.325) * rockBounce, vec3(0.8, 0.78, 0.82), 0.6 * later);',
    },
  });
