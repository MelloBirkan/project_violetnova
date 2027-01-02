import { InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';
import type { Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import { SLOTS } from '../kit/arches';
import { TONES_GLSL, type Weather } from '../kit/clouds';
import { AIR_GLSL } from '../kit/sky';
import { PULSE } from './amber';

/** Novelos ao pé de cada portal, por nível de qualidade. */
const TUFTS: Record<Tier, number> = { 0: 5, 1: 7, 2: 10 };
/** Na folha de nuvens: as do lado esquerdo do voo e as do direito. */
const NAMES = ['banco-2-e', 'banco-3-e', 'banco-2-d', 'banco-3-d'];

/** A névoa baixa em que o pé dos portais some: cor de ouro, acesa de laranja perto dos cristais. Um desenho só. */
export class Mist {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly each: number;
  /** Por novelo: desenho na folha, quanto é aceso, número da peça do portal e altura do mar ali. */
  private readonly card: InstancedBufferAttribute;
  private readonly sprites = { value: NAMES.map(() => new Vector4()) };
  /** Altura de cada desenho, em fração da largura. */
  private readonly tall: number[] = [];
  private readonly matrix = new Matrix4();

  constructor(private readonly weather: Weather) {
    this.each = TUFTS[weather.tier];
    const count = SLOTS * this.each;
    this.card = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const geometry = new PlaneGeometry();
    geometry.setAttribute('card', this.card);
    this.mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...weather.air.uniforms, ...weather.uniforms, uSprites: this.sprites },
        vertexShader: /* glsl */ `
        attribute vec4 card;
        uniform vec4 uSprites[${NAMES.length}]; uniform float uTime;
        varying vec2 vAt; varying vec3 vRay; varying vec3 vCard;
        ${PULSE}
        void main() {
          vec4 at = uSprites[int(card.x + 0.5)];
          vAt = mix(at.xy, at.zw, vec2(uv.x, 1.0 - uv.y));
          vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
          p.x += 0.35 * sin(uTime * 0.3 + instanceMatrix[3].x + instanceMatrix[3].z);
          vRay = p.xyz - cameraPosition;
          // Some antes de encher a tela.
          vCard = vec3(card.y * pulse(card.z), smoothstep(3.0, 11.0, -vRay.z), p.y - card.w);
          vec4 eye = viewMatrix * p;
          gl_Position = projectionMatrix * eye;
          // Para o teste de profundidade ele está um pouco mais perto: nenhuma quina de pedra o corta ao meio.
          vec4 front = projectionMatrix * vec4(eye.xy, min(eye.z + 3.0, -0.5), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
        }`,
        fragmentShader: /* glsl */ `
        uniform sampler2D uLit, uCover;
        varying vec2 vAt; varying vec3 vRay; varying vec3 vCard;
        ${AIR_GLSL}
        ${TONES_GLSL}
        void main() {
          float cover = texture2D(uCover, vAt).r * vCard.y * smoothstep(-0.5, 0.7, vCard.z);
          if (cover < 0.004) discard;
          float lit = texture2D(uLit, vAt).r;
          vec3 c = cloud(0.86, lit) + vec3(1.0, 0.34, 0.05) * vCard.x * (0.35 + 0.65 * lit);
          gl_FragColor = vec4(throughAir(c, vRay, 4.0), cover * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
      count,
    );
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
  }

  async load(): Promise<void> {
    const sheet = await this.weather.load();
    NAMES.forEach((name, i) => {
      this.sprites.value[i].set(...(sheet[name].at as [number, number, number, number]));
      this.tall[i] = sheet[name].shape[0];
    });
  }

  /** Assenta os novelos ao pé do portal `g`, cuja peça é `id`, na linha em que a rocha entra no mar. */
  settle(g: Gate, id: number, ground: (x: number, z: number) => number): void {
    const rand = rng(g.look * 2 ** 31);
    const first = (g.index % SLOTS) * this.each;
    for (let k = 0; k < this.each; k++) {
      const x = ((k + 0.2 + 0.6 * rand()) / this.each - 0.5) * 36;
      const deep = g.y - ground(x, 5 - g.z);
      // Até onde a rocha avança ali: a conta é a da escultura, em scripts/saturno-portais.py.
      const z = Math.min(7.4, 1.9 + 4 * MathUtils.smoothstep(Math.abs(x), 2.4, 5.5) + 0.35 * Math.max(0, deep - 4.5)) + rand();
      const sea = ground(x, z - g.z);
      const which = (x > 0 ? 2 : 0) + Math.floor(rand() * 2);
      const wide = 11 + 8 * rand();
      // No meio ela não sobe além da soleira: a borda do vão tem que aparecer.
      const tall = Math.min(wide * this.tall[which] * (0.9 + 0.3 * rand()), Math.abs(x) < 9 ? (deep - 2.5) / 0.75 : Infinity);
      this.mesh.setMatrixAt(first + k, this.matrix.makeScale(wide, tall, 1).setPosition(x, sea + tall * 0.25, z - g.z));
      this.card.setXYZW(first + k, which, 0.55 * rand() ** 1.5, id, sea);
    }
    this.mesh.instanceMatrix.needsUpdate = this.card.needsUpdate = true;
  }
}
