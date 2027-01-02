import { Color, ShaderMaterial } from 'three';
import type { Gem } from './gems';
import { MIRROR_GLSL, mirror } from './mirror';
import type { Tier } from './types';

export interface Glass {
  gem: Gem;
  /** O que o vidro engole de cada cor, por metro. */
  drink: Color;
  /** A luz do sol que fica presa dentro dele. */
  milk: Color;
  /** Traz o ponto de interrogação gravado dentro. */
  asks: boolean;
}

/**
 * Vidro lapidado. O olhar entra pela faceta, quica nas paredes de dentro e a cada uma delas sai um pouco para o mundo:
 * é a conta da luz numa pedra de verdade, só que contra uma lista curta de planos, sem cópia da tela.
 */
export function glassMaterial(tier: Tier, { gem, drink, milk, asks }: Glass): ShaderMaterial {
  return new ShaderMaterial({
    defines: { STEPS: [4, 7, 10][tier], TAPS: [1, 2, 4][tier], CUTS: gem.cuts.length, TWIN: `${gem.twin}`, ...(asks && { ASKS: '' }) },
    uniforms: { ...mirror, uCut: { value: gem.cuts }, uDrink: { value: drink }, uMilk: { value: milk } },
    vertexShader: ITEM_VERTEX,
    fragmentShader: FRAGMENT,
  });
}

/** Leva para o shader a peça em metros, o olho visto dela e o giro dela no mundo. */
export const ITEM_VERTEX = /* glsl */ `
attribute float aGlow;
varying vec3 vP, vN;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
#ifdef STAR
  attribute float aKind;
  varying float vKind;
#endif
void main() {
  float size = length(instanceMatrix[0].xyz);
  vP = position;
  vTurn = mat3(instanceMatrix) / size;
  vEye = (cameraPosition - instanceMatrix[3].xyz) * vTurn / size;
  vGlow = aGlow;
  vN = normal;
  #ifdef STAR
    vKind = aKind;
  #endif
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec4 uCut[CUTS];
uniform vec3 uDrink, uMilk;
varying vec3 vP, vN;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
${MIRROR_GLSL}
// Cristal de chumbo: devolve muito mais luz que vidro de janela.
const float IOR = 1.72, FACE = 0.07;

// O sol num reflexo: um miolo que estoura em branco e um clarão curto em volta.
vec3 sun(vec3 w) {
  float s = max(dot(w, SUN), 0.0);
  return uSun * (3.0 * pow(s, 60.0) + 60.0 * pow(s, 700.0));
}

// O que o raio que sai na direção d traz de volta: o mundo, tinto pelo vidro, e o sol, tão forte que mal se tinge.
vec3 sees(vec3 d, vec3 through, float lod) {
  vec3 w = vTurn * d;
  return through * (around(w, lod) * 1.5 + studio(w, lod * 0.05) * 0.8 + uSun * 0.5 * pow(max(dot(w, SUN), 0.0), 4.0)) + sqrt(through) * sun(w);
}

#ifdef ASKS
// Distância até o traço de um ponto de interrogação de 62 cm.
float question(vec2 p) {
  p.y -= 0.12;
  float hook = p.x < 0.0 && p.y < 0.0 ? min(length(p + vec2(0.13, 0.0)), length(p + vec2(0.0, 0.13))) : abs(length(p) - 0.13);
  float stem = length(vec2(p.x, max(abs(p.y + 0.165) - 0.035, 0.0)));
  return min(min(hook, stem) - 0.048, length(p + vec2(0.0, 0.345)) - 0.06);
}
#endif

vec3 gem(vec3 at, float lod) {
  // A conta toda acontece na metade da direita; side diz em qual das duas o raio está de verdade.
  vec3 side = vec3(TWIN && at.x < 0.0 ? -1.0 : 1.0, 1.0, 1.0), view = normalize(at - vEye);
  // Faceta polida à mão é um pouco abaulada: o que se vê nela escorrega em degradê, em vez de acender inteiro.
  vec3 round = normalize(at * vec3(1.0, 1.0, 2.5)), shine = normalize(mix(vN, round, 0.3)), n = normalize(mix(vN, round, 0.14)) * side;
  float skin = FACE + 0.5 * fresnel(-dot(view, shine));
  vec3 away = vTurn * reflect(view, shine);
  vec3 light = skin * (around(away, lod) + studio(away, lod * 0.05)) + sqrt(skin) * sun(away);
  vec3 through = vec3(1.0 - skin), p = at * side, d = refract(view * side, n, 1.0 / IOR);
  #ifdef ASKS
    // O ponto de interrogação é jateado dentro da pedra, logo abaixo da mesa: branco e fosco, aceso pelo sol. Em volta dele o
    // vidro escurece, e as facetas que passam por trás não o embaralham.
    float s = (0.03 - p.z) / d.z;
    vec2 q = p.xy + d.xy * s, e = vec2(0.006, 0.0);
    float far = s > 0.0 ? question(q) : 1.0;
    if (far < 0.0) {
      vec2 slope = vec2(question(q + e) - far, question(q + e.yx) - far) * smoothstep(-0.05, 0.0, far) / e.x;
      vec3 bump = vTurn * normalize(vec3(slope, 1.0));
      return light + through * exp(-uDrink * s) * ((uHorizon + uGround) * 0.4 + uSun * (0.3 + 1.5 * max(dot(bump, SUN), 0.0)));
    }
    through *= mix(0.3, 1.0, smoothstep(0.0, 0.1, far));
  #endif
  for (int i = 0; i < STEPS; i++) {
    float t = 9.0;
    vec3 wall = n;
    for (int k = 0; k < CUTS; k++) {
      float s = dot(uCut[k].xyz, d), x = (uCut[k].w - dot(uCut[k].xyz, p)) / max(s, 1e-4);
      if (s > 1e-4 && x < t) { t = x; wall = uCut[k].xyz; }
    }
    // A emenda entre as metades não é parede: o raio passa, e a conta segue no espelho.
    float seam = TWIN && d.x < -1e-5 ? -p.x / d.x : 9.0, len = max(min(t, seam), 0.0);
    light += through * (1.0 - exp(-len)) * uSun * uMilk;
    through *= exp(-uDrink * len);
    p += d * len;
    if (seam < t) {
      p.x = 0.0;
      d.x = -d.x;
      side.x = -side.x;
      continue;
    }
    float c = dot(d, wall), k2 = 1.0 - IOR * IOR * (1.0 - c * c);
    if (k2 > 0.0) {
      float keep = FACE + (1.0 - FACE) * fresnel(sqrt(k2));
      light += sees((IOR * d + (sqrt(k2) - IOR * c) * wall) * side, through * (1.0 - keep), lod);
      through *= keep;
    }
    d = reflect(d, wall);
  }
  return light + through * (uHorizon + uGround) * 0.3;
}

void main() {
  vec3 dx = dFdx(vP), dy = dFdy(vP), color = vec3(0.0);
  float lod = clamp(log2(length(abs(dx) + abs(dy)) * 90.0), 0.0, 4.0);
  // Mais de um olhar por ponto da tela: as facetas de dentro não fazem degraus.
  for (int i = 0; i < TAPS; i++) {
    vec2 o = vec2((float(i) + 0.5) / float(TAPS), fract(float(i) * 0.618 + 0.5 / float(TAPS))) - 0.5;
    color += gem(vP + dx * o.x + dy * o.y, lod) / float(TAPS);
  }
  // Pega pela nave, a pedra acende na própria cor até virar luz.
  color += 6.0 * vGlow * vGlow * exp(-uDrink * 0.45) * (0.3 + color);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
