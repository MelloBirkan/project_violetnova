import { FrontSide } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import type { Land } from '../kit/land';
import type { Air } from '../kit/sky';
import { GONE, SAND } from './terrain';

/** Portais de Marte: arenito em camadas, gasto pelo vento, com a areia pousada nas lajes e juntada no pé. */
export const sandstone = (tier: Tier, assets: Assets, land: Land, air: Air): Arches =>
  new Arches({
    tier,
    assets,
    ground: (x, z) => land.height(x, z),
    gravity: physicsFor(worldOf('marte')).gravity,
    near: [55, 75, 110][tier],
    gone: GONE,
    past: 16,
    lean: true,
    material: (patch) => air.material({ vertexColors: true, shadowSide: FrontSide, key: `portal${tier}`, patch }),
    skin: {
      grain: 2.3,
      paint: /* glsl */ `
        // O verniz escurece a rocha e as camadas se separam pelo tom; o pó pousado tem a cor da areia.
        tone *= mix((0.55 + 0.9 * m) * (0.5 + 5.7 * tone), 0.75 + 0.5 * m, dust);
        diffuseColor.rgb = tone * vColor.rgb * mix(vec3(1.7, 0.78, 0.55), vec3(2.8, 1.16, 0.72), dust);
        // No pé, a rocha some debaixo da areia que o vento juntou. O que estava enterrado é rocha: aparece quando o bloco voa.
        float foot = (1.0 - inner) * smoothstep(-1.6, -0.6, vRockY) * (1.0 - smoothstep(0.02, 0.7, vRockY + 1.5 * (m - 0.5)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${SAND.toArray().map((v) => v.toFixed(4))}), foot);
        sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun), foot * 0.85);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.8);
        // Os portais depois do próximo clareiam antes do que o ar mandaria: o vão que importa salta à vista.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.18, 0.13), 0.22 * smoothstep(18.0, 44.0, vViewPosition.z - uNext));`,
      shade: 'reflectedLight.indirectDiffuse *= 0.4 + 1.0 * rockBounce;',
    },
  });
