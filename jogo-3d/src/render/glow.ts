import { CustomBlending, OneFactor, OneMinusSrcAlphaFactor } from 'three';

/** Luz que cobre e soma ao mesmo tempo: no céu claro ela aparece pelo que tapa; no preto, pelo que acende. */
export const GLOW = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/**
 * Fim do shader de quem usa `GLOW`, a partir de `light` (a luz que sai) e `cover` (quanto do fundo ela tapa). Com a lente a
 * mistura acontece antes da curva de cor; direto na tela, depois dela. Ali entra a luz que, em cima de um cinza médio,
 * dá o mesmo resultado: o brilho não muda de um aparelho para o outro.
 */
export const GLOW_OUT = /* glsl */ `
  #ifdef TONE_MAPPING
    const vec3 GRAY = vec3(0.3);
    vec3 mixed = linearToOutputTexel(vec4(toneMapping(GRAY * (1.0 - cover) + light), 1.0)).rgb;
    cover = 1.0 - pow(1.0 - cover, 0.45);
    light = max(mixed - linearToOutputTexel(vec4(toneMapping(GRAY), 1.0)).rgb * (1.0 - cover), 0.0);
  #endif
  gl_FragColor = vec4(light, cover);
`;
