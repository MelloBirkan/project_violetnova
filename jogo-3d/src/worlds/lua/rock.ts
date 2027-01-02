import { FrontSide } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { heightAt } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { heightfield } from './heightfield';

/** Portais da Lua: rocha escaneada, com poeira nos patamares e no pé. */
export const moonArches = (tier: Tier, assets: Assets): Arches =>
  new Arches({
    tier,
    assets,
    ground: (x, z) => heightAt(heightfield(), x, z),
    gravity: physicsFor(worldOf('lua')).gravity,
    near: [80, 80, 110][tier],
    past: 10,
    farShade: 20,
    // Cada portal tapa os de trás: além destes, só a sombra deles se vê.
    most: [5, 7, Infinity][tier],
    material: (patch) => moonMaterial({ vertexColors: true, shadowSide: FrontSide, key: `portal${tier}`, patch }),
    skin: {
      grain: 2.3,
      before: /* glsl */ `
        // No pé, a rocha some debaixo da poeira do chão.
        float foot = (1.0 - inner) * (1.0 - smoothstep(0.0, 0.8, vRockY));
        blur = foot * 5.0;`,
      paint: /* glsl */ `
        // A poeira do pé tem a inclinação, a cor e a sombra quase preta do chão.
        sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun), foot);
        rockBounce *= 1.0 - foot;
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.8);
        tone = mix(tone * mix(0.35 + 1.3 * m, 0.7 + 0.6 * m, dust), 0.055 + 0.03 * m, foot);
        diffuseColor.rgb = tone * mix(vColor.rgb * 1.4, vec3(0.975, 1.0, 1.055), foot);
        // Os portais de trás escurecem com a distância, para o próximo vão saltar à vista; o pé segue a cor do chão.
        diffuseColor.rgb *= 1.0 - 0.4 * (1.0 - foot) * smoothstep(70.0, 160.0, vViewPosition.z);`,
      shade: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.43, 0.425, 0.41) * rockBounce;',
    },
  });
