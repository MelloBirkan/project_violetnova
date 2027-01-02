import { DoubleSide } from 'three';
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
    // No Difícil, a 36 m um do outro, até 81 m nunca há um terceiro portal na malha fina, e do quinto em diante quase nada se vê deles.
    near: [80, 81, 110][tier],
    most: tier ? 5 : 4,
    gone: GONE,
    past: 16,
    lean: 'sombra',
    // A malha leve não tem as faces que ninguém vê do caminho: de perto, o sol passaria por elas e riscaria a sombra no chão.
    farShade: tier ? 14 : true,
    material: (patch) =>
      air.material({
        vertexColors: true,
        shadowSide: DoubleSide,
        key: `portal${tier}`,
        patch: (shader) => {
          patch(shader);
          // O vento junta areia no pé em montes desiguais: a linha em que a rocha encontra o chão avança e recua.
          shader.vertexShader = shader.vertexShader.replace(
            'vRockP = transformed;',
            /* glsl */ `float heap = 0.5 + 0.5 * sin(1.1 * position.x + 2.4 * sin(0.53 * position.x + 1.0) + 0.9 * position.z);
            transformed += vec3(normal.x, 0.0, normal.z) * exp(-max(above, 0.0) * 1.7) * 1.3 * heap * heap * arch * step(0.0, vSheet.y);
            vRockP = transformed;`,
          );
        },
      }),
    skin: {
      grain: 2.3,
      paint: /* glsl */ `
        // Arenito recém-partido: sem verniz, com as camadas à mostra. A normal da parede, alisada e mordida pelo relevo, desfaz as
        // dobras dos triângulos, e o fundo fica mais escuro que a beirada.
        if (inner > 0.5) {
          float deep = clamp(-vSheet.y - 1.0, 0.0, 1.0);
          float bed = texture2D(uGrain, vec2(0.05 * (vRockP.x + vRockP.z), 0.31 * vRockP.y + 0.02 * vRockP.x)).z;
          rockN = normalize(0.12 * facing + vRockN - 0.9 * g);
          m = clamp(m + 1.5 * (bed - 0.5), 0.0, 1.0);
          tone = mix(0.105, 0.07, deep) * (0.7 + 0.6 * bed);
          rockBounce = mix(0.95, 0.45, deep) * (0.5 + m);
        }
        // O verniz escurece a rocha e as camadas se separam pelo tom; o pó pousado tem a cor da areia.
        tone *= mix((0.55 + 0.9 * m) * (0.5 + 5.7 * tone), 0.75 + 0.5 * m, dust);
        diffuseColor.rgb = tone * vColor.rgb * mix(vec3(1.7, 0.78, 0.55), vec3(2.8, 1.16, 0.72), dust);
        // Na sombra o relevo também aparece, pela luz que vem do céu: a cavidade não é um borrão liso.
        rockBounce *= clamp(1.0 + 1.5 * (m - 0.5) - 0.9 * dot(g, vec3(-0.35, 0.8, 0.45)), 0.3, 1.9);
        // A barriga do arco passa rente à câmera, em pé: o chão claro a ilumina por baixo.
        float belly = (1.0 - inner) * (1.0 - vPieceSun.w) * smoothstep(0.3, 0.8, -vRockN.y) * smoothstep(1.5, 4.0, vRockY);
        rockBounce = mix(rockBounce, 8.0 * clamp(0.5 + 1.8 * (m - 0.5) + 1.1 * dot(g, vec3(0.3, 0.9, 0.5)), 0.08, 1.3), belly);
        // Luz de areia em rocha vermelha daria um vermelho de brasa.
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.78, 1.15, 1.3), belly);
        // No pé, a areia que o vento juntou: montes de altura desigual, com pedrinhas, e trechos em que a rocha entra direto no
        // chão. O que estava enterrado é rocha: aparece quando o bloco voa.
        vec2 along = vec2(vRockP.x + 0.7 * vRockP.z, vRockP.y);
        float heap = clamp(0.5 + 2.6 * (texture2D(uGrain, along * vec2(0.055, 0.03)).z - 0.5), 0.0, 1.0);
        float edge = vRockY - mix(-0.4, 1.0, heap * heap) + 0.9 * (m - 0.5) - 0.5 * g.y;
        float foot = (1.0 - inner) * smoothstep(-1.6, -0.6, vRockY) * (1.0 - smoothstep(-0.15, 0.2, edge));
        float pebble = smoothstep(0.58, 0.66, texture2D(uGrain, along * vec2(0.9, 1.3)).z) * smoothstep(0.1, 0.6, heap);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${SAND.toArray().map((v) => v.toFixed(4))}) * (0.72 + 0.4 * m) * (1.0 - 0.6 * pebble), foot);
        sun = mix(sun, 0.4 * smoothstep(0.0, 0.2, sun) * (1.0 - 0.3 * pebble), foot * 0.85);
        rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.7);
        // Os portais depois do próximo clareiam antes do que o ar mandaria: o vão que importa salta à vista.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.18, 0.13), 0.22 * smoothstep(18.0, 44.0, vViewPosition.z - uNext));`,
      shade: 'reflectedLight.indirectDiffuse *= 0.4 + 1.0 * rockBounce;',
    },
  });
