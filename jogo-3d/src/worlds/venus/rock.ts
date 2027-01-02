import { DoubleSide, type IUniform } from 'three';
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
    // Com 36 m entre eles, os cinco primeiros tapam os outros: do sexto em diante nada muda na tela.
    most: 5,
    past: 16,
    farShade: 20,
    lean: 'sombra',
    material: (patch) =>
      air.material({
        vertexColors: true,
        shadowSide: DoubleSide,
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
          )
            // Entulho e pó se juntam no pé em montes desiguais: a linha em que a rocha encontra o chão avança e recua.
            .replace(
              'vRockP = transformed;',
              /* glsl */ `float heap = 0.5 + 0.5 * sin(1.2 * position.x + 2.4 * sin(0.57 * position.x + 2.0) + 0.9 * position.z);
            transformed += vec3(normal.x, 0.0, normal.z) * exp(-max(above, 0.0) * 1.7) * 1.3 * heap * heap * arch * step(0.0, vSheet.y);
            vRockP = transformed;`,
            );
        },
      }),
    skin: {
      grain: 4.6,
      head: `uniform float uTime; varying float vAge; float later;\n${FIRE}`,
      paint: /* glsl */ `
        float hot = smoothstep(${COOL}, ${HOT}, sheet.b) * (1.0 - inner);
        float heat = clamp((sheet.b - ${HOT}) * ${(1 / (1 - HOT)).toFixed(4)}, 0.0, 1.0) * hot;
        // Por dentro o basalto é mais claro na beirada que no fundo, e a normal da parede, alisada e mordida pelo relevo, desfaz as
        // dobras dos triângulos.
        float deep = inner * clamp(-vSheet.y - 1.0, 0.0, 1.0);
        if (inner > 0.5) {
          rockN = normalize(0.12 * facing + vRockN - 0.9 * g);
          rockBounce = mix(0.95, 0.5, deep) * (0.5 + m);
        }
        tone = mix(tone, inner > 0.5 ? 0.055 - 0.02 * deep : 0.04, max(hot, inner)) * (0.3 + 1.4 * m);
        // Na sombra o relevo também aparece, pela luz que vem das nuvens: a cavidade não é um borrão liso.
        rockBounce *= mix(clamp(1.0 + 1.5 * (m - 0.5) - 0.9 * dot(g, vec3(-0.35, 0.8, 0.45)), 0.3, 1.9), 1.0, inner);
        // A barriga do arco passa rente à câmera, em pé: o chão quente a ilumina por baixo.
        float belly = (1.0 - inner) * (1.0 - vPieceSun.w) * smoothstep(0.3, 0.8, -vRockN.y) * smoothstep(1.5, 4.0, vRockY);
        // A menos de dois metros dela o ladrilho, de quase cinco, viraria um borrão: entra outro, mais miúdo.
        vec3 close = texture2D(uGrain, vRockP.xz * 0.73).xyz;
        g += 0.8 * belly * vec3(close.x * 2.0 - 1.0, 0.0, close.y * 2.0 - 1.0);
        m = mix(m, close.z, 0.55 * belly);
        rockBounce = mix(rockBounce, 4.0 * clamp(0.5 + 1.6 * (m - 0.5) + 1.1 * dot(g, vec3(0.3, 0.9, 0.5)), 0.08, 1.3), belly);
        // O pó ocre pousa nos patamares e se junta no pé em montes de altura desigual, com pedrinhas; no resto, basalto encontra basalto.
        vec2 along = vec2(vRockP.x + 0.7 * vRockP.z, vRockP.y);
        float heap = clamp(0.4 + 2.6 * (texture2D(uGrain, along * vec2(0.055, 0.03)).z - 0.5), 0.0, 1.0);
        float foot = (1.0 - inner) * (1.0 - smoothstep(-0.25, 0.3, vRockY - mix(-0.35, 0.5, heap) + 0.8 * (m - 0.5) - 0.4 * g.y));
        float pebble = smoothstep(0.58, 0.66, texture2D(uGrain, along * vec2(0.9, 1.3)).z);
        float sandy = max(0.8 * smoothstep(0.55, 0.85, dust + 0.5 * (m - 0.5)), foot * (0.55 - 0.45 * pebble)) * (1.0 - hot);
        diffuseColor.rgb = mix(tone * vColor.rgb * vec3(1.78, 1.24, 0.96), vec3(0.4, 0.185, 0.05) * (0.7 + 0.5 * m), sandy);
        sun = mix(sun, 0.4 * smoothstep(0.0, 0.2, sun), foot * 0.85);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.7);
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
        // Recém-partida, a pedra ainda arde lá no fundo: a brasa corre pelas fendas, some na beirada, que o ar já esfriou, e se apaga na queda.
        if (inner > 0.5) {
          float vein = smoothstep(0.4, 0.12, m) * deep;
          totalEmissiveRadiance += ember(0.55 * vein * exp(-2.5 * vAge));
        }`,
      shade: 'reflectedLight.indirectDiffuse = mix((reflectedLight.indirectDiffuse + diffuseColor.rgb * vec3(0.34, 0.17, 0.07)) * rockBounce, vec3(0.3, 0.13, 0.05), later);',
    },
  });
