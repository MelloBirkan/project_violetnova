import { Color, ShaderMaterial, Vector4 } from 'three';
import { CUTS, type Gem } from './gems';
import { MIRROR_GLSL, mirror } from './mirror';
import type { Tier } from './types';

export interface Glass {
  gem: Gem;
  /** O que o vidro engole de cada cor, por metro. */
  drink: Color;
  /** Luz presa no miolo. */
  core: Color;
  /** Luz nas quinas de dentro. */
  wire: Color;
  /** Traz o ponto de interrogação aceso dentro. */
  asks: boolean;
}

/**
 * Vidro lapidado. O olhar entra pela faceta, quica nas paredes de dentro e a cada uma delas sai um pouco para o mundo:
 * é a conta da luz numa pedra de verdade, só que contra uma lista curta de planos, sem textura de relevo nem cópia da tela.
 */
export function glassMaterial(tier: Tier, { gem, drink, core, wire, asks }: Glass): ShaderMaterial {
  return new ShaderMaterial({
    defines: { STEPS: [3, 5, 7][tier], CUTS },
    uniforms: {
      ...mirror,
      uCut: { value: [...gem.cuts, ...Array.from({ length: CUTS - gem.cuts.length }, () => new Vector4())] },
      uCuts: { value: gem.cuts.length },
      uFold: { value: gem.fold },
      uDrink: { value: drink },
      uCore: { value: core },
      uWire: { value: wire },
      uAsks: { value: asks ? 1 : 0 },
    },
    vertexShader: ITEM_VERTEX,
    fragmentShader: FRAGMENT,
  });
}

