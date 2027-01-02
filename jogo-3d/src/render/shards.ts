import { DynamicDrawUsage, Float32BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, ShaderMaterial, Vector3 } from 'three';
import type { Item } from '../sim/types';
import { TINT } from './aura';
import { MIRROR_GLSL, mirror } from './mirror';

/** De onde saiu e quando; para onde vai e em quantos segundos; cor e sorte. */
const STRIDE = 12;
/** O mais demorado chega à fuselagem neste tempo. */
const LONGEST = 0.38;
const STEEL = new Vector3(0.6, 0.62, 0.65);

/**
 * Estilhaços da peça que a nave pegou, da mesma matéria dela: nascem na superfície, abrem um leque e são sugados para
 * dentro da fuselagem, virando luz. Andam junto com a nave; quem calcula o voo é a placa de vídeo.
 */
export class Shards extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  private readonly data: InstancedInterleavedBuffer;
  private readonly uTime = { value: 0 };
  private head = 0;
  private last = 0;

  /** `burst`: quantos saem de cada peça. Cabem duas peças ao mesmo tempo. */
  constructor(private readonly burst: number) {
    const geometry = splinter();
    const data = new InstancedInterleavedBuffer(new Float32Array(burst * 2 * STRIDE), STRIDE);
    data.setUsage(DynamicDrawUsage);
    for (const [i, name] of ['aFrom', 'aTo', 'aLook'].entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4));
    geometry.instanceCount = burst * 2;
    super(geometry, new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    Object.assign(this.material.uniforms, mirror, { uTime: this.uTime });
    this.data = data;
    this.frustumCulled = false;
    this.visible = false;
  }

  /** `at`: centro da peça, contado do centro da nave. */
  spawn(kind: Item['kind'], at: Vector3): void {
    const { array } = this.data;
    for (let i = 0; i < this.burst; i++) {
      const a = Math.random() * 2 * Math.PI;
      const r = 0.25 + 0.35 * Math.random();
      // Na estrela, um estilhaço em cada três é do aço do aro.
      const tint = kind === 'arma' && i % 3 === 0 ? STEEL : TINT[kind];
      const k = this.head * STRIDE;
      array[k] = at.x + Math.cos(a) * r; array[k + 1] = at.y + Math.sin(a) * r; array[k + 2] = at.z + (Math.random() - 0.5) * 0.3; array[k + 3] = this.uTime.value;
      array[k + 4] = Math.sign(Math.random() - 0.5) * 0.35 * Math.random() ** 2; array[k + 5] = -0.16 + 0.12 * Math.random(); array[k + 6] = -0.9 + 1.9 * Math.random();
      array[k + 7] = LONGEST * (0.55 + 0.45 * Math.random());
      array[k + 8] = tint.x; array[k + 9] = tint.y; array[k + 10] = tint.z; array[k + 11] = Math.random();
      this.head = (this.head + 1) % (this.burst * 2);
    }
    this.data.needsUpdate = true;
    this.last = this.uTime.value + LONGEST;
  }

  update(time: number, ship: Vector3): void {
    this.uTime.value = time;
    this.visible = time < this.last;
    this.position.copy(ship);
  }

  wipe(): void {
    this.data.array.fill(0);
    this.data.needsUpdate = true;
    this.last = 0;
    this.visible = false;
  }
}

/** Lasca comprida de três lados, com a ponta de trás mais curta. */
function splinter(): InstancedBufferGeometry {
  const [tip, end] = [new Vector3(0, 0, 1), new Vector3(0, 0, -0.55)];
  const ring = [0, 1, 2].map((i) => new Vector3(Math.cos(i * 2.1) * 0.26, Math.sin(i * 2.1) * 0.15, 0));
  const pos: number[] = [], normal: number[] = [];
  for (let i = 0; i < 3; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % 3]];
    for (const [p, q, r] of [[a, b, tip], [b, a, end]]) {
      const n = new Vector3().crossVectors(q.clone().sub(p), r.clone().sub(p)).normalize();
      for (const v of [p, q, r]) pos.push(v.x, v.y, v.z), normal.push(n.x, n.y, n.z);
    }
  }
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  return geometry;
}

const VERTEX = /* glsl */ `
attribute vec4 aFrom, aTo, aLook;
uniform float uTime;
varying vec3 vN, vView;
flat varying vec4 vTint; // cor e quanto já virou luz
mat3 spin(vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return mat3(c) + (1.0 - c) * outerProduct(k, k) + s * mat3(0.0, k.z, -k.y, -k.z, 0.0, k.x, k.y, -k.x, 0.0);
}
void main() {
  float luck = aLook.w, t = (uTime - aFrom.w) / max(aTo.w, 1e-3);
  vTint = vec4(aLook.rgb, smoothstep(0.35, 1.0, t));
  if (t >= 1.0 || aTo.w == 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Abre para fora e depois é puxado, cada vez mais depressa.
  vec3 open = normalize(vec3(aFrom.xy - aTo.xy * 0.3, 0.2) + 1e-3);
  vec3 way = aTo.xyz - aFrom.xyz, at = aFrom.xyz + way * t * t + open * sin(3.1416 * sqrt(t)) * (0.25 + 0.45 * luck);
  mat3 turn = spin(normalize(vec3(luck - 0.5, fract(luck * 17.0) - 0.5, fract(luck * 53.0) - 0.3)), luck * 40.0 + t * 7.0);
  float size = (0.09 + 0.14 * fract(luck * 91.0)) * smoothstep(1.0, 0.75, t);
  vec3 corner = turn * position * size;
  // Quanto mais depressa, mais esticado na direção em que vai.
  corner += way * dot(corner, way) / dot(way, way) * 2.5 * t * t;
  vec4 world = modelMatrix * vec4(at + corner, 1.0);
  vN = turn * normal;
  vView = world.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vN, vView;
flat varying vec4 vTint;
${MIRROR_GLSL}
void main() {
  vec3 n = normalize(vN), v = normalize(vView), away = reflect(v, n), h = normalize(SUN - v);
  // Vidro fino: a cor do que se vê através dele, o reflexo por cima e a faísca do sol.
  vec3 color = vTint.rgb * (around(refract(v, n, 0.66), 2.0) * 0.8 + uSun * (0.25 + 0.5 * max(dot(n, SUN), 0.0)));
  color = mix(color, around(away, 1.0) + studio(away, 0.0) * 2.0, 0.06 + 0.94 * fresnel(-dot(n, v)));
  color += uSun * pow(max(dot(n, h), 0.0), 60.0) * 6.0;
  gl_FragColor = vec4(mix(color, vTint.rgb * 1.8 + 0.15, vTint.a), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
