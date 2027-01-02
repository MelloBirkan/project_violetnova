import { InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, ShaderMaterial, Vector4, type Vector3 } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import { SLOTS } from '../kit/arches';
import { TONES_GLSL, type Weather } from '../kit/clouds';
import { RUINS } from '../kit/rock';
import { AIR_GLSL } from '../kit/sky';

/** Bancos de bruma por portal e nuvens de geada por portal partido, por nível de qualidade. */
const BANKS: Record<Tier, number> = { 0: 4, 1: 7, 2: 10 };
const FROST: Record<Tier, number> = { 0: 8, 1: 14, 2: 20 };
/** Segundos que a geada de um cristal partido fica no ar. */
const LINGER = 4.5;
/** Os desenhos da folha de nuvens que servem de bruma e de geada. */
const SPRITES = ['nevoa-1-d', 'nevoa-2-d', 'tufo-1', 'tufo-2'];

/** A bruma que sobe do mar ao pé dos portais e a geada que fica no ar quando um se parte. Um desenho só. */
export class Mist implements Part {
  readonly root: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly banks: number;
  private readonly frost: number;
  /** Por cartão: desenho, quando nasceu (0 = não some), tom e altura do mar ali. */
  private readonly card: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly sprites = { value: SPRITES.map(() => new Vector4()) };
  private now = 0;
  private turn = 0;

  constructor(private readonly weather: Weather, private readonly ground: (x: number, z: number) => number) {
    this.banks = BANKS[weather.tier];
    this.frost = FROST[weather.tier];
    const count = SLOTS * this.banks + RUINS * this.frost;
    this.card = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const geometry = new PlaneGeometry();
    geometry.setAttribute('card', this.card);
    this.root = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...weather.air.uniforms, ...weather.uniforms, uSprites: this.sprites },
        vertexShader: VERTEX,
        fragmentShader: fragment(weather.tier),
      }),
      count,
    );
    this.root.frustumCulled = false;
    this.root.renderOrder = -0.7;
    this.reset();
  }

  async load(): Promise<void> {
    const sheet = await this.weather.load();
    SPRITES.forEach((name, i) => this.sprites.value[i].set(...(sheet[name].at as [number, number, number, number])));
  }

  update(f: Frame): void {
    this.now = f.time;
  }

  /** Assenta a bruma ao pé de um portal: os bancos do meio mais perto da parede, os dos lados mais à frente. */
  settle(g: Gate): void {
    const rand = rng(g.look * 2 ** 31);
    // O vão alto mostra mais parede: a bruma sobe mais por ela.
    const lift = 1 + 0.1 * Math.max(0, g.y - 4);
    let i = (g.index % SLOTS) * this.banks;
    for (let k = 0; k < this.banks; k++, i++) {
      // Um sim, um não, encosta na parede; os outros se espalham à frente, mais largos e mais baixos.
      const low = k % 2;
      const x = ((k + rand()) / this.banks - 0.5) * (low ? 46 : 30);
      const z = 4.4 + 2.2 * rand() + 2.5 * low;
      const sea = this.ground(x, z - g.z);
      const wide = ((low ? 26 : 17) + 10 * rand()) * lift ** 0.7;
      this.put(i, x, sea + ((low ? 0.1 : 0.7) + 0.4 * rand()) * lift, z - g.z, wide, wide * (low ? 0.08 : 0.15) * (0.8 + 0.5 * rand()) * lift ** 0.3);
      this.card.setXYZW(i, k % 2, 0, 0.48 + 0.16 * rand(), sea);
    }
    this.sync();
  }

  /** O cristal partido vira pó de gelo: uma nuvem clara que se abre em anel, com a nave à vista no meio, e fica. */
  splash(at: Vector3, speed: number): void {
    const first = SLOTS * this.banks + this.turn * this.frost;
    this.turn = (this.turn + 1) % RUINS;
    for (let i = 0; i < this.frost; i++) {
      const a = i * 2.4;
      const r = 2.5 + 4.5 * Math.random();
      const size = 2.5 + 3.5 * Math.random();
      this.put(first + i, at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * 0.8, at.z + 2 * Math.random() - 1, size, size, [Math.cos(a) * 7, Math.sin(a) * 4 + 0.5, -speed * 0.12 * Math.random()]);
      this.card.setXYZW(first + i, 2 + (i % 2), this.now + 0.001, 0.97, -99);
    }
    this.sync();
  }

  reset(): void {
    for (let i = SLOTS * this.banks; i < this.root.count; i++) this.root.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    this.sync();
  }

  /** A terceira coluna, que um cartão não usa, diz para onde ele é soprado. */
  private put(i: number, x: number, y: number, z: number, wide: number, tall: number, [u, v, w] = [0, 0, 0]): void {
    this.root.setMatrixAt(i, this.matrix.set(wide, 0, u, x, 0, tall, v, y, 0, 0, w, z, 0, 0, 0, 1));
  }

  private sync(): void {
    this.root.instanceMatrix.needsUpdate = this.card.needsUpdate = true;
  }
}

