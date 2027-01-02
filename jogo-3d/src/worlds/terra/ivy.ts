import { DoubleSide, MeshLambertMaterial, type Material, type Texture } from 'three';
import { softSun, SUN_DIR } from '../../render/stage';
import type { Tier } from '../../render/types';
import { breakGlsl, clearOf, type RockUniforms } from '../kit/rock';
import type { Air } from '../kit/sky';

/** Quanto o ar freia uma folha, por segundo: com a gravidade daqui, ela desce a uns 2 m/s. */
const DRAG = 4.5;

const SUN = `vec3(${SUN_DIR.toArray().map((n) => n.toFixed(5)).join(', ')})`;

/**
 * GLSL: quanto a muralha já passou da próxima. Dali em diante ela é mais clara e lisa, como atrás de um pó dourado. Sem isso,
 * pela janela só se veria pedra igual à da frente, e o vão sumiria.
 */
export const BEYOND = '0.5 * smoothstep(uNext + 4.0, uNext + 54.0, vViewPosition.z)';

/**
 * Hera, flores e capim. Cada cartão é a foto de um ramo tirada com o sol do jogo, que nunca muda de lugar: a sombra de uma
 * folha na outra já está nela. De longe, um cartão é um pedaço do retrato da muralha inteira, e não tem ramo (`piece`
 * negativo). A cor dos vértices diz o que chega àquele ponto: R = sol, G = sol na peça espelhada, B = luz do céu, A = quanto
 * ele balança.
 */
export function ivy(tier: Tier, photo: Texture, uniforms: RockUniforms & { uTime: { value: number } }, gravity: number, air: Air): Material {
  const { width, height } = photo.image as { width: number; height: number };
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, alphaTest: 0.4, alphaToCoverage: tier > 0 });
  material.onBeforeCompile = (shader) => {
    softSun(shader);
    Object.assign(shader.uniforms, uniforms, { uPhoto: { value: photo } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sheetUv; uniform float uTime; varying vec2 vPhoto; varying vec3 vTint; varying float vGone;')
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity, DRAG)}`)
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
        float flip = step(1.5, sheetUv.x);
        vPhoto = vec2(sheetUv.x - 2.0 * flip, sheetUv.y);
        vColor = vec4(mix(color.r, color.g, flip), color.gba);
        // Cada ramo tem o seu viço: uns mais claros, uns mais amarelados. O par desta conta está em portrait, no script.
        vec2 spot = vec2(piece.x * (1.0 - 2.0 * flip), piece.y);
        vec2 luck = piece.w < 0.0 ? vec2(0.5) : abs(fract(vec2(dot(spot, vec2(1.7, 1.1)), dot(spot, vec2(0.8, -2.1)))) * 2.0 - 1.0);
        vTint = mix(vec3(0.92, 1.0, 0.95), vec3(1.12, 1.03, 0.85), luck.x) * (0.8 + 0.35 * luck.y) * getBatchingColor(getIndirectIndex(gl_DrawID)).x;`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        // O vento só mexe de lado: para cima ou para baixo a ponta entraria no vão.
        transformed.x += (sin(uTime * 1.3 + piece.x * 1.7 + position.y * 0.9) + 0.5 * sin(uTime * 3.1 + piece.x * 5.0)) * color.a * 0.05;
        vec4 spun = breakUp(transformed);
        // Girando, a folha pega mais ou menos sol; a avulsa só existe depois que o ramo dela se desfaz.
        vColor.r *= mix(1.0, 0.3 + 1.2 * abs(spun.z), step(0.001, spun.w));
        vGone = piece.w < 1.0 ? spun.w : 0.0;
        if (piece.w >= 1.0 && spun.w <= 0.0) transformed = vec3(0.0);`,
      )
      // A muralha já faz sombra na hera pela luz assada: o mapa de sombra só traz a de fora.
      .replace('#include <shadowmap_vertex>', `worldPosition.xyz += ${SUN} * ${clearOf('spun.w')};\n#include <shadowmap_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPhoto; uniform float uNext; varying vec2 vPhoto; varying vec3 vTint; varying float vGone;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        diffuseColor = texture2D(uPhoto, vPhoto);
        // O ramo se desfaz folha por folha, das escuras de dentro para as claras de fora.
        diffuseColor.a *= smoothstep(vGone - 0.1, vGone, min(0.9, 2.0 * sqrt(diffuseColor.g)));
        diffuseColor.rgb = mix(diffuseColor.rgb * vTint, vec3(0.09, 0.1, 0.055), 0.5 * ${BEYOND});
        // Longe, a média dos pontos comeria as folhas finas: o recorte engorda junto com o tamanho deles.
        vec2 wide = fwidth(vPhoto) * vec2(${width.toFixed(1)}, ${height.toFixed(1)});
        diffuseColor.a *= 1.0 + 0.25 * max(0.0, log2(max(wide.x, wide.y)));`,
      )
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        // Entorta a normal só o bastante para ela receber do sol exatamente o que foi assado.
        normal = mat3(viewMatrix) * vec3(0.0, 0.35, 0.94);
        vec3 L = mat3(viewMatrix) * ${SUN};
        normal += L * (vColor.r - dot(normal, L));`,
      )
      // A foto já traz o lado escuro de cada folha. À sombra não há lado escuro: a luz chega de toda parte, e até através dela.
      .replace(
        '#include <lights_fragment_end>',
        '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= vColor.b * 3.6;\nreflectedLight.indirectDiffuse += vec3(0.010, 0.015, 0.006) * vColor.b * (1.0 - vColor.r);',
      );
    air.apply(shader, 4);
  };
  material.customProgramCacheKey = () => `hera|${tier}`;
  return material;
}
