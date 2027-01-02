import type { Texture, WebGLProgramParametersWithUniforms } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Tier } from '../../render/types';

/** Metros do meio do caminho até onde começam os lados do portal. */
export const SIDE = 5;
/** Formações desfeitas que podem estar à vista ao mesmo tempo. */
export const RUINS = 4;

/** Faz o shader de um portal saber há quantos segundos o pedaço se soltou: `vAge`, que a pele declara como `varying float`. Depois do `patch`. */
export function ageShader(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vAge;').replace(
    'vPieceSun = breakUp(transformed);',
    /* glsl */ `vPieceSun = breakUp(transformed);
    vAge = 0.0;
    for (int i = 0; i < ${RUINS}; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - getIndirectIndex(gl_DrawID)) < 0.5) vAge = uBreak[i].y;`,
  );
}

/** Desfaz a troca de canais que os scripts fazem para três planos sem parentesco sobreviverem ao JPEG (`planes`, em scripts/formacoes.py). */
export const PLANES = 'mat3(0.60035, -0.59761, 1.41667, 1.17862, -1.17323, -1.18628, 0.2289, 1.77083, -0.23038)';
export const OFFSET = 'vec3(-0.50394, 0.5, 0.5)';

const SUN = `vec3(${SUN_DIR.toArray().map((n) => n.toFixed(5)).join(', ')})`;

export interface RockMaps {
  /** Sol e sombra já assados, o mesmo para a peça espelhada e a raiz da claridade da pedra. */
  sheet: Texture;
  /** Pedra escaneada que se repete: RG = inclinação, B = claridade. Ou o atlas das faces dos blocos. */
  grain: Texture;
}

/** O que os portais contam ao shader em cada quadro. */
export interface RockUniforms {
  /** Metros da câmera até o próximo portal. */
  uNext: { value: number };
  /** Por formação desfeita: peça, segundos desde o golpe (negativo = nenhuma), nada e velocidade da nave. */
  uBreak: { value: unknown[] };
  /** Onde foi o golpe, nas medidas da peça. */
  uBlow: { value: unknown[] };
}

export interface Skin {
  /** Metros que o ladrilho de detalhe cobre. */
  grain?: number;
  /** Metros que o pé se abre em rampa ao encostar no chão. Se não disser, 0,5; na cantaria, nada. */
  flare?: number;
  /**
   * Pedra de cantaria, em vez do ladrilho: cada bloco é vestido com uma face escaneada, e estas são as colunas e as linhas
   * do atlas delas. `paint` a encontra em `face`, e o portal se parte bloco por bloco.
   */
  faces?: readonly [number, number];
  /**
   * GLSL que dá à pedra a cor do mundo, em `diffuseColor.rgb`. Tem à mão, e pode mudar: `tone` (claridade, de 0 a 0,2),
   * `sun` (sol que chega, de 0 a 1), `rockBounce` (quanto do céu e do chão alcança o ponto, de 0 a 1) e `rockN` (normal,
   * nos eixos do mundo). Só para ler: `m` (claridade do detalhe, de 0 a 1), `dust` (pó pousado, de 0 a 1), `vColor.rgb`
   * (tinta), `vRockP` (ponto da peça, em metros, com o meio do vão na origem), `vRockY` (metros acima do chão), `inner`
   * (1 nas faces que só aparecem quando a pedra se parte), `vPieceSun.w` (1 no pedaço que já se soltou) e `uNext` (metros
   * da câmera até o próximo portal).
   */
  paint: string;
  /**
   * GLSL que roda antes de `paint` e antes de a folha ser lida, com `m`, `inner` e `vRockY` à mão. Onde a poeira tapa as
   * frestas, ponha em `blur` quantos níveis da folha borrar, até 5: vale a luz média em volta.
   */
  before?: string;
  /** GLSL que fecha a luz que não vem do sol, já somada em `reflectedLight.indirectDiffuse`. */
  shade?: string;
  /** Uniformes e funções que `paint` usa. */
  head?: string;
}

/**
 * Pedra com a luz pronta. O sol nunca muda de lugar, então a sombra de cada fresta vem assada na folha, com mais nitidez
 * do que o mapa de sombra alcança. Este só traz a sombra de fora: da nave e das outras formações.
 * Serve a qualquer material com luz do three.js: chame dentro do `onBeforeCompile`.
 */