const VERTEX = /* glsl */ `
attribute vec4 card;
uniform float uTime; uniform vec4 uSprites[${SPRITES.length}];
varying vec2 vAt, vSpot, vIn; varying vec3 vRay; varying vec4 vCard;
void main() {
  vec4 at = uSprites[int(card.x + 0.5)];
  vAt = mix(at.xy, at.zw, vec2(uv.x, 1.0 - uv.y));
  vIn = uv;
  float born = step(0.001, card.y), age = born * (uTime - card.y) / ${LINGER.toFixed(1)};
  float luck = fract(instanceMatrix[3].x * 7.31 + instanceMatrix[3].z * 0.37);
  float sway = sin(uTime * 0.3 + luck * 6.3);
  float size = mix(1.0 + 0.06 * sway, (0.4 + 2.2 * (1.0 - exp(-4.0 * age))) * step(age, 1.0), born);
  vec4 p = instanceMatrix * vec4(position.xy * size, 0.0, 1.0);
  p.xyz += instanceMatrix[2].xyz * (1.0 - exp(-4.0 * age)) * born + vec3(0.5 * sway * (1.0 - born), 0.0, 0.0);
  vRay = p.xyz - cameraPosition;
  float far = length(vRay);
  vCard = vec4(card.z, mix(0.75, 0.42 * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.03, age), born) * smoothstep(mix(3.0, 7.0, born), mix(10.0, 18.0, born), far), p.y - card.w, age);
  vSpot = p.xy * 0.05 + luck * 7.0;
  vec4 eye = viewMatrix * p;
  gl_Position = projectionMatrix * eye;
  // Para o teste de profundidade ele está um pouco mais perto: nenhuma ponta de cristal corta o banco ao meio.
  vec4 front = projectionMatrix * vec4(eye.xy, min(eye.z + 3.0, -0.5), 1.0);
  gl_Position.z = front.z / front.w * gl_Position.w;
}`;

/** Lida um pouco borrada, com a beirada esgarçada pelo desenho miúdo do mar: é bruma, não cúmulo. A folha dobra de tamanho a cada nível. */
const fragment = (tier: Tier) => /* glsl */ `
uniform sampler2D uLit, uCover, uDetail;
varying vec2 vAt, vSpot, vIn; varying vec3 vRay; varying vec4 vCard;
${AIR_GLSL}
${TONES_GLSL}
void main() {
  float fine = texture2D(uDetail, vSpot).r - 0.5;
  float frost = step(0.001, vCard.w);
  float cover = texture2D(uCover, vAt, ${(1 + tier * 0.8).toFixed(1)}).r;
  // O desenho chega à beirada do cartão: some antes dela, senão o banco acaba numa linha reta.
  vec2 rim = smoothstep(0.0, 0.16, min(vIn, 1.0 - vIn));
  cover = smoothstep(0.05, 0.9, cover * (1.0 + 1.8 * fine)) * rim.x * rim.y * vCard.y * smoothstep(-0.4, 1.2, vCard.z);
  if (cover < 0.004) discard;
  float light = clamp(texture2D(uLit, vAt, ${(1 + tier * 0.8).toFixed(1)}).r * (1.0 + 0.9 * fine) + 0.25 * frost, 0.0, 1.0);
  gl_FragColor = vec4(throughAir(cloud(vCard.x, light), vRay, 4.0), cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
