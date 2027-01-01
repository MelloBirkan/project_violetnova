import {
  AdditiveBlending,
  BoxGeometry,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  ShaderMaterial,
  type IUniform,
  type MeshLambertMaterialParameters,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Tier } from './types';

/** Bocais retangulares em metros, no espaço da nave: centro em ±x, y; meia largura e meia altura; z da saída. */
export const NOZZLE = { x: 0.192, y: -0.32, hw: 0.142, hh: 0.105, z: 1.76 };

const LENGTH = 4;
const WIDE = 0.55;
const TALL = 0.42;

/**
 * Jatos dos dois motores. Uma caixa só, e o brilho é somado ao longo do olhar dentro dela:
 * assim a chama tem volume de qualquer ângulo, inclusive quase de frente, que é como a câmera a vê.
 */
export class Flames extends Mesh<BoxGeometry, ShaderMaterial> {
  constructor(tier: Tier) {
    super(
      new BoxGeometry(WIDE * 2, TALL * 2, LENGTH).translate(0, NOZZLE.y, NOZZLE.z - 0.14 + LENGTH / 2),
      new ShaderMaterial({
        uniforms: { uLen: { value: 1 }, uPower: { value: 1 } },
        defines: { STEPS: [10, 14, 20][tier] },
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
    u.uLen.value = 0.8 + 2.7 * burst;
    u.uPower.value = (0.8 + 0.7 * burst) * (1 + 0.06 * Math.sin(time * 71) + 0.05 * Math.sin(time * 113));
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
uniform float uLen, uPower;
varying vec3 vP, vEye;

vec3 glow(vec3 p) {
  float z = p.z / uLen;
  if (z < 0.0 || z > 1.0) return vec3(0.0);
  // Losangos de choque: a chama aperta e acende a cada 0,42 m, cada vez mais fraco.
  float beat = cos(p.z * 15.0 - 0.9);
  float shock = beat * exp(-p.z * 0.9);
  vec2 size = vec2(${NOZZLE.hw}, ${NOZZLE.hh}) * (0.9 - 0.5 * z - 0.14 * shock);
  vec2 q = abs(vec2(abs(p.x) - ${NOZZLE.x}, p.y)) / size;
  float r = length(vec2(max(q.x - 0.45, 0.0) / 0.55, q.y));
  float edge = exp(-1.6 * r * r * r);
  float core = exp(-9.0 * r * r) * (0.3 + 1.6 * max(shock, 0.0));
  float fade = (1.0 - z) * (1.0 - z) * smoothstep(0.0, 0.16, p.z);
  return (vec3(0.10, 0.30, 1.0) * edge * 1.3 + vec3(0.65, 0.85, 1.0) * core * 2.2) * fade;
}

void main() {
  vec3 dir = normalize(vP - vEye);
  vec3 lo = vec3(-${WIDE}, ${-TALL}, 0.0), hi = vec3(${WIDE}, ${TALL}, ${LENGTH}.0);
  vec3 o = vP - vec3(0.0, ${NOZZLE.y}, ${NOZZLE.z - 0.14});
  hi.z = min(hi.z, uLen);
  vec3 a = (lo - o) / dir, b = (hi - o) / dir;
  vec3 n = min(a, b), f = max(a, b);
  float t0 = max(max(n.x, n.y), max(n.z, 0.0));
  float t1 = min(min(f.x, f.y), f.z);
  if (t1 <= t0) discard;
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * 0.5;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) { sum += glow(o + dir * t); t += dt; }
  gl_FragColor = vec4(sum * dt * uPower * 1.9, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface HeroOptions extends MeshLambertMaterialParameters {
  key: string;
  roughness: number;
  /** Clarão da chama, de 0 a 1. */
  glow?: IUniform<number>;
  /** Multiplica o preenchimento na sombra. */
  fill?: number;
  /** Mudança extra no shader. */
  patch?: (shader: WebGLProgramParametersWithUniforms) => void;
}

/**
 * Luz só da nave e da Violet, para a silhueta aparecer até na sombra de uma rocha: preenchimento
 * neutro, rebatimento quente do chão, contorno fino e o clarão azul da chama.
 */
export function heroMaterial(tier: Tier, { key, roughness, glow = { value: 0 }, fill = 1, patch, ...params }: HeroOptions): MeshStandardMaterial | MeshLambertMaterial {
  const material = tier > 0 ? new MeshStandardMaterial({ ...params, roughness }) : new MeshLambertMaterial(params);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGlow = glow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHeroP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeroP = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHeroP; uniform float uGlow;')
      .replace('#include <emissivemap_fragment>', HERO.replace('FILL', fill.toFixed(2)));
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
  vec3 d = (vHeroP - vec3(0.0, ${NOZZLE.y}, ${NOZZLE.z} + 0.35)) * vec3(1.0, 1.0, 0.8);
  totalEmissiveRadiance += (diffuseColor.rgb + 0.03) * vec3(0.5, 0.9, 2.0) * uGlow * exp(-2.2 * length(d));
}
`;
