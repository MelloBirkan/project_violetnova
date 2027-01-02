import {
  AdditiveBlending,
  BoxGeometry,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  type MeshLambertMaterialParameters,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Tier } from './types';

/** Bocais retangulares em metros, no espaço da nave: centro em ±x, y; meia largura e meia altura; z da saída. */
export const JET = { x: 0.188, y: -0.325, hw: 0.126, hh: 0.075, z: 1.58 };

/** Comprimento do véu e quanto ele abre, para os lados e para cima e para baixo, a cada metro. */
const L = 2.6;
const OPEN = { x: 0.17, y: 0.2 };
/** Até quantas larguras do véu vale a pena desenhar: daí para fora ele não aparece. */
const EDGE = 1.5;
/** Número como o GLSL pede, com ponto. */
const f = (x: number) => x.toFixed(3);

/** Tronco de pirâmide justo em volta do véu: quanto menor na tela, menos pontos para calcular. */
function hull(): BoxGeometry {
  const box = new BoxGeometry(2, 2, L);
  const p = box.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) + L / 2;
    p.setXYZ(i, p.getX(i) * (JET.x + EDGE * (JET.hw + z * OPEN.x)), p.getY(i) * EDGE * (JET.hh + z * OPEN.y) + JET.y, z + JET.z);
  }
  return box;
}

/**
 * Jatos dos dois motores. Um volume só, e o brilho é somado ao longo do olhar dentro dele:
 * assim a chama tem volume de qualquer ângulo, inclusive quase de frente, que é como a câmera a vê.
 * No vácuo nada segura o gás: ele sai branco e estreito, abre logo e some em um véu quase transparente.
 */
