import { DynamicDrawUsage, Float32BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, ShaderMaterial, Vector4 } from 'three';
import type { Frame, Part } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import type { Weather } from '../kit/clouds';
import { AIR_GLSL } from '../kit/sky';

/** Portais com névoa ao pé: os outros estão tão longe que o ar já os apagou. */
const GATES = 4;
/** Tufos por portal, em cada nível. */
const TUFTS = [7, 11, 16];
/** Os desenhos da folha de nuvens, dois para cada lado do voo. */
const SPRITES = ['nevoa-1-e', 'nevoa-2-e', 'nevoa-1-d', 'nevoa-2-d'];
/** Números por tufo: posição e sorte; largura, altura, desenho e quanto cobre. */
const CARD = 8;

/** Névoa rasteira ao pé dos portais: esconde a linha em que o gelo entra no mar. */
export class Mist implements Part {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly cells = { value: SPRITES.map(() => new Vector4()) };
  /** Altura de cada desenho, em fração da largura. */
  private shapes: number[] = [];
  private readonly gates: (Gate | undefined)[] = Array(GATES);
  private readonly each: number;

  constructor(private readonly weather: Weather, private readonly ground: (x: number, z: number) => number) {
    this.each = TUFTS[weather.tier];
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(GATES * this.each * CARD), CARD).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    ['aSpot', 'aLook'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = GATES * this.each;
    this.root = new Mesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...weather.uniforms, ...weather.air.uniforms, uCells: this.cells },
        vertexShader: /* glsl */ `
        attribute vec4 aSpot, aLook;
        uniform vec4 uCells[${SPRITES.length}]; uniform float uTime;
        varying vec2 vAt; varying vec3 vRay; varying float vThick, vRise;
        void main() {
          float sway = sin(uTime * 0.5 + aSpot.w * 40.0);
          vec3 p = aSpot.xyz + vec3((position.x - 0.5 + 0.03 * sway) * aLook.x, position.y * aLook.y * (1.0 + 0.06 * sway), 0.0);
          vec4 cell = uCells[int(aLook.z)];
          vAt = mix(cell.xy, cell.zw, vec2(position.x, 1.0 - position.y));
          vRise = position.y;
          vRay = p - cameraPosition;
          vThick = aLook.w * smoothstep(3.0, 10.0, -vRay.z);
          vec4 eye = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * eye;
          // Para decidir quem está na frente, ela conta 4 m mais perto: o gelo não a corta numa linha.
          vec4 front = projectionMatrix * vec4(eye.xy, min(eye.z + 4.0, -0.5), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
        }`,
        fragmentShader: /* glsl */ `
        uniform sampler2D uLit, uCover;
        varying vec2 vAt; varying vec3 vRay; varying float vThick, vRise;
        ${AIR_GLSL}
        void main() {
          // Lido borrado: o desenho de nuvem vira só névoa, sem gomo nem beirada.
          // Embaixo ele se desfaz aos poucos sobre o mar.
          float cover = texture2D(uCover, vAt, 4.0).r * vThick * smoothstep(0.0, 0.35, vRise);
          if (cover < 0.004) discard;
          vec3 color = mix(vec3(0.012, 0.024, 0.058), vec3(0.085, 0.165, 0.28), texture2D(uLit, vAt, 3.0).r);
          gl_FragColor = vec4(throughAir(color, vRay, 4.0), cover);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
    );
    this.root.frustumCulled = false;
    this.root.renderOrder = -0.6;
  }

  async load(): Promise<void> {
    const sheet = await this.weather.load();
    SPRITES.forEach((name, i) => this.cells.value[i].set(...(sheet[name].at as [number, number, number, number])));
    this.shapes = SPRITES.map((name) => sheet[name].shape[0]);
  }

  update({ gates, camera }: Frame): void {
    let ahead = 0;
    for (const g of gates) {
      if (-g.z > camera.position.z) continue;
      const slot = g.index % GATES;
      if (this.gates[slot] !== g) this.settle((this.gates[slot] = g), slot);
      if (++ahead === GATES) break;
    }
  }

  /** Assenta os tufos ao pé de um portal: os do meio rentes à parede, os outros adiante dos blocos da frente, e todos mais baixos que o vão. */
  private settle(g: Gate, slot: number): void {
    const rand = rng(g.look * 2 ** 31);
    const to = this.buffer.array;
    for (let k = 0; k < this.each; k++) {
      const x = ((k + rand()) / this.each - 0.5) * 44;
      const z = 3.4 + 6 * Math.min(1, Math.max(0, Math.abs(x) - 2.5) / 4) + (Math.abs(x) < 6 ? 2 : 8) * rand() ** 2;
      const wide = 13 + 14 * rand();
      const shape = (x > 0 ? 2 : 0) + (k & 1);
      const tall = Math.min(this.shapes[shape] * wide * (1.15 + 0.5 * rand()), Math.abs(x) < 9 ? Math.max(1.2, g.y - 2.8) : 9);
      to.set([x, this.ground(x, z - g.z) - 0.15 * tall, z - g.z, rand(), wide, tall, shape, (0.4 + 0.6 * rand()) * (1 - 0.5 * Math.max(0, Math.abs(x) - 13) / 9)], (slot * this.each + k) * CARD);
    }
    this.buffer.needsUpdate = true;
  }
}
