import { FrontSide } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { heightAt, type Relief } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { REST, SUN } from './terrain';

/**
 * A poucos metros da câmera o ladrilho de detalhe também vira borrão: soma o mesmo ladrilho quase cinco vezes menor, só pelo
 * lado que mais conta. As derivadas saem do ponto inteiro, para a troca de lado não riscar.
 */
const CLOSE = /* glsl */ `
        float close = (1.0 - smoothstep(5.0, 16.0, vViewPosition.z)) * (1.0 - foot);
        vec3 q = p * 4.7, qx = dFdx(q), qy = dFdy(q), lean = abs(facing);
        if (close > 0.0) {
          vec3 f;
          if (lean.z > max(lean.x, lean.y)) { f = textureGrad(uGrain, q.xy, qx.xy, qy.xy).xyz - 0.5; g.xy += f.xy * close; }
          else if (lean.x > lean.y) { f = textureGrad(uGrain, q.zy, qx.zy, qy.zy).xyz - 0.5; g.zy += f.xy * close; }
          else { f = textureGrad(uGrain, q.xz, qx.xz, qy.xz).xyz - 0.5; g.xz += f.xy * close; }
          m = clamp(m + 0.7 * f.z * close, 0.0, 1.0);
        }`;

/** Portais da Lua: rocha escaneada, com poeira nos patamares e no pé. */
export const moonArches = (tier: Tier, assets: Assets, field: Relief): Arches =>
  new Arches({
    tier,
    assets,
    ground: (x, z) => heightAt(field, x, z),
    gravity: physicsFor(worldOf('lua')).gravity,
    // Com 36 m entre os portais, a esta distância um só vem inteiro enquanto o da batida se desfaz. A troca não se vê.
    near: [42, 44, 74][tier],
    past: 10,
    farShade: true,
    lean: tier !== 1,
    // Cada portal tapa os de trás: além destes, só a sombra deles se vê.
    most: [3, 4, 8][tier],
    material: (patch) => moonMaterial({ vertexColors: true, shadowSide: FrontSide, key: `portal${tier}`, patch }),
    skin: {
      grain: 2.3,
      head: 'float foot;',
      before: /* glsl */ `
        // No pé, a rocha some debaixo da poeira do chão.
        foot = (1.0 - inner) * (1.0 - smoothstep(0.0, 0.8, vRockY));
        blur = foot * 5.0;${tier ? CLOSE : ''}`,
      paint: /* glsl */ `
        // O sol bate quase de frente e achataria a pedra: a face que se afasta dele escurece mais depressa, e o volume aparece.
        sun *= mix(0.45, 1.25, smoothstep(0.2, 0.95, sun));
        // Na sombra a luz sobe do chão ao sol, lá atrás: sem o relevo do detalhe, a barriga do arco seria uma placa lisa.
        rockBounce *= clamp(1.0 - 1.8 * dot(g, vec3(0.0, -0.6, 0.8)), 0.25, 2.0);
        // A poeira do pé tem a inclinação, a cor e a sombra do chão.
        sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun), foot);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.8);
        tone = mix(tone * mix(0.35 + 1.3 * m, 0.7 + 0.6 * m, dust), 0.047 + 0.025 * m, foot);
        diffuseColor.rgb = tone * ${(1 / SUN).toFixed(3)} * mix(vColor.rgb * 1.2, vec3(0.975, 1.0, 1.055), foot);
        // Depois do próximo portal a rocha escurece até quase o preto do céu: o vão dele se recorta, e não se confunde com os
        // de trás. Cada um volta à luz aos poucos: a 12 m da conta já está claro, antes de virar o próximo, e não há salto. O pé
        // segue a cor do chão.
        diffuseColor.rgb *= 1.0 - 0.75 * (1.0 - foot) * smoothstep(uNext + 12.0, uNext * 1.35 + 22.0, vViewPosition.z);`,
      shade: `reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.6, 0.595, 0.575) * rockBounce, vec3(${REST}), foot);`,
    },
  });
