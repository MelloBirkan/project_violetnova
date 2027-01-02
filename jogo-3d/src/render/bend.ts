import type { Material, WebGLProgramParametersWithUniforms } from 'three';

/** 1 onde não há ar (Lua e Mercúrio) e 0 nos outros mundos, em que o ar já esconde o que está longe. */
export const BEND = { value: 1 };

/**
 * Sem ar, nada some na névoa. Para os objetos não aparecerem do nada, o chão se curva
 * e eles sobem por trás do horizonte. Só o desenho é curvado; a física e as sombras não.
 */
const BEND_GLSL = /* glsl */ `
float bendDist = length(mvPosition.xz);
float bendExtra = max(0.0, bendDist - 300.0);
mvPosition.xyz -= uBend * (bendDist * bendDist / 16000.0 + bendExtra * bendExtra * 0.0025) * viewMatrix[1].xyz;
gl_Position = projectionMatrix * mvPosition;
`;

/** Quanto um ponto a `d` metros da câmera desce na tela por causa da curvatura, em metros. É a mesma conta do shader. */
export const bendDrop = (d: number): number => BEND.value * ((d * d) / 16000 + Math.max(0, d - 300) ** 2 * 0.0025);

/** Acrescenta a curvatura do horizonte a qualquer material do mundo. */
export function bendShader(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.uBend = BEND;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uBend;')
    .replace('#include <project_vertex>', `#include <project_vertex>\n${BEND_GLSL}`);
}

export function bendMaterial<M extends Material>(material: M, key = 'bend'): M {
  material.onBeforeCompile = bendShader;
  material.customProgramCacheKey = () => key;
  return material;
}
