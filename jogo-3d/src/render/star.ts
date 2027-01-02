import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, Vector3 } from 'three';
import { ITEM_VERTEX } from './glass';
import { MIRROR_GLSL, mirror } from './mirror';
import type { Tier } from './types';

/** Distância do centro às pontas e às reentrâncias, em metros. */
const [TIP, NOTCH] = [0.64, 0.31];
const enum Kind { Steel, Enamel, Core }

/**
 * Estrela de cinco pontas como um distintivo: aro de aço chanfrado, esmalte em dez planos que sobem até o centro
 * e uma lente acesa no meio. Igual dos dois lados.
 */
export function starGeometry(tier: Tier): BufferGeometry {
  const pos: number[] = [], normal: number[] = [], kind: number[] = [];
  const corner = new Vector3(), ab = new Vector3(), ac = new Vector3();
  /** Um triângulo na frente e o espelho dele atrás. Sem `smooth`, a normal é a do plano. */
  const add = (k: Kind, [a, b, c]: Vector3[], smooth?: Vector3[]) => {
    corner.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
    const n = smooth ?? [corner, corner, corner];
    for (const [s, order] of [[1, [0, 1, 2]], [-1, [0, 2, 1]]] as const)
      for (const i of order) {
        pos.push([a, b, c][i].x, [a, b, c][i].y, [a, b, c][i].z * s);
        normal.push(n[i].x, n[i].y, n[i].z * s);
        kind.push(k);
      }
  };
  const quad = (k: Kind, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n?: Vector3[]) => {
    add(k, [a, b, c], n && [n[0], n[1], n[2]]);
    add(k, [a, c, d], n && [n[0], n[2], n[3]]);
  };

  // Um canto do contorno, recuado `inset` metros da beirada: a ponta recua mais que a reentrância.
  const half = Math.atan2(NOTCH * Math.sin(Math.PI / 5), TIP - NOTCH * Math.cos(Math.PI / 5));
  const at = (i: number, inset: number, z: number) => {
    const r = i % 2 ? NOTCH - inset / Math.sin(half + Math.PI / 5) : TIP - inset / Math.sin(half);
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    return new Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  };
  // Aro de aço: recuo, altura e a normal de cada volta (para fora e para a frente). Um chanfro largo e plano, com as quinas quebradas.
  const rim = [[0, 0, 1, 0], [0, 0.046, 1, 0], [0.007, 0.058, 0.66, 0.75], [0.046, 0.092, 0.66, 0.75], [0.055, 0.094, -0.2, 0.98], [0.064, 0.08, -0.85, 0.52], [0.07, 0.045, -1, 0.1]];
  for (let i = 0; i < 10; i++) {
    const out = at(i, 0, 0).sub(at(i + 1, 0, 0)).cross(new Vector3(0, 0, -1)).normalize();
    for (let k = 1; k < rim.length; k++) {
      const [[d0, z0, o0, f0], [d1, z1, o1, f1]] = [rim[k - 1], rim[k]];
      const [low, high] = [out.clone().multiplyScalar(o0).setZ(f0).normalize(), out.clone().multiplyScalar(o1).setZ(f1).normalize()];
      quad(Kind.Steel, at(i, d0, z0), at(i + 1, d0, z0), at(i + 1, d1, z1), at(i, d1, z1), [low, low, high, high]);
    }
    add(Kind.Enamel, [at(i, 0.07, 0.05), at(i + 1, 0.07, 0.05), new Vector3(0, 0, 0.17)]);
  }

  // Aro e lente do miolo: raio, altura, e a normal (para fora e para a frente) de cada volta.
  const ring = [[0.198, 0.05, 1, 0], [0.198, 0.15, 1, 0.3], [0.186, 0.172, 0.5, 1], [0.166, 0.172, -0.5, 1], [0.152, 0.15, -1, 0.4]];
  const dome = [[0.155, 0.145, 0.75, 0.66], [0.125, 0.178, 0.6, 0.8], [0.075, 0.204, 0.36, 0.93], [0, 0.215, 0, 1]];
  const sides = [18, 26, 36][tier];
  for (const [k, rows] of [[Kind.Steel, ring], [Kind.Core, dome]] as const)
    for (let j = 1; j < rows.length; j++)
      for (let i = 0; i < sides; i++) {
        const ends = [[j - 1, i], [j - 1, i + 1], [j, i + 1], [j, i]].map(([row, s]) => {
          const [r, z, out, up] = rows[row];
          const a = (s / sides) * 2 * Math.PI;
          return [new Vector3(Math.cos(a) * r, Math.sin(a) * r, z), new Vector3(Math.cos(a) * out, Math.sin(a) * out, up).normalize()];
        });
        const [p, n] = [ends.map((e) => e[0]), ends.map((e) => e[1])];
        quad(k, p[0], p[1], p[2], p[3], n);
      }

  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(pos, 3))
    .setAttribute('normal', new Float32BufferAttribute(normal, 3))
    .setAttribute('aKind', new Float32BufferAttribute(kind, 1));
}