export class Flames extends Mesh<BoxGeometry, ShaderMaterial> {
  constructor(tier: Tier) {
    super(
      hull(),
      new ShaderMaterial({
        uniforms: { uBurst: { value: 0 }, uTime: { value: 0 } },
        defines: { STEPS: [8, 10, 14][tier] },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
  }

  /** `burst` vai de 0 (cruzeiro) a 1 (motor ligado). */
  set(burst: number, time: number): void {
    const u = this.material.uniforms;
    u.uBurst.value = burst;
    // O shader só usa frequências inteiras: uma volta completa emenda na outra sem salto.
    u.uTime.value = time % (2 * Math.PI);
  }
}

const VERTEX = /* glsl */ `
varying vec3 vP;
varying vec3 vEye;
void main() {
  vP = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uBurst, uTime;
varying vec3 vP, vEye;

// Véu: abre para os lados e mais ainda para cima e para baixo, e fica mais ralo na mesma medida. Os raios saem do bocal e abrem junto.
float veil(vec3 p) {
  vec2 open = vec2(${JET.hw} + p.z * ${f(OPEN.x)}, ${JET.hh} + p.z * ${f(OPEN.y)});
  vec2 q = vec2(abs(p.x) - ${JET.x}, p.y) / open;
  float streak = 0.7 + 0.3 * sin(q.x * 8.0 + 2.0 * sin(q.y * 4.0 + uTime * 9.0));
  return exp(-2.2 * dot(q, q) - p.z * 0.9) * ${(JET.hw * JET.hh).toFixed(5)} / (open.x * open.y) * streak * (1.0 - smoothstep(0.4, 1.0, p.z / ${f(L)}));
}

float erf(float x) {
  return sign(x) * sqrt(1.0 - exp(-1.273 * x * x));
}

// Miolo: curto e branco, da largura da fresta. A forma é simples o bastante para a soma ao longo do olhar sair por fórmula, sem amostras.
float core(vec3 o, vec3 dir) {
  vec2 k = 1.0 / vec2(${JET.hw} * 0.8, ${JET.hh} * 0.8);
  vec2 c = o.xy * k, d = dir.xy * k;
  float fade = mix(16.0, 4.5, uBurst);
  float a = max(3.0 * dot(d, d), 4.0), b = (3.0 * dot(c, d) + 0.5 * fade * dir.z) / a, edge = -o.z / dir.z;
  vec2 t = dir.z < 0.0 ? vec2(0.0, max(edge, 0.0)) : vec2(max(edge, 0.0), 1e3);
  float peak = a * b * b - 3.0 * dot(c, c) - fade * o.z;
  vec2 u = sqrt(a) * (t + b);
  float sum;
  if (u.x * u.y < 0.0) sum = exp(peak) * (erf(u.y) - erf(u.x));
  else {
    // O ponto mais claro da reta fica fora do trecho: a conta de cima daria infinito vezes zero, um borrão preto.
    vec2 tail = exp(peak - u * u) * 1.128 / (abs(u) + sqrt(u * u + 1.273));
    sum = abs(tail.x - tail.y);
  }
  return sum * 0.886 / sqrt(a);
}

// Corta o trecho do olhar no ponto em que at + slope * t passa por zero.
vec2 clip(vec2 t, float at, float slope) {
  return slope > 0.0 ? vec2(max(t.x, -at / slope), t.y) : vec2(t.x, min(t.y, -at / slope));
}

void main() {
  vec3 dir = normalize(vP - vEye);
  vec3 o = vEye - vec3(0.0, ${JET.y}, ${JET.z});
  // As amostras ficam só dentro do volume: junto do bocal ele é estreito, e amostra longe do véu viraria listra.
  const vec2 open = vec2(${f(EDGE * OPEN.x)}, ${f(EDGE * OPEN.y)});
  vec2 a = vec2(${f(JET.x + EDGE * JET.hw)}, ${f(EDGE * JET.hh)}) + o.z * open, s = dir.z * open;
  vec2 t = clip(clip(vec2(0.0, 1e3), o.z, dir.z), ${f(L)} - o.z, -dir.z);
  t = clip(clip(t, a.x - o.x, s.x - dir.x), a.x + o.x, s.x + dir.x);
  t = clip(clip(t, a.y - o.y, s.y - dir.y), a.y + o.y, s.y + dir.y);
  float dt = max(t.y - t.x, 0.0) / float(STEPS), sum = 0.0;
  for (int i = 0; i < STEPS; i++) sum += veil(o + dir * (t.x + dt * (float(i) + 0.5)));
  vec3 color = vec3(0.13, 0.36, 0.88) * sum * dt * mix(0.16, 1.2, uBurst);
  vec3 side = vec3(${JET.x}, 0.0, 0.0);
  color += vec3(0.50, 0.76, 1.0) * (core(o - side, dir) + core(o + side, dir)) * mix(0.5, 2.6, uBurst);
  color *= 1.0 + 0.05 * sin(uTime * 71.0) + 0.04 * sin(uTime * 113.0);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface HeroOptions extends MeshLambertMaterialParameters {
  key: string;
  roughness: number;
  /** Multiplica o preenchimento na sombra. */
  fill?: number;
  /** Mudança extra no shader. */
  patch?: (shader: WebGLProgramParametersWithUniforms) => void;
}

/**
 * Luz só da personagem das cenas, para a silhueta aparecer até na sombra: preenchimento
 * neutro, rebatimento quente do chão e contorno fino.
 */
export function heroMaterial(tier: Tier, { key, roughness, fill = 1, patch, ...params }: HeroOptions): MeshStandardMaterial | MeshLambertMaterial {
  const material = tier > 0 ? new MeshStandardMaterial({ ...params, roughness }) : new MeshLambertMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', HERO.replace('FILL', fill.toFixed(2)));
    patch?.(shader);
  };
  material.customProgramCacheKey = () => `hero|${key}`;
  return material;
}

const HERO = /* glsl */ `
{
  float up = dot(normal, viewMatrix[1].xyz);
  float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
  vec3 fill = mix(vec3(0.22, 0.19, 0.15), vec3(0.16, 0.16, 0.165), up * 0.5 + 0.5);
  totalEmissiveRadiance += diffuseColor.rgb * fill * FILL + vec3(0.10, 0.105, 0.12) * rim;
}
`;
