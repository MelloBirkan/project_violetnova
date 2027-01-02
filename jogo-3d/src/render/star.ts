import { BufferGeometry, Float32BufferAttribute, ShaderMaterial, Vector3 } from 'three';
import { ITEM_VERTEX } from './glass';
import { MIRROR_GLSL, mirror } from './mirror';
import type { Tier } from './types';

/** Distância do centro às pontas e às reentrâncias, em metros. */
const [TIP, NOTCH] = [0.65, 0.3];
/** O aro de aço é um fio de seção oval que dá a volta na estrela: meia largura e meia altura. */
const [WIDE, HIGH] = [0.036, 0.085];

/**
 * Estrela de cinco pontas como uma condecoração: aro de aço arredondado, esmalte em dez planos que sobem até o centro
 * e uma lâmpada no meio. Igual dos dois lados. O material sai de `aKind`: 0 é aço, de 1 (na beirada) a 2 (no centro) é
 * esmalte, 3 é a lâmpada.
 */
export function starGeometry(tier: Tier): BufferGeometry {
  const pos: number[] = [], normal: number[] = [], kind: number[] = [];
  /** Um triângulo na frente e o espelho dele atrás. */
  const add = (p: Vector3[], n: Vector3[], k: number[]) => {
    for (const [s, order] of [[1, [0, 1, 2]], [-1, [0, 2, 1]]] as const)
      for (const i of order) {
        pos.push(p[i].x, p[i].y, p[i].z * s);
        normal.push(n[i].x, n[i].y, n[i].z * s);
        kind.push(k[i]);
      }
  };
  const quad = (p: Vector3[], n: Vector3[], k: number) => {
    add([p[0], p[1], p[2]], [n[0], n[1], n[2]], [k, k, k]);
    add([p[0], p[2], p[3]], [n[0], n[2], n[3]], [k, k, k]);
  };

  // Um canto do contorno, recuado `inset` metros da beirada: a ponta recua mais que a reentrância.
  const half = Math.atan2(NOTCH * Math.sin(Math.PI / 5), TIP - NOTCH * Math.cos(Math.PI / 5));
  const at = (i: number, inset: number, z: number) => {
    const r = i % 2 ? NOTCH - inset / Math.sin(half + Math.PI / 5) : TIP - inset / Math.sin(half);
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    return new Vector3(Math.cos(a) * r, Math.sin(a) * r, z);
  };
  const steps = [6, 8, 12][tier];
  for (let i = 0; i < 10; i++) {
    const out = at(i, 0, 0).sub(at(i + 1, 0, 0)).cross(new Vector3(0, 0, -1)).normalize();
    // Do meio da lateral, por cima e até mergulhar no esmalte.
    const row = (k: number) => {
      const a = (k / steps) * 0.8 * Math.PI;
      const [inset, z] = [WIDE * (1 - Math.cos(a)), HIGH * Math.sin(a)];
      return { p: [at(i, inset, z), at(i + 1, inset, z)], n: out.clone().multiplyScalar(Math.cos(a) * HIGH).setZ(Math.sin(a) * WIDE).normalize() };
    };
    for (let k = 0; k < steps; k++) {
      const [a, b] = [row(k), row(k + 1)];
      quad([a.p[0], a.p[1], b.p[1], b.p[0]], [a.n, a.n, b.n, b.n], 0);
    }
    const plane = [at(i, WIDE * 1.75, 0.055), at(i + 1, WIDE * 1.75, 0.055), new Vector3(0, 0, 0.2)];
    const up = plane[1].clone().sub(plane[0]).cross(plane[2].clone().sub(plane[0])).normalize();
    add(plane, [up, up, up], [1, 1, 2]);
  }

  // Bocal de aço e lâmpada: raio, altura, e a normal (para fora e para a frente) de cada volta.
  const ring = [[0.17, 0.06, 1, 0], [0.168, 0.16, 1, 0.1], [0.161, 0.182, 0.7, 0.7], [0.15, 0.19, 0, 1], [0.139, 0.182, -0.7, 0.7], [0.132, 0.15, -1, 0.1]];
  const dome = [[0.134, 0.16, 0.8, 0.6], [0.115, 0.185, 0.66, 0.75], [0.08, 0.208, 0.46, 0.89], [0.042, 0.221, 0.24, 0.97], [0, 0.225, 0, 1]];
  const sides = [18, 28, 40][tier];
  for (const [k, rows] of [[0, ring], [3, dome]] as const)
    for (let j = 1; j < rows.length; j++)
      for (let i = 0; i < sides; i++) {
        const ends = [[j - 1, i], [j - 1, i + 1], [j, i + 1], [j, i]].map(([row, s]) => {
          const [r, z, out, up] = rows[row];
          const [x, y] = [Math.cos((s / sides) * 2 * Math.PI), Math.sin((s / sides) * 2 * Math.PI)];
          return [new Vector3(x * r, y * r, z), new Vector3(x * out, y * out, up).normalize()];
        });
        quad(ends.map((e) => e[0]), ends.map((e) => e[1]), k);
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
varying float vKind;
flat varying vec3 vEye;
flat varying mat3 vTurn;
flat varying float vGlow;
${MIRROR_GLSL}

// O que um metal reflete na direção d: o mundo, e o sol espalhado conforme o polimento. Na curva do aro cabe muito mundo em
// cada ponto da tela: o reflexo embaça na mesma medida, senão viraria uma linha pontilhada.
vec3 shine(vec3 d, float lod, float polish) {
  float s = max(dot(d, SUN), 0.0), wide = length(fwidth(d));
  polish = 1.0 / (1.0 / polish + wide * wide);
  return around(d, max(lod, log2(wide * 110.0))) * 1.3 + studio(d, wide) * 0.8 + uSun * (0.5 * pow(s, 4.0) + 0.05 * polish * pow(s, polish));
}

void main() {
  vec3 view = normalize(vP - vEye), n = normalize(vN), color;
  float pixel = length(fwidth(vP)), r = length(vP.xy);
  vec3 away = vTurn * reflect(view, n);
  float f = 0.05 + 0.95 * fresnel(-dot(n, view));
  if (vKind < 0.5) {
    // Aço claro polido: a luz corre por ele em fios, e nunca apaga de todo, para o aro separar o esmalte escuro da pedra e da hera.
    color = mix(vec3(0.56, 0.57, 0.6), vec3(1.0), f) * shine(away, 0.5, 160.0) + 0.08;
  } else if (vKind < 2.5) {
    // Esmalte translúcido: a luz bate no metal riscado em raios embaixo dele e volta tinta. Ele é mais grosso perto do aro.
    float edge = vKind - 1.0, turn = atan(vP.y, vP.x);
    float ray = sin(turn * 90.0 + 5.0 * sin(r * 26.0)) * smoothstep(0.016, 0.006, pixel);
    vec3 g = normalize(n + vec3(-vP.y, vP.x, 0.0) / r * ray * 0.22);
    vec3 deep = exp(-vec3(0.12, 4.6, 3.1) * mix(1.7, 0.85, smoothstep(0.0, 0.6, edge)));
    color = deep * 0.45 * shine(vTurn * reflect(view, g), 3.0, 26.0);
    // A lâmpada acende o esmalte em volta; o aro faz sombra na beirada.
    color += deep * 1.3 * exp(-(r - 0.16) * 12.0);
    color *= mix(0.35, 1.0, smoothstep(0.0, 0.09, edge));
    color += f * shine(away, 0.0, 500.0);
  } else {
    // Lâmpada no fundo de um refletor canelado, debaixo do vidro: o meio estoura, a beirada já puxa para o carmesim em volta.
    float groove = cos(r * 380.0) * smoothstep(0.012, 0.005, pixel);
    color = vec3(1.0, 0.93, 0.88) * (0.5 + 7.0 * exp(-r * r * 700.0)) * (1.0 + 0.45 * groove * smoothstep(0.02, 0.05, r));
    color *= mix(vec3(1.0), vec3(0.8, 0.12, 0.16), smoothstep(0.06, 0.13, r));
    color += f * shine(away, 0.0, 500.0);
  }
  color = min(color, 9.0);
  color += vec3(4.6, 0.9, 1.2) * vGlow * vGlow * (0.3 + color);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
