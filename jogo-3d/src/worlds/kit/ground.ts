import type { Tier } from '../../render/types';

/** As texturas de luz guardam quanta luz chega, em relação ao chão liso, dividida por este número. O mesmo de scripts/terreno.py. */
export const TOP = 2.2;
/** Metros que cada textura cobre antes de se repetir. No aparelho fraco, crateras e grãos já vêm multiplicados numa só. */
const TILE = { crateras: 64, graos: 8, fraco: 32 };

/** Três luzes assadas, uma dentro da outra: o relevo inteiro, de `period` metros, as crateras e pedras, e os grãos. */
export const groundPars = (tier: Tier, period: number) => /* glsl */ `
uniform sampler2D uRelevo;
uniform sampler2D uCrateras;
${
  tier > 0
    ? /* glsl */ `
uniform sampler2D uCostura;
uniform sampler2D uGraos;
// O mesmo ladrilho com o começo trocado de mancha em mancha: a repetição some. Girar não pode: a luz já está assada.
vec2 tileStart(float i) { return fract(vec2(0.7548777, 0.5698403) * i); }
/** Dois ladrilhos de crateras vizinhos, o par e o ímpar. A mesma conta de scripts/terreno.py, que assou a costura em volta das crateras. */
float crateras() {
  vec2 w = vGround * ${((2 * Math.PI) / period).toFixed(7)};
  float k = 0.8 * (sin(3.0 * w.y + 1.3 * sin(5.0 * w.x)) + sin(2.0 * w.x + 1.3 * sin(6.0 * w.y)));
  float odd = smoothstep(0.1, 0.9, texture2D(uCostura, vGround / ${period.toFixed(1)} + 0.5).r);
  vec2 uv = vGround / ${TILE.crateras.toFixed(1)};
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  float a = odd < 1.0 ? textureGrad(uCrateras, uv + tileStart(2.0 * floor(k + 0.5)), dx, dy).r : 0.0;
  float b = odd > 0.0 ? textureGrad(uCrateras, uv + tileStart(2.0 * floor(k) + 1.0), dx, dy).r : 0.0;
  return mix(a, b, odd) * ${TOP.toFixed(1)};
}`
    : ''
}
${
  tier > 1
    ? /* glsl */ `
/** Nos grãos a troca pode cortar: a mancha mais escura entra primeiro e disfarça. */
float graos() {
  vec2 uv = vGround / ${TILE.graos.toFixed(1)};
  float k = 3.0 * (sin(vGround.x * 0.027 + sin(vGround.y * 0.059) * 1.3) - sin(vGround.y * 0.031 + sin(vGround.x * 0.067) * 1.3)) + sin(vGround.x * 0.21 + vGround.y * 0.17);
  float i = floor(k);
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  float a = textureGrad(uGraos, uv + tileStart(i), dx, dy).r;
  float b = textureGrad(uGraos, uv + tileStart(i + 1.0), dx, dy).r;
  return mix(a, b, smoothstep(0.3, 0.7, k - i - 0.4 * (a - b))) * ${TOP.toFixed(1)};
}`
    : ''
}
`;

/** No aparelho fraco, a sombra da nave e dos portões custa uma amostra, já filtrada pela placa, em vez de quatro. */
export const SHADOW = (tier: Tier) => `#include <shadowmap_pars_fragment>${tier > 0 ? '' : ONE_TAP}`;
const ONE_TAP = /* glsl */ `
// Os grãos do chão entortam a borda da sombra: sem isso, os pontos do mapa apareceriam como uma escadinha.
vec2 ragged = vec2(0.0);
#ifdef USE_SHADOWMAP
float oneTap(highp sampler2DShadow map, float bias, vec4 at) {
  vec2 uv = bendShadow(at.xy + ragged);
  if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0 || at.z > 1.0) return 1.0;
  return lit(map, uv, at.z + bias * sqrt(1.0 + at.x * at.x));
}
#define getShadow(map, size, strength, bias, radius, at) oneTap(map, bias, at)
#endif
`;

/** Deixa em `baked` a luz assada do ponto, em `relevo` só a dos morros e em `fine` só a do miúdo. */
export const groundLight = (tier: Tier, period: number) => /* glsl */ `
vec3 normal = normalize(mat3(viewMatrix) * vec3(-vSlope.x, 1.0, -vSlope.y));
vec3 nonPerturbedNormal = normal;
float relevo = texture2D(uRelevo, vGround / ${period.toFixed(1)} + 0.5).r * ${TOP.toFixed(1)};
float fine = ${[
  `texture2D(uCrateras, vGround / ${TILE.fraco.toFixed(1)}).r * ${TOP.toFixed(1)}`,
  `crateras() * texture2D(uGraos, vGround / ${TILE.graos.toFixed(1)}).r * ${TOP.toFixed(1)}`,
  'crateras() * graos()',
][tier]};
// Onde o sol chega rasante, a claridade se parte em grãos: a borda da sombra fica nítida e irregular.
float baked = relevo * fine * smoothstep(0.12, 0.3, relevo * (0.15 + 0.85 * fine));
${tier > 0 ? '' : 'ragged = vec2(0.007, -0.01) * (fine - 1.0);'}
`;

/** A ladeira que encara o sol não estoura: perto do branco, pedras e grãos perderiam o contraste. `flat`: a luz que sai do chão liso. */
export const shoulder = (flat: number) => `float shoulder(float light) { return 1.0 / (1.0 + 0.15 * max(0.0, light * ${(1 / flat).toFixed(3)} - 1.0)); }`;
