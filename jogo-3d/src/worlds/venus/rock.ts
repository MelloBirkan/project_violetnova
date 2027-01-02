import { FrontSide, type IUniform } from 'three';
import type { Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { RUINS } from '../kit/rock';
import type { Air } from '../kit/sky';
import { FIRE } from './fire';

/** Na folha, a claridade da pedra vai até COOL, e de HOT em diante está o calor da lava. Os mesmos números de scripts/venus-portais.py. */
const COOL = 0.58;
const HOT = 0.62;

export interface ArchOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  gravity: number;
  ground: (x: number, z: number) => number;
  /** Metros em que o ar já engoliu tudo. */
  gone: number;
  /** Segundos, para a lava escorrer. */
  time: IUniform<number>;
}

/** Portais de Vênus: blocos de basalto com lava nas fendas e, em alguns, um fio que escorre até o chão. */
export const basaltArches = ({ tier, assets, air, gravity, ground, gone, time }: ArchOptions): Arches =>
  new Arches({
    tier,
    assets,
    ground,
    gravity,
    gone,
    past: 16,
    farShade: 20,
    material: (patch) =>
      air.material({
        vertexColors: true,
        shadowSide: FrontSide,
        key: `portal${tier}`,
        patch: (shader) => {
          shader.uniforms.uTime = time;
          patch(shader);
          // Há quantos segundos o pedaço se soltou: o miolo em brasa esfria.
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAge;').replace(
            'vPieceSun = breakUp(transformed);',
            /* glsl */ `vPieceSun = breakUp(transformed);
            vAge = 0.0;
            for (int i = 0; i < ${RUINS}; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - getIndirectIndex(gl_DrawID)) < 0.5) vAge = uBreak[i].y;`,
          );
        },
      }),
    skin: {
      grain: 4.6,
      head: `uniform float uTime; varying float vAge; float later;\n${FIRE}`,
      paint: /* glsl */ `
        float hot = smoothstep(${COOL}, ${HOT}, sheet.b) * (1.0 - inner);
        float heat = clamp((sheet.b - ${HOT}) * ${(1 / (1 - HOT)).toFixed(4)}, 0.0, 1.0) * hot;
        tone = mix(tone, inner > 0.5 ? 0.05 : 0.04, max(hot, inner)) * (0.3 + 1.4 * m);
        // O pó ocre pousa nos patamares e sobe um pouco pelo pé.
        float foot = (1.0 - inner) * (1.0 - smoothstep(0.0, 0.45, vRockY + 0.7 * (m - 0.5)));
        float sandy = max(0.8 * smoothstep(0.55, 0.85, dust + 0.5 * (m - 0.5)), 0.5 * foot) * (1.0 - hot);
        diffuseColor.rgb = mix(tone * vColor.rgb * vec3(1.78, 1.24, 0.96), vec3(0.4, 0.185, 0.05) * (0.8 + 0.4 * m), sandy);
        sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun), foot * 0.85);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.8);
        // A lava desce, com pedaços de crosta escura boiando no fogo.
        vec2 run = vec2(vRockP.x * 0.3 + vRockP.z * 0.2, vRockP.y * 0.07 + uTime * 0.08);
        float crust = texture2D(uGrain, run * 0.5).z${tier > 0 ? ' + texture2D(uGrain, run + 0.37).z' : ' * 2.0'};
        crust = clamp(0.58 + 4.5 * (crust - 1.0), 0.0, 1.15);
        heat *= 0.95 + 0.05 * sin(uTime * 0.8 + vRockP.y * 0.4);
        totalEmissiveRadiance += fire(heat, vec3(tone), crust);
        // Fogo quase não devolve a luz do sol.
        diffuseColor.rgb *= 1.0 - 0.8 * smoothstep(0.5, 0.7, heat);
        // Os portais depois do próximo perdem o sol e ganham a cor do ar: vistos pelo vão, não se confundem com a borda dele.
        later = 0.62 * smoothstep(uNext + 4.0, uNext + 48.0, vViewPosition.z);
        sun *= 1.0 - later;
        // Recém-partida, a pedra está em brasa por dentro: manchas vivas entre outras já escuras, que se apagam enquanto ela cai.
        if (inner > 0.5) {
          float core = texture2D(uGrain, vRockP.xy * 0.1 + vRockP.z * 0.07).z;
          float live = clamp(0.5 + 1.3 * (m - 0.5) + 4.5 * (core - 0.5), 0.0, 1.0);
          totalEmissiveRadiance += ember(0.9 * live * live * exp(-1.5 * vAge));
        }`,
      shade: 'reflectedLight.indirectDiffuse = mix((reflectedLight.indirectDiffuse + diffuseColor.rgb * vec3(0.34, 0.17, 0.07)) * rockBounce, vec3(0.3, 0.13, 0.05), later);',
    },
  });
