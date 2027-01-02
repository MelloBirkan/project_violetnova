import { CustomBlending, OneFactor, OneMinusSrcAlphaFactor } from 'three';

/** Luz que cobre e soma ao mesmo tempo: no céu claro ela aparece pelo que tapa; no preto, pelo que acende. */
export const GLOW = { transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/**
 * Fim do shader de quem usa `GLOW`, a partir de `light` (a luz que sai) e `cover` (quanto do fundo ela tapa). Com a lente a
 * mistura acontece antes da curva de cor; direto na tela, depois dela. Ali entram a luz e a cobertura que dão o mesmo
 * resultado em cima do preto e em cima de um cinza médio: o brilho não muda de um aparelho para o outro, e luz forte apaga a
 * cor do que está atrás, em vez de se misturar com ela.
 */
export const GLOW_OUT = /* glsl */ `
  #ifdef TONE_MAPPING
    const vec3 GRAY = vec3(0.3);
    vec3 alone = linearToOutputTexel(vec4(toneMapping(light), 1.0)).rgb;
    vec3 over = linearToOutputTexel(vec4(toneMapping(GRAY * (1.0 - cover) + light), 1.0)).rgb - alone;
    cover = 1.0 - dot(over, vec3(1.0 / 3.0)) / linearToOutputTexel(vec4(toneMapping(GRAY), 1.0)).g;
    light = alone;
  #endif
  gl_FragColor = vec4(light, cover);
`;