/** Leva para o shader a peça em metros, o olho visto dela e o giro dela no mundo. */
export const ITEM_VERTEX = /* glsl */ `
attribute float aGlow;
varying vec3 vP;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
#ifdef STAR
  attribute float aKind;
  varying vec3 vN;
  flat varying float vKind;
#endif
void main() {
  float size = length(instanceMatrix[0].xyz);
  vP = position;
  vTurn = mat3(instanceMatrix) / size;
  vEye = (cameraPosition - instanceMatrix[3].xyz) * vTurn / size;
  vGlow = aGlow;
  #ifdef STAR
    vN = normal;
    vKind = aKind;
  #endif
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec4 uCut[CUTS];
uniform int uCuts;
uniform vec3 uFold, uDrink, uCore, uWire;
uniform float uAsks;
varying vec3 vP;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
${MIRROR_GLSL}
const float IOR = 1.52;

// Distância até o traço de um ponto de interrogação de 60 cm.
float question(vec2 p) {
  p.y -= 0.12;
  float hook = p.x < 0.0 && p.y < 0.0 ? min(length(p + vec2(0.125, 0.0)), length(p + vec2(0.0, 0.125))) : abs(length(p) - 0.125);
  float stem = length(vec2(p.x, max(abs(p.y + 0.165) - 0.04, 0.0)));
  return min(min(hook, stem) - 0.036, length(p + vec2(0.0, 0.335)) - 0.05);
}

void main() {
  vec3 view = normalize(vP - vEye);
  vec3 side = mix(vec3(1.0), sign(vP), uFold), p = vP * side, v = view * side;

  // A faceta que o olhar toca e a vizinha mais perto dela.
  float near = 9.0, next = 9.0;
  vec3 n, m;
  for (int i = 0; i < uCuts; i++) {
    float e = uCut[i].w - dot(uCut[i].xyz, p);
    if (e < near) { next = near; m = n; near = e; n = uCut[i].xyz; }
    else if (e < next) { next = e; m = uCut[i].xyz; }
  }
  // Nas emendas do espelho, a vizinha é a própria faceta do outro lado.
  for (int a = 0; a < 3; a++) if (uFold[a] > 0.5 && n[a] > 0.02) {
    float e = near + 2.0 * n[a] * p[a];
    if (e < next) { next = e; m = n; m[a] = -n[a]; }
  }
  float pixel = length(fwidth(vP));
  // Quina polida: um fio arredondado entre as duas facetas, nunca mais fino que um ponto da tela.
  float gap = (next - near) / length(n - m), wide = max(0.012, pixel);
  vec3 bevel = normalize(n + m * smoothstep(wide, 0.0, gap));

  // Por dentro.
  float lod = clamp(log2(pixel * 90.0), 0.0, 4.0);
  vec3 d = refract(v, n, 1.0 / IOR), through = vec3(1.0), light = vec3(0.0), from = side;
  for (int i = 0; i < STEPS; i++) {
    float t = 9.0, t2 = 9.0;
    vec3 wall;
    for (int k = 0; k < uCuts; k++) {
      float s = dot(uCut[k].xyz, d);
      if (s > 1e-4) {
        float x = (uCut[k].w - dot(uCut[k].xyz, p)) / s;
        if (x < t) { t2 = t; t = x; wall = uCut[k].xyz; }
        else t2 = min(t2, x);
      }
    }
    vec3 gates = mix(vec3(9.0), -p / min(d, vec3(-1e-5)), uFold * step(d, vec3(-1e-5)));
    float gate = min(gates.x, min(gates.y, gates.z)), len = max(min(t, gate), 0.0);
    // Luz presa: um miolo aceso, somado ao longo do trecho. Brilha mais do lado oposto ao sol, onde o vidro junta a luz dele.
    float b = -dot(p, d), k = sqrt(max(dot(p, p) - b * b, 0.0) + 0.02);
    float lit = (atan((len - b) / k) + atan(b / k)) / k;
    vec3 mid = vTurn * ((p + d * len * 0.5) * from);
    vec3 eaten = exp(-uDrink * len);
    light += through * sqrt(eaten) * uCore * lit * max(0.25, 1.0 - 1.6 * dot(mid, SUN));
    through *= eaten;
    p += d * len;
    if (gate < t) {
      vec3 flip = 1.0 - 2.0 * vec3(equal(gates, vec3(gate)));
      d *= flip;
      from *= flip;
      p = max(p, -9.0 * (1.0 - uFold));
      continue;
    }
    // As quinas de trás também são polidas: cada uma é um fio de luz visto através do vidro.
    light += through * uWire * smoothstep(max(0.009, pixel), 0.0, t2 - t);
    float c = dot(d, wall), k2 = 1.0 - IOR * IOR * (1.0 - c * c);
    if (k2 > 0.0) {
      vec3 away = vTurn * ((IOR * d + (sqrt(k2) - IOR * c) * wall) * from);
      float keep = 0.043 + 0.957 * fresnel(sqrt(k2));
      light += through * (1.0 - keep) * (around(away, lod) + uSun * 14.0 * pow(max(dot(away, SUN), 0.0), 240.0));
      through *= keep;
    }
    d = reflect(d, wall);
  }
  light += through * (uHorizon + uGround) * 0.3;

  if (uAsks > 0.5) {
    // O ponto de interrogação fica no meio, sempre de frente; o vidro o entorta só um pouco, para continuar legível.
    vec3 face = normalize(vec3(vEye.x, 0.0, vEye.z)), look = mix(view, refract(view, n * side, 1.0 / IOR), 0.1);
    vec3 at = vP - look * dot(vP, face) / dot(look, face);
    float far = question(vec2(dot(at, vec3(face.z, 0.0, -face.x)), at.y));
    // Um tubo aceso: branco no fio do meio, azul na parede.
    vec3 tube = mix(vec3(0.3, 1.5, 2.2), vec3(2.6, 2.8, 3.0), smoothstep(-0.004, -0.024, far));
    light = mix(light, tube, smoothstep(pixel, -pixel, far)) + uCore * exp(-max(far, 0.0) * 22.0) * 9.0;
  }

  // Por fora: o mundo na faceta, o sol nas quinas e o brilho branco no alto à esquerda, quebrado pelas facetas.
  vec3 back = -v, h = normalize((SUN * vTurn) * side + back);
  float f = 0.043 + 0.957 * fresnel(dot(bevel, back));
  vec3 out_ = vTurn * (reflect(v, bevel) * side), glass = around(out_, lod) + studio(out_);
  vec3 along = normalize(cross(n, m));
  float edge = smoothstep(wide * 1.3, 0.0, gap) * exp(-dot(along, h) * dot(along, h) * 60.0) * step(0.0, dot(normalize(n + m), h));
  vec3 dome = normalize(mix(n, normalize(p * vec3(1.0, 1.0, 3.0)), 0.5));
  glass += uSun * (pow(max(dot(dome, h), 0.0), 220.0) * 60.0 + pow(max(dot(n, h), 0.0), 44.0) * 26.0 + edge * 24.0);
  vec3 color = mix(light, glass, f);

  // Ao ser pega, a luz do miolo cresce até engolir a pedra; as facetas somem por último.
  color += (normalize(uCore) * 5.0 + 0.8) * vGlow * vGlow * (0.35 + 0.65 * vGlow + 2.0 * light);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