export function starMaterial(): ShaderMaterial {
  return new ShaderMaterial({ defines: { STAR: '' }, uniforms: mirror, vertexShader: ITEM_VERTEX, fragmentShader: FRAGMENT });
}

const FRAGMENT = /* glsl */ `
varying vec3 vP, vN;
flat varying float vKind;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
${MIRROR_GLSL}
// Carmesim do jogo original, 220 20 60.
const vec3 CRIMSON = vec3(0.86, 0.012, 0.05);

void main() {
  vec3 view = normalize(vP - vEye), n = normalize(vN), sun = SUN * vTurn, h = normalize(sun - view);
  float pixel = length(fwidth(vP)), lod = clamp(log2(pixel * 90.0), 0.0, 4.0);
  float r = length(vP.xy), day = max(dot(n, sun), 0.0);
  vec3 color;
  if (vKind < 0.5) {
    // Aço polido, com a quina acesa onde o sol bate.
    vec3 away = vTurn * reflect(view, n);
    color = vec3(0.62, 0.64, 0.67) * (around(away, 2.2 + lod) + studio(away));
    color += uSun * (pow(max(dot(n, h), 0.0), 120.0) * 9.0 + day * 0.06);
  } else if (vKind < 1.5) {
    // Esmalte translúcido sobre metal riscado em raios: o risco aparece por baixo da cor e corre com o giro.
    vec3 across = vec3(-vP.y, vP.x, 0.0) / r;
    float ray = sin(atan(vP.y, vP.x) * 170.0) * smoothstep(0.011, 0.004, pixel);
    vec3 g = normalize(n + across * ray * 0.32);
    vec3 under = around(vTurn * reflect(view, g), 3.0) + uSun * (pow(max(dot(g, h), 0.0), 18.0) * 2.6 + max(dot(g, sun), 0.0) * 0.9);
    color = CRIMSON * (under * 0.62 + 0.08);
    // A lente acende o esmalte em volta; o aro faz sombra na beirada.
    color += vec3(1.0, 0.05, 0.08) * 0.7 * exp(-(r - 0.19) * 13.0);
    float f = 0.04 + 0.96 * fresnel(-dot(n, view));
    vec3 away = vTurn * reflect(view, n);
    color = mix(color, around(away, lod) + studio(away) * 2.0 + uSun * pow(max(dot(n, h), 0.0), 400.0) * 40.0, f);
  } else {
    // Lente de farol: a lâmpada no meio, degraus em anéis no vidro, e a beirada já tinta do carmesim em volta.
    float ring = fract(r * r * 420.0) * smoothstep(0.02, 0.05, r) * smoothstep(0.02, 0.005, pixel);
    color = mix(vec3(1.5, 1.38, 1.34), vec3(0.62, 0.2, 0.23), smoothstep(0.08, 0.155, r)) * (1.12 - 0.5 * ring) + 3.2 * exp(-r * r * 330.0);
    vec3 away = vTurn * reflect(view, n);
    color += (around(away, lod) + studio(away)) * 0.06 + uSun * pow(max(dot(n, h), 0.0), 300.0) * 2.0;
  }
  color += vec3(4.6, 0.9, 1.2) * vGlow * vGlow * (0.35 + 0.65 * vGlow + color);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