export function rockShader(shader: WebGLProgramParametersWithUniforms, tier: Tier, { sheet, grain }: RockMaps, uniforms: RockUniforms, gravity: number, skin: Skin): void {
  Object.assign(shader.uniforms, uniforms, { uSheet: { value: sheet }, uGrain: { value: grain } });
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      attribute vec2 sheetUv;
      ${skin.faces ? 'attribute vec2 faceUv; varying vec2 vFace;' : ''}
      varying vec3 vRockP; varying vec3 vRockN; varying vec3 vSheet; varying float vRockY; varying vec4 vPieceSun;`,
    )
    .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity)}`)
    // Por peça: claridade, altura da origem acima do chão e quanto o chão sobe para cada lado.
    .replace('#include <color_vertex>', 'vColor = color; vec4 place = getBatchingColor(getIndirectIndex(gl_DrawID)); vColor.rgb *= place.x;')
    .replace(
      '#include <begin_vertex>',
      /* glsl */ `#include <begin_vertex>
      float flip = step(1.5, sheetUv.x);
      vSheet = vec3(sheetUv.x - 2.0 * flip, sheetUv.y, flip);
      vRockN = normal;
      ${skin.faces ? 'vFace = vec2(faceUv.x, fract(faceUv.y * 2.0));' : ''}
      float arch = step(0.1, place.y);
      float above = position.y + place.y - dot(place.zw, max(vec2(0.0), vec2(position.x, -position.x) - ${SIDE.toFixed(1)}));
      // Nas pedras soltas o pó só cobre um dedo; no portal, sobe quase um metro.
      vRockY = above * mix(6.0, 1.0, arch);
      // O pé se abre em rampa ao encostar no chão.
      transformed += vec3(normal.x, 0.0, normal.z) * exp(-max(above, 0.0) * 3.5) * ${(skin.flare ?? (skin.faces ? 0 : 0.5)).toFixed(2)} * arch * step(0.0, vSheet.y);
      vRockP = transformed;
      vPieceSun = breakUp(transformed);`,
    )
    // A pedra não faz sombra em si mesma pelo mapa de sombra: essa já está na folha.
    .replace('#include <shadowmap_vertex>', `#ifdef USE_SHADOWMAP\nworldPosition.xyz += ${SUN} * ${skin.faces ? clearOf('vPieceSun.w') : '0.8'};\n#endif\n#include <shadowmap_vertex>`);
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      `#include <common>
      varying vec3 vRockP; varying vec3 vRockN; varying vec3 vSheet; varying float vRockY; varying vec4 vPieceSun;
      uniform sampler2D uSheet; uniform sampler2D uGrain; uniform float uNext;
      ${skin.faces ? 'varying vec2 vFace;' : ''}
      float rockBounce;
      ${skin.head ?? ''}`,
    )
    .replace('#include <color_fragment>', '')
    .replace('#include <normal_fragment_maps>', fragmentGlsl(tier, skin))
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${skin.shade ?? 'reflectedLight.indirectDiffuse *= rockBounce;'}`);
}

/**
 * Metros que um ponto de uma muralha anda para o sol antes de ler o mapa de sombra: até passar da malha `-sombra` dela, que vai
 * a 1,5 m do meio (`shade`, em scripts/terra-portal.py). `loose` diz se o pedaço já se soltou.
 */
export const clearOf = (loose: string) => `mix(max(0.8, (2.0 - position.z) / ${SUN_DIR.z.toFixed(4)}), 0.8, ${loose})`;

/**
 * O voo dos pedaços, calculado na placa de vídeo a partir do tempo desde o golpe. `breakUp` move o ponto e devolve de onde
 * o sol vem para quem gira com o pedaço e, em w, se ele já se soltou. Serve também ao mapa de sombra.
 * `drag` é quanto o ar freia, por segundo, o que é leve: em vez de cair em parábola, perde logo o impulso e desce rodopiando.
 * Nesse caso w vai de 0 a 1 enquanto o pedaço se desfaz, mais depressa no caminho da nave.
 */
export const breakGlsl = (gravity: number, drag = 0) => /* glsl */ `
attribute vec4 piece;
uniform vec4 uBreak[${RUINS}]; uniform vec3 uBlow[${RUINS}];
vec4 breakUp(inout vec3 p) {
  vec4 sun = vec4(${SUN}, 0.0);
  if (piece.w < 0.0) return sun;
  float id = getIndirectIndex(gl_DrawID);
  vec4 place = getBatchingColor(id);
  float ground = dot(place.zw, max(vec2(0.0), vec2(piece.x, -piece.x) - ${SIDE.toFixed(1)})) - place.y;
  for (int i = 0; i < ${RUINS}; i++) {
    if (uBreak[i].y < 0.0 || abs(uBreak[i].x - id) > 0.5) continue;
    const float G = ${gravity.toFixed(3)};
    vec3 luck = fract(piece.w * vec3(17.0, 53.0, 91.0));
    vec3 away = piece.xyz - uBlow[i];
    float far = length(away);
    // A trinca corre a partir do golpe; quem está longe ainda espera o apoio ruir.
    float t = uBreak[i].y - far * 0.012 - 0.35 * luck.x * smoothstep(5.0, 14.0, far);
    if (t <= 0.0) continue;
    float close = exp(-far * far * 0.02);
    // No caminho da nave os pedaços saem de lado, depressa: ela e a câmera passam por ali em menos de meio segundo.
    vec2 side = piece.xy - vec2(0.0, uBlow[i].y) + (luck.xy - 0.5) * 1.5;
    float lane = 1.0 - smoothstep(3.0, 9.0, length(side));
    vec3 v = away / max(far, 0.5) * (1.5 + 7.0 * close) + (luck - 0.5) * vec3(4.0, 5.0, 4.0);
    v.xy += normalize(side) * 15.0 * lane;
    v.y += 1.5 * close;
    v.z -= uBreak[i].w * (0.2 + 0.5 * luck.z) * max(close, lane);
    float drop = piece.y - ground - ${drag ? '0.05' : '0.4'};
    ${
      drag
        ? /* glsl */ `const float K = ${drag.toFixed(3)};
    float fly = min(t, drop > 0.0 ? max(0.0, (drop + v.y / K) * K / G + 1.0 / K) : 0.0);
    float eased = (1.0 - exp(-K * fly)) / K;
    float turn = (2.0 + 6.0 * luck.y) * fly;
    vec3 flown = v * eased - vec3(0.0, G / K * (fly - eased), 0.0);
    flown.xz += sin(fly * (4.0 + 3.0 * luck.yx) + luck.xy * 6.0) * 0.25 * min(1.0, fly * 2.0);`
        : /* glsl */ `float fall = drop > 0.0 ? (v.y + sqrt(v.y * v.y + 2.0 * G * drop)) / G : 0.0;
    float fly = min(t, fall);
    // No chão, escorrega um pouco e para.
    float slide = 0.25 * (1.0 - exp(-4.0 * (t - fly)));
    float turn = (0.6 + 3.4 * luck.y * luck.y + 3.0 * close) * (fly + slide) * step(0.001, drop);
    vec3 flown = v * fly - vec3(0.0, 0.5 * G * fly * fly, 0.0) + vec3(v.x, 0.0, v.z) * slide;`
    }
    vec3 axis = normalize(luck.zxy - 0.5 + 0.02);
    float c = cos(turn), s = sin(turn);
    vec3 q = p - piece.xyz;
    p = piece.xyz + q * c + cross(axis, q) * s + axis * dot(axis, q) * (1.0 - c) + flown;
    sun.xyz = sun.xyz * c - cross(axis, sun.xyz) * s + axis * dot(axis, sun.xyz) * (1.0 - c);
    sun.w = clamp(${drag ? 't * (1.3 + 7.0 * lane)' : 'turn * 4.0'}, 0.0, 1.0);
  }
  return sun;
}
`;

/** Ladrilho projetado pelos três lados; no nível 0, só pelo que mais conta. */
const grainGlsl = (tier: Tier) =>
  tier === 0
    ? /* glsl */ `
  vec3 a = abs(facing);
  vec3 g; float m;
  if (a.z > max(a.x, a.y)) { vec3 t = texture2D(uGrain, p.xy).xyz; g = vec3(t.xy * 2.0 - 1.0, 0.0); m = t.z; }
  else if (a.x > a.y) { vec3 t = texture2D(uGrain, p.zy).xyz; g = vec3(0.0, t.yx * 2.0 - 1.0); m = t.z; }
  else { vec3 t = texture2D(uGrain, p.xz).xyz; g = vec3(t.x * 2.0 - 1.0, 0.0, t.y * 2.0 - 1.0); m = t.z; }`
    : /* glsl */ `
  vec3 w = pow(abs(facing), vec3(5.0));
  w /= w.x + w.y + w.z;
  vec3 tx = texture2D(uGrain, p.zy).xyz, ty = texture2D(uGrain, p.xz).xyz, tz = texture2D(uGrain, p.xy).xyz;
  vec3 g = vec3(0.0, tx.yx * 2.0 - 1.0) * w.x + vec3(ty.x * 2.0 - 1.0, 0.0, ty.y * 2.0 - 1.0) * w.y + vec3(tz.xy * 2.0 - 1.0, 0.0) * w.z;
  float m = tx.z * w.x + ty.z * w.y + tz.z * w.z;`;

const fragmentGlsl = (tier: Tier, skin: Skin) => /* glsl */ `
{
  float inner = step(vSheet.y, -0.001);
  // O lado do próprio triângulo pesa mais que a normal alisada: no degrau, o ladrilho não estica.
  // Nas faces de dentro dos pedaços, que são planas, só ele conta.
  vec3 facing = normalize(cross(dFdx(vRockP), dFdy(vRockP)));
  vec3 rockN = inner > 0.5 ? facing : normalize(vRockN);
  facing = 1.5 * facing + rockN;
  ${skin.faces ? 'vec3 face = texture2D(uGrain, vFace).rgb, g = vec3(0.0); float m = 0.5;' : `vec3 p = vRockP * ${(1 / skin.grain!).toFixed(5)};\n${grainGlsl(tier)}`}
  float blur = 0.0;
  ${skin.before ?? ''}
  // De perto, um ponto da folha cobre muitos da tela: o relevo do ladrilho entorta a passagem de um ao outro
  // e a borda da sombra sai quebrada, em vez de um borrão. Debaixo da poeira, não.
  float crisp = 1.0 - blur / 5.0;
  vec2 size = vec2(textureSize(uSheet, 0));
  vec2 at = vSheet.xy * size;
  float zoom = max(1.0, 1.0 / max(length(dFdx(at)), length(dFdy(at))));
  at += clamp((g.xy + g.zx) * 1.4, -0.8, 0.8) * (1.0 - 1.0 / zoom) * crisp;
  vec3 sheet = ${PLANES} * texture2D(uSheet, at / size, blur).rgb + ${OFFSET};
  float light = mix(sheet.r, sheet.g, vSheet.z);
  // Até 0,22 é sombra, com a luz espalhada que chega ali; de 0,28 em diante, sol direto. No limite, os furos escurecem primeiro.
  float sun = smoothstep(0.26, 0.36, light + 0.25 * (m - 0.5) * crisp) * max(0.0, light - 0.28) / 0.72;
  rockBounce = clamp(light / 0.22, 0.0, 1.0);
  float tone = sheet.b * sheet.b * 0.2;
  float dust = vColor.a * (1.0 - inner);
  // Solto, o pedaço gira e a luz assada não vale mais: passa a ser a da face.
  sun = mix(sun, max(0.0, dot(rockN, vPieceSun.xyz)), vPieceSun.w);
  if (inner > 0.5) { tone = 0.075; rockBounce = 0.7; }
  sun = max(0.0, sun - dot(g, vPieceSun.xyz) * (1.7 - 0.9 * dust) * smoothstep(0.0, 0.3, sun));
  ${skin.paint}
  // Entorta a normal só o bastante para ela receber do sol exatamente o que foi assado.
  vec3 N = normalize(mat3(viewMatrix) * rockN);
  vec3 L = mat3(viewMatrix) * ${SUN};
  normal = N + L * (sun - dot(N, L));
}
`;
