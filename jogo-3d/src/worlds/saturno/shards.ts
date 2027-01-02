import {
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  ShaderMaterial,
  type Vector3,
} from 'three';
import { CFG } from '../../config';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import { AIR_GLSL, type Air } from '../kit/sky';
import { AMBER } from './amber';

/** Números por lasca: de onde sai (x, y, z, hora), voo (velocidade e sorte) e tamanho (comprimento, grossura, calor, vida). */
const STRIDE = 12;
const NEVER = 1e9;

const between = (a: number, b: number) => a + (b - a) * Math.random();

/** Lascas de cristal: saem acesas do portal que se parte, giram e esfriam enquanto caem. O processador só escreve no nascimento. */
export class Shards {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly amount: number;
  private readonly uTime = { value: 0 };
  private head = 0;
  /** Quando a última some: depois disso não há o que desenhar. */
  private last = 0;
  private speed = 0;

  constructor(tier: Tier, air: Air, gravity: number) {
    this.amount = [0.28, 0.65, 1][tier];
    const count = Math.round(230 * this.amount);
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(count * STRIDE), STRIDE).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    const geometry = new InstancedBufferGeometry();
    // Um toco de cristal: os lados e dois topos.
    geometry.setAttribute('position', new CylinderGeometry(0.5, 1, 2, tier ? 5 : 3).toNonIndexed().attributes.position);
    ['aBorn', 'aFly', 'aSize'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = count;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        uniforms: { ...air.uniforms, uTime: this.uTime },
        vertexShader: /* glsl */ `
        attribute vec4 aBorn, aFly, aSize;
        uniform float uTime;
        varying vec3 vRay, vBody; varying vec2 vHeat;
        void main() {
          float t = uTime - aBorn.w, k = t / aSize.w;
          vec3 luck = fract(aFly.w * vec3(17.0, 53.0, 91.0));
          // Cada uma com a sua grossura, e os topos partidos em rampa.
          vec3 q = position * vec3(aSize.y * (0.6 + 0.8 * luck.x), aSize.x, aSize.y);
          q.y += dot(position.xz, luck.yz - 0.5) * (1.0 + position.y) * aSize.x * 0.9 + position.x * (luck.x - 0.5) * aSize.x;
          vBody = position * vec3(0.5, 1.0, 0.5) + 7.0 * luck;
          vec3 axis = normalize(luck.zxy - 0.5 + 0.02);
          float turn = (3.0 + 11.0 * luck.y) * t + 6.0 * luck.z, c = cos(turn), s = sin(turn);
          q = q * c + cross(axis, q) * s + axis * dot(axis, q) * (1.0 - c);
          vec3 p = aBorn.xyz + aFly.xyz * t - vec3(0.0, ${(gravity / 2).toFixed(4)} * t * t, 0.0);
          // Some ao entrar no mar de nuvens, e antes de passar colada na câmera, onde seria uma placa lisa tapando a tela.
          q *= smoothstep(-1.2, 0.2, p.y) * (1.0 - smoothstep(0.8, 1.0, k)) * smoothstep(1.5, 8.0, distance(p, cameraPosition));
          vRay = p + q - cameraPosition;
          vHeat = vec2(aSize.z * exp(-0.8 * t * (0.6 + 0.8 * luck.x)), position.y * 0.5 + 0.5);
          gl_Position = t < 0.0 || k > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p + q, 1.0);
        }`,
        fragmentShader: /* glsl */ `
        varying vec3 vRay, vBody; varying vec2 vHeat;
        ${AIR_GLSL}
        ${AMBER}
        void main() {
          vec3 n = normalize(cross(dFdx(vRay), dFdy(vRay))), eye = normalize(vRay);
          vec3 r = reflect(eye, n), sun = vec3(${SUN_DIR.toArray().map((x) => x.toFixed(5)).join(', ')});
          // O fogo mora na ponta que se partiu, e de raspão o corpo é mais fino: o resto é âmbar escuro, com as paredes do fundo.
          // Frio, ele ainda deixa passar o sol, que as paredes do fundo juntam em riscos.
          float thin = 1.0 - abs(dot(n, eye)), back = walls(vBody + 0.3 * eye);
          float lit = vHeat.x * (0.3 + 0.4 * vHeat.y + 0.35 * back) + 0.2 * thin + 0.34 * back * back / (1.0 + 2.0 * vHeat.x);
          // O sol só estala na face que está de jeito, e sai da cor do âmbar: branco, ela seria um papel.
          vec3 c = amber(min(1.0, lit)) + vec3(0.9, 0.55, 0.28) * 0.35 * thin * thin * thin + vec3(4.5, 2.4, 0.8) * pow(max(dot(r, sun), 0.0), 50.0);
          gl_FragColor = vec4(throughAir(c, vRay, 4.0), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.reset();
  }

  graze(ship: Vector3, side: 'up' | 'down'): void {
    const s = side === 'up' ? 1 : -1;
    for (let i = 0; i < 18 * this.amount; i++)
      this.put(between(-1.3, 1.3), ship.y + s * (CFG.ship.hit[1] / 2 + 0.2), ship.z - between(0, 1.5), between(-4, 4), -s * between(0.5, 4), -this.speed * between(0.55, 0.95), between(0.05, 0.13), 1.2);
  }

  /** `count` lascas saem da volta de `at`, mais depressa perto dele. */
  burst(at: Vector3, count: number): void {
    for (let i = 0; i < count * this.amount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = between(1, 9) * Math.sqrt(Math.random());
      const power = between(4, 15) * (1 - r / 14);
      this.put(at.x + Math.cos(a) * r, Math.max(0.3, at.y + Math.sin(a) * r), at.z + between(-2, 2), Math.cos(a) * power, Math.sin(a) * power + between(0, 6), -this.speed * between(0.1, 0.75), 0.09 + 0.45 * Math.random() ** 2, 2.6);
    }
  }

  private put(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const born = this.uTime.value;
    this.buffer.array.set([x, y, z, born, vx, vy, vz, Math.random(), size, size * between(0.18, 0.4), between(0.8, 1.15), life], this.head * STRIDE);
    this.head = (this.head + 1) % this.mesh.geometry.instanceCount;
    this.last = Math.max(this.last, born + life);
    this.buffer.needsUpdate = true;
  }

  update(f: Frame): void {
    this.uTime.value = f.time;
    this.speed = f.phase === 'dead' ? 0 : f.speed;
    this.mesh.visible = f.time < this.last;
  }

  reset(): void {
    this.last = 0;
    for (let i = 3; i < this.buffer.array.length; i += STRIDE) this.buffer.array[i] = NEVER;
    this.buffer.needsUpdate = true;
  }
}
