import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedMesh,
  LinearFilter,
  MathUtils,
  Matrix4,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  Vector4,
} from 'three';
import type { Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import { SLOTS } from '../kit/arches';
import { TONES_GLSL, type Weather } from '../kit/clouds';
import { AIR_GLSL } from '../kit/sky';
import { PULSE } from './amber';
import { RING_SHADE } from './rings';

/** Cartões ao pé de cada portal, por nível de qualidade. */
const TUFTS: Record<Tier, number> = { 0: 5, 1: 8, 2: 12 };
/** Na folha de nuvens: as do lado esquerdo do voo e as do direito. Mais fiapo que novelo: fila de bolas não é névoa. */
const NAMES = ['nevoa-1-e', 'nevoa-2-e', 'banco-3-e', 'nevoa-1-d', 'nevoa-2-d', 'banco-3-d'];

/** Colunas de cada cartão: o pé dele acompanha a onda que passa na frente. */
const COLUMNS: Record<Tier, number> = { 0: 5, 1: 10, 2: 14 };
/** Metros entre os pontos do relevo do mar que o cartão lê, e quantos são de través e ao longo do voo. */
const SWELL = { cell: 2, side: 64, along: 256 };
/** Quantos metros à frente do cartão a crista da onda é procurada. */
const CRESTS = [1.5, 3.5, 6, 9.5, 14, 20, 28];
/** Metros que cada cartão sobe além do mar do lugar dele, para passar por cima das cristas da frente. */
const LIFT = 0.5;

/** `float swell(vec2 p)`: a altura do topo do mar no ponto (x, z) do mundo. O uniforme vem de `Mist.uniforms`. */
export const SWELL_GLSL = /* glsl */ `
uniform sampler2D uSwell;
float swell(vec2 p) { return textureLod(uSwell, p * vec2(${(1 / (SWELL.cell * SWELL.side)).toFixed(7)}, ${(1 / (SWELL.cell * SWELL.along)).toFixed(7)}), 0.0).r; }
`;

type Ground = (x: number, z: number) => number;

/** A névoa baixa em que o pé dos portais some: cor de ouro, acesa de laranja perto dos cristais. Um desenho só. */
export class Mist {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly each: number;
  /** Por cartão: desenho na folha mais o tom (de 0 a 0,9), quanto é aceso e número da peça do portal. */
  private readonly card: InstancedBufferAttribute;
  private readonly sprites = { value: NAMES.map(() => new Vector4()) };
  /** Altura de cada desenho, em fração da largura. */
  private readonly tall: number[] = [];
  private readonly matrix = new Matrix4();
  /** O relevo do mar. A rocha também o lê, para se desfazer na linha certa. */
  readonly uniforms = { uSwell: { value: null as DataTexture | null } };

  constructor(private readonly weather: Weather) {
    this.each = TUFTS[weather.tier];
    const count = SLOTS * this.each;
    this.card = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const geometry = new PlaneGeometry(1, 1, COLUMNS[weather.tier], 1);
    geometry.setAttribute('card', this.card);
    this.mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...weather.air.uniforms, ...weather.uniforms, ...this.uniforms, uSprites: this.sprites },
        vertexShader: /* glsl */ `
        attribute vec3 card;
        uniform vec4 uSprites[${NAMES.length}]; uniform float uTime;
        varying vec2 vAt, vTone; varying vec3 vRay, vCard;
        ${PULSE}${SWELL_GLSL}${RING_SHADE}
        void main() {
          vec4 at = uSprites[int(card.x)];
          vAt = mix(at.xy, at.zw, vec2(uv.x, 1.0 - uv.y));
          vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
          p.x += 0.35 * sin(uTime * 0.3 + instanceMatrix[3].x + instanceMatrix[3].z);
          vRay = p.xyz - cameraPosition;
          // Até que altura a onda do mar tapa esta coluna do cartão, no lugar dele e no caminho até a câmera: é dali que ele se
          // desfaz. Pela altura só do próprio lugar, a crista mais à frente o cortava como faca.
          float far = length(vRay.xz), hidden = swell(p.xz);
          float crests[${CRESTS.length}] = float[](${CRESTS.map((d) => d.toFixed(1)).join(', ')});
          for (int i = 0; i < ${CRESTS.length}; i++) {
            float s = min(crests[i] / far, 0.8);
            hidden = max(hidden, (swell(p.xz - vRay.xz * s) - cameraPosition.y * s) / (1.0 - s));
          }
          // Ela tem o sol que o mar tem ali: no escuro de quem o olha de cima, um fiapo aceso seria um risco claro.
          vTone = vec2(fract(card.x), clamp(seaShade(p.xz, 1.5), 0.5, 1.0));
          // Some antes de encher a tela.
          vCard = vec3(card.y * pulse(card.z), smoothstep(3.0, 14.0, -vRay.z), p.y - hidden);
          vec4 eye = viewMatrix * p;
          gl_Position = projectionMatrix * eye;
          // Para o teste de profundidade ele está um pouco mais perto: nenhuma quina de pedra o corta ao meio.
          vec4 front = projectionMatrix * vec4(eye.xy, min(eye.z + 3.0, -0.5), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
        }`,
        fragmentShader: /* glsl */ `
        uniform sampler2D uLit, uCover;
        varying vec2 vAt, vTone; varying vec3 vRay, vCard;
        ${AIR_GLSL}
        ${TONES_GLSL}
        void main() {
          float cover = min(1.0, 1.7 * texture2D(uCover, vAt).r) * vCard.y * smoothstep(0.0, 1.3, vCard.z);
          if (cover < 0.004) discard;
          float lit = texture2D(uLit, vAt).r * vTone.y;
          vec3 c = cloud(vTone.x, lit) + vec3(1.0, 0.34, 0.05) * vCard.x * (0.35 + 0.65 * lit);
          gl_FragColor = vec4(throughAir(c, vRay, 4.0), cover * 0.9);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
      count,
    );
    this.mesh.frustumCulled = false;
    // Antes do jorro da batida, que acontece mais perto da câmera.
    this.mesh.renderOrder = -0.6;
    for (let i = 0; i < count; i++) this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
  }

  async load(): Promise<void> {
    const sheet = await this.weather.load();
    NAMES.forEach((name, i) => {
      this.sprites.value[i].set(...(sheet[name].at as [number, number, number, number]));
      this.tall[i] = sheet[name].shape[0];
    });
  }

  /** O topo do mar num ladrilho pequeno, para a placa de vídeo. */
  private swell(ground: Ground): DataTexture {
    const { cell, side, along } = SWELL;
    const h = new Uint16Array(side * along);
    // O relevo se repete só ao longo do voo nesta largura: a beirada de través fica longe do que qualquer cartão lê.
    for (let j = 0; j < along; j++) for (let i = 0; i < side; i++) h[j * side + i] = DataUtils.toHalfFloat(ground((i < side / 2 ? i + 0.5 : i + 0.5 - side) * cell, (j + 0.5) * cell));
    const map = new DataTexture(h, side, along, RedFormat, HalfFloatType);
    map.minFilter = map.magFilter = LinearFilter;
    map.wrapS = map.wrapT = RepeatWrapping;
    map.needsUpdate = true;
    return this.weather.assets.keep(map);
  }

  /** Assenta os cartões ao pé do portal `g`, cuja peça é `id`, na linha em que a rocha entra no mar. */
  settle(g: Gate, id: number, ground: Ground): void {
    this.uniforms.uSwell.value ??= this.swell(ground);
    const rand = rng(g.look * 2 ** 31);
    const first = (g.index % SLOTS) * this.each;
    for (let k = 0; k < this.each; k++) {
      // Um banco em cada ponta esconde a quina em que a rocha entra no mar. Dos outros, um em cada três é um novelo, menor e mais
      // aceso, e o resto são fiapos compridos que se cruzam e fecham a linha.
      const end = k === 0 ? -1 : k === this.each - 1 ? 1 : 0;
      const puff = !end && k % 3 === 2;
      const x = end ? end * (19.5 + 2 * rand()) : puff ? (rand() - 0.5) * 42 : ((k + rand()) / this.each - 0.5) * 44;
      const deep = g.y - ground(x, 5 - g.z);
      // Até onde a rocha pode avançar ali: a conta é a da escultura, em scripts/saturno-portais.py.
      const z = Math.min(8.4, 2.25 + 4 * MathUtils.smoothstep(Math.abs(x), 2.4, 5.5) + 0.35 * Math.max(0, deep - 4.5)) + rand() * (puff ? 0.6 : 1.5);
      const sea = ground(x, z - g.z);
      const which = (x > 0 ? 3 : 0) + (puff || end ? 2 : Math.floor(rand() * 2));
      const wide = end ? 13 + 5 * rand() : puff ? 5 + 7 * rand() ** 2 : 18 + 12 * rand();
      // No meio ela não sobe além da soleira: a borda do vão tem que aparecer.
      const tall = Math.min(wide * this.tall[which] * (puff || end ? 1 : 1.1 + 0.3 * rand()), Math.abs(x) < 9 ? (deep - 3) / 0.75 : Infinity);
      // O sol vem da esquerda: à direita ela já está na sombra da rocha.
      const tone = 0.46 + 0.3 * MathUtils.smoothstep(-x, -8, 16) + 0.15 * rand();
      this.mesh.setMatrixAt(first + k, this.matrix.makeScale(wide, tall, 1).setPosition(x, sea + LIFT + tall * (puff || end ? 0.12 : 0.22), z - g.z));
      this.card.setXYZ(first + k, which + tone, 0.4 * rand() ** 2, id);
    }
    this.mesh.instanceMatrix.needsUpdate = this.card.needsUpdate = true;
  }
}
