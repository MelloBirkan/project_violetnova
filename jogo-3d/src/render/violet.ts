import {
  Euler,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix3,
  Matrix4,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type MeshStandardMaterial,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { heroMaterial } from './flames';
import type { Frame, Tier } from './types';

const { clamp, lerp, smoothstep } = MathUtils;

/** Mola amortecida, estável com qualquer duração de quadro. */
export class Spring {
  x = 0;
  v = 0;
  /** `speed` em rad/s; `damping` abaixo de 1 passa do ponto e volta. */
  constructor(private readonly speed: number, private readonly damping: number) {}
  to(target: number, dt: number): number {
    const k = this.speed * this.speed * dt;
    this.v = (this.v + k * (target - this.x)) / (1 + 2 * this.damping * this.speed * dt + k * dt);
    return (this.x += this.v * dt);
  }
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** Posições em metros a partir de um modelo comprimido, que guarda números inteiros. */
export function unpack(mesh: Mesh): BufferGeometry {
  const g = mesh.geometry;
  const p = g.getAttribute('position');
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < out.length; i++) out[i] = p.getComponent((i / 3) | 0, i % 3);
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  return g.applyMatrix4(mesh.matrixWorld);
}

/** Pescoço no modelo original: vira a origem. Dali para cima é cabeça. */
const NECK = new Vector3(-0.21, -0.03, 0);
const HELMET = { y: 0.45, r: 0.74 };

/**
 * A Violet sentada na cabine, olhando para a frente da nave. A malha é uma só: cabeça, orelhas e
 * rabo se mexem no shader, cada vértice com o seu peso.
 */
export class Violet {
  readonly root = new Group();
  /** Altura do assento no espaço da nave. */
  seatY = 0;
  private readonly uniforms = {
    uHead: { value: new Matrix3() },
    /** -1 deitadas, 0 em repouso, 1 em pé. */
    uEars: { value: 0 },
    uTail: { value: new Vector3() },
    uBreath: { value: 0 },
  };
  private readonly yaw = new Spring(9, 0.72);
  private readonly pitch = new Spring(13, 0.5);
  private readonly tilt = new Spring(8, 0.6);
  private readonly ears = new Spring(20, 0.42);
  private readonly tail = new Spring(6, 0.35);
  private readonly duck = new Spring(15, 0.6);
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly turn = new Matrix4();
  private glance = 0;
  private sinceGlance = 0;
  private side = 1;
  private perk = 0;
  private fear = 0;
  private fearDir = 1;
  private greeted = false;

  constructor(private readonly tier: Tier) {
    const ring = new Mesh(new TorusGeometry(0.5, 0.075, 8, 28), heroMaterial(tier, { key: 'ring', color: 0x6c0002, roughness: 0.35 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.03;
    ring.receiveShadow = true;
    const glass = new Mesh(new SphereGeometry(HELMET.r, 32, 20), glassMaterial());
    glass.position.y = HELMET.y;
    glass.renderOrder = 2;
    this.root.add(ring, glass);
    this.root.rotation.y = Math.PI;
  }

  setModel(source: Mesh): void {
    const geometry = unpack(source).translate(-NECK.x, -NECK.y, -NECK.z);
    addParts(geometry);
    const { map, side } = source.material as MeshStandardMaterial;
    const patch = (shader: WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${PARS}`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = mix(objectNormal, uHead * objectNormal, aPart.x);')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${MOVE}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vSuit;')
        .replace('#include <map_fragment>', `#include <map_fragment>\n${SUIT}`);
    };
    const mesh = new Mesh(geometry, heroMaterial(this.tier, { key: 'violet', map, side, roughness: 0.85, fill: 2, patch }));
    mesh.receiveShadow = true;
    this.root.add(mesh);
  }

  press(): void {
    this.pitch.v += 2.6;
    this.tail.v += 1.8 * this.side;
  }

  cheer(): void {
    this.perk = 0.7;
    if (this.sinceGlance > 7) this.look(1);
  }

  scare(side: 'up' | 'down'): void {
    this.fear = 0.65;
    this.fearDir = side === 'up' ? 1 : -1;
    this.glance = 0;
  }

  hit(): void {
    this.fear = 9;
    this.fearDir = 1;
    this.glance = 0;
    this.duck.v -= 3;
    this.tilt.v += 6 * this.side;
  }

  reset(): void {
    for (const s of [this.yaw, this.pitch, this.tilt, this.ears, this.tail, this.duck]) s.set(0);
    this.glance = this.sinceGlance = this.perk = this.fear = 0;
    this.greeted = false;
    this.side = 1;
  }

  /** Olha para trás, para quem joga, por alguns segundos. */
  private look(seconds: number): void {
    this.glance = seconds;
    this.sinceGlance = 0;
    this.side = -this.side;
  }

  update(f: Frame): void {
    const { dt, time } = f;
    this.glance -= dt;
    this.sinceGlance += dt;
    this.perk -= dt;
    this.fear -= dt;
    if (f.phase === 'ready' && this.sinceGlance > (this.greeted ? 5.5 : 1)) {
      this.look(2.6);
      this.greeted = true;
    }

    const afraid = this.fear > 0;
    const looking = this.glance > 0;
    const yaw = this.yaw.to(looking ? 2.3 * this.side : Math.sin(time * 0.5) * 0.22, dt);
    const pitch = this.pitch.to(afraid ? 0.3 * this.fearDir : looking ? 0.05 : clamp(-f.vy * 0.018, -0.14, 0.14), dt);
    const tilt = this.tilt.to(looking ? 0.12 * this.side : Math.sin(time * 0.7 + 1) * 0.05, dt);
    this.turn.makeRotationFromEuler(this.euler.set(pitch, yaw, tilt));
    this.uniforms.uHead.value.setFromMatrix4(this.turn);

    this.uniforms.uEars.value = this.ears.to(afraid ? -1 : this.perk > 0 ? 1 : 0, dt);
    const sway = this.tail.to(Math.sin(time * 1.7) * 0.16 + (looking ? 0.1 : 0) + (this.perk > 0 ? 0.25 * Math.sin(time * 14) : 0), dt);
    this.uniforms.uTail.value.set(sway, -0.6 * Math.abs(sway), Math.sin(time * 1.1) * 0.12);
    this.uniforms.uBreath.value = Math.sin(time * 2.1);

    const duck = this.duck.to(afraid ? -0.14 * this.fearDir : 0, dt);
    this.root.position.y = this.seatY + duck * this.root.scale.y;
    this.root.rotation.set(0, Math.PI + yaw * 0.14, tilt * 0.3);
  }
}

/** Peso de cada vértice: cabeça, orelha e rabo. Também encolhe o corpo para caber na cabine. */
function addParts(g: BufferGeometry): void {
  const p = g.getAttribute('position') as BufferAttribute;
  const part = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const tail = y < 0.3 && z < -0.05 ? smoothstep(x, 0.55, 0.63) : 0;
    const head = smoothstep(y, -0.03, 0.05) * (1 - tail);
    const ear = smoothstep(y, 0.66, 0.95) * smoothstep(Math.abs(x), 0.12, 0.26) * (1 - tail);
    const body = (1 - head) * (1 - tail);
    x = lerp(x, x * 0.68, body) + tail * 0.07;
    z = lerp(z, z * 0.7, body) - tail * 0.25;
    y = lerp(y, y * 0.6, body) + tail * 0.22;
    // Bigodes e pontas que furariam o vidro voltam para dentro.
    const fit = head > 0.5 ? Math.min(1, (HELMET.r - 0.05) / Math.hypot(x, y - HELMET.y, z)) : 1;
    p.setXYZ(i, x * fit, HELMET.y + (y - HELMET.y) * fit, z * fit);
    part.set([head, ear, tail * smoothstep(y, -0.7, 0.35)], i * 3);
    if (tail > 0) part[i * 3 + 2] = Math.max(part[i * 3 + 2], 0.001);
  }
  g.setAttribute('aPart', new Float32BufferAttribute(part, 3));
}

const PARS = /* glsl */ `
attribute vec3 aPart;
uniform mat3 uHead;
uniform float uEars, uBreath;
uniform vec3 uTail;
varying float vSuit;
`;

const MOVE = /* glsl */ `
vSuit = aPart.z > 0.0 ? 0.0 : 1.0 - smoothstep(0.2, 0.7, aPart.x);
transformed += vec3(0.0, 0.012, 0.0) * uBreath * vSuit;
// Deitada, a orelha abre para o lado e para trás; em pé, estica um pouco.
transformed += aPart.y * (uEars < 0.0 ? -uEars * vec3(sign(position.x) * 0.13, -0.13, -0.12) : uEars * vec3(sign(position.x) * -0.04, 0.05, 0.05));
transformed = mix(transformed, uHead * transformed, aPart.x);
transformed += uTail * aPart.z;
`;

/** Traje roxo no corpo; as patas brancas e o pelo da cabeça e do rabo ficam como são. */
const SUIT = /* glsl */ `
{
  // O sol forte lava o pelo: a curva escurece as listras.
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.5)) * 0.72;
  float l = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.04, 0.36) * (0.6 + l), vSuit * (1.0 - smoothstep(0.4, 0.55, l)));
}
`;

/** Vidro barato: só a borda acende (Fresnel), mais um reflexo do sol. Sem refração. */
function glassMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vN, vV;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vN = mat3(modelMatrix) * normal;
        vV = cameraPosition - w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vN, vV;
      void main() {
        vec3 n = normalize(vN), v = normalize(vV);
        float e = 1.0 - saturate(dot(n, v));
        // Onde o sol de verdade refletiria, o ponto cairia no meio da nuca: vira um arco do lado esquerdo, abaixo da orelha.
        float s = dot(normalize((viewMatrix * vec4(n, 0.0)).xy), vec2(-0.99, 0.12));
        float spot = smoothstep(0.3, 0.38, e) * (1.0 - smoothstep(0.42, 0.5, e)) * smoothstep(0.86, 0.97, s) * 1.6;
        float edge = smoothstep(0.63, 0.74, e);
        float haze = 0.05 + 0.5 * e * e;
        gl_FragColor = vec4(mix(vec3(0.5, 0.62, 0.8), vec3(0.2, 0.004, 0.006), edge) + spot, max(max(haze, edge * 0.95), saturate(spot)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
