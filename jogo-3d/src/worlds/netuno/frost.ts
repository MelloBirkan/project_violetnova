import { DoubleSide, MeshLambertMaterial, type Color, type Material, type Texture } from 'three';
import { softSun } from '../../render/stage';
import type { Tier } from '../../render/types';
import { breakGlsl, type RockUniforms } from '../kit/rock';
import type { Air } from '../kit/sky';

/** Quanto o ar freia um caco de geada, por segundo. */
const DRAG = 3.2;

/**
 * Samambaias de geada. A cor dos vértices diz o que chega ao tufo, calculado junto com a luz do portal: R = sol, G = sol na
 * peça espelhada, B = quanto do céu ele vê; A = 1 no tufo rosado, que é um só. Gelo fino espalha luz para todo lado, então
 * o cartão não tem lado claro e escuro: acende inteiro, mais na ponta dos ramos.
 */
export function frost(tier: Tier, photo: Texture, uniforms: RockUniforms, gravity: number, air: Air, horizon: Color): Material {
  const { width } = photo.image as { width: number };
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, alphaTest: 0.4, alphaToCoverage: tier > 0 });
  material.onBeforeCompile = (shader) => {
    softSun(shader);
    Object.assign(shader.uniforms, uniforms, { uPhoto: { value: photo }, uGlow: { value: horizon } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 sheetUv; varying vec2 vPhoto; varying float vGone;')
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity, DRAG)}`)
      .replace(
        '#include <color_vertex>',
        /* glsl */ `
        float flip = step(1.5, sheetUv.x);
        vPhoto = vec2(sheetUv.x - 2.0 * flip, sheetUv.y);
        vColor = vec4(mix(color.r, color.g, flip), color.gba);`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        vec4 spun = breakUp(transformed);
        // O tufo vira pó de uma vez; o caco avulso só existe depois disso.
        vGone = piece.w < 1.0 ? min(1.0, spun.w * 3.0) : 0.0;
        if (piece.w >= 1.0 && spun.w <= 0.0) transformed = vec3(0.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uPhoto; uniform vec3 uGlow; uniform float uNext; varying vec2 vPhoto; varying float vGone;')
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec4 ice = texture2D(uPhoto, vPhoto);
        // Longe, a média dos pontos comeria os ramos finos: o recorte engorda junto com o tamanho deles.
        vec2 wide = fwidth(vPhoto) * vec2(${width.toFixed(1)}, ${(width / 2).toFixed(1)});
        diffuseColor.a = ice.a * (1.0 + 0.3 * max(0.0, log2(max(wide.x, wide.y)))) * step(vGone, 0.3 + 0.7 * ice.g);
        // Rente ao mar o tufo rareia até sumir, como o gelo em que nasceu.
        diffuseColor.a *= smoothstep(0.2, 2.2, cameraPosition.y - (vViewPosition * mat3(viewMatrix)).y);`,
      )
      .replace('#include <color_fragment>', '')
      .replace('#include <lights_fragment_begin>', '')
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '')
      .replace(
        /vec3 outgoingLight = [^;]+;/,
        /* glsl */ `
        float tip = ice.g * ice.g * ice.g;
        vec3 white = mix(vec3(0.8, 0.9, 1.0), vec3(1.0, 0.5, 0.72), vColor.a);
        // No pé do ramo o que se vê é o azul do gelo através dele; só a ponta, onde o cristal é fino, chega a branca.
        vec3 outgoingLight = white * tip * (vec3(0.7, 0.8, 0.92) * vColor.r + (vec3(0.03, 0.055, 0.1) + uGlow * 0.3) * vColor.b) + vec3(0.012, 0.05, 0.085) * (1.0 - ice.g) * (0.3 + vColor.b);
        outgoingLight = mix(outgoingLight, vec3(0.095, 0.19, 0.37), 0.75 * smoothstep(uNext + 4.0, uNext + 46.0, vViewPosition.z));`,
      );
    air.apply(shader, 4);
  };
  material.customProgramCacheKey = () => `geada|${tier}`;
  return material;
}
