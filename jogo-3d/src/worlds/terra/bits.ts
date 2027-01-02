import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Points,
  ShaderMaterial,
  Vector2,
  type IUniform,
  type Vector3,
} from 'three';
import { CFG, physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';

const G = physicsFor(worldOf('terra')).gravity;
/** Números por pedaço: nascimento (x, y, z, hora), voo (velocidade e freio do ar), jeito (tamanho, desenho, giro, hora em que para). */
const STRIDE = 12;
const NEVER = 1e9;
/** Altura em que o jato para de arrancar capim. */
const REACH = 3.6;
/** Quanto tempo o que caiu continua no chão, e quanto o pó leva para sumir. */
const REST = 2.5;
const SETTLE = 1.7;

/** Desenhos de pedacos.webp, em ordem: primeiro e quantos. Os mesmos de scripts/terra-campo.py. */
const CLOD = [0, 3];
const TUFT = [3, 3];
const LEAF = [6, 3];
const STONE = [9, 3];
const DUST = [12, 2];
const BLADE = [14, 2];

/** O que o ar faz com cada coisa: quanto freia, por segundo. Terra e pedra seguem quase retas; folha e capim param no ar e descem flutuando. */
const DRAG = { heavy: 0.5, light: 3.4, dust: 2.6 };

const between = (a: number, b: number) => a + (b - a) * Math.random();

/** Terra, capim, folhas, lascas e pó: uma chamada de desenho, e nenhuma quando nada voa. O processador só escreve no nascimento. */
export class Bits implements Part {
  readonly root = new Group();
  private readonly uTime = { value: 0 };
  private readonly uAtlas: IUniform = { value: null };
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly flying: Mesh;
  private readonly amount: number;
  private head = 0;
  private last = 0;
  private speed = 0;
  private owed = 0;
  private stale = true;

  constructor(tier: Tier, private readonly assets: Assets) {
    this.amount = [0.4, 0.7, 1][tier];
    const count = Math.round(420 * this.amount);
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(count * STRIDE), STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    this.buffer.onUpload(() => (this.stale = false));
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    ['aBorn', 'aFly', 'aLook'].forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    geometry.instanceCount = count;
    const material = new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uTime: this.uTime, uAtlas: this.uAtlas }, vertexShader: VERTEX, fragmentShader: FRAGMENT });
    this.flying = new Mesh(geometry, material);
    this.flying.frustumCulled = false;
    this.flying.renderOrder = 6;
    this.root.add(this.flying, pollen(tier, this.uTime));
    this.reset();
  }

  async load(): Promise<void> {
    this.uAtlas.value = await this.assets.texture('pedacos.webp', { color: true });
  }

  /** Raspão na ruína: lascas, pó claro e folhas de hera. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    const s = side === 'up' ? 1 : -1;
    const y = ship.y + s * (CFG.ship.hit[1] / 2 + 0.25);
    const from = (): Spot => [between(-1.1, 1.1), y, ship.z - between(0, 1)];
    // Os pedaços acompanham a nave por um instante, senão somem da tela num piscar.
    const along = () => -this.speed * between(0.6, 1);
    this.throw(44, STONE, [0.16, 0.44], DRAG.heavy, from, () => [between(-3.5, 3.5), -s * between(0.2, 3), along()]);
    this.throw(34, LEAF, [0.24, 0.46], DRAG.light, from, () => [between(-6, 6), -s * between(0.5, 5), along() * 1.6]);
    this.throw(14, DUST, [0.5, 1.2], DRAG.dust, from, () => [between(-3, 3), -s * between(0, 1.5), along() * 1.5]);
  }

  /** Batida: no chão voam terra e capim; na ruína, pedra, pó e hera. */
  burst(at: Vector3): void {
    // No chão o meio da nave fica a 0,85 m; acima disso, o que ela acertou foi pedra.
    const low = at.y < 1.15;
    const front = at.z - CFG.ship.visual[2] * (low ? 0.3 : 0.5);
    const from = (): Spot => [between(-1.5, 1.5), low ? 0.15 : Math.max(0.2, at.y + between(-0.7, 0.7)), front + between(-0.9, 0.9)];
    /** Abre em leque: para cima e para a frente no chão, de volta para a câmera na pedra. */
    const fan = (power: number, up: number) => (): Spot => {
      const a = Math.random() * Math.PI * 2;
      const p = power * between(0.2, 1);
      return [Math.cos(a) * p, up * between(0.25, 1), low ? Math.sin(a) * p * 0.6 - 0.45 * power : Math.abs(Math.sin(a)) * p * 0.6];
    };
    this.throw(low ? 90 : 44, low ? CLOD : STONE, low ? [0.1, 0.65] : [0.08, 0.42], DRAG.heavy, from, fan(7, 13));
    this.throw(low ? 70 : 34, low ? BLADE : LEAF, [0.12, 0.28], DRAG.light, from, fan(13, 19));
    if (low) this.throw(56, TUFT, [0.25, 0.7], DRAG.heavy * 1.6, from, fan(7, 13));
    this.throw(low ? 34 : 26, DUST, [0.8, 2.2], DRAG.dust, from, fan(8, low ? 9 : 6), low ? 1 : 0);
  }

  /** A ruína se parte em `at`: lascas, hera e pó saem de toda a volta do golpe. Os blocos que caem são do portal. */
  shatter(at: Vector3): void {
    const from = (): Spot => {
      const [a, r] = [Math.random() * Math.PI * 2, Math.sqrt(Math.random())];
      return [at.x + Math.cos(a) * r * 6, Math.max(0.2, at.y + Math.sin(a) * r * 5), at.z + between(-2, 2)];
    };
    const fly = (): Spot => [between(-7, 7), between(-1, 8), between(-4, 5)];
    this.throw(46, STONE, [0.1, 0.55], DRAG.heavy, from, fly);
    this.throw(54, LEAF, [0.12, 0.28], DRAG.light, from, fly);
    this.throw(40, DUST, [1, 2.8], DRAG.dust, from, fly);
  }

  reset(): void {
    this.last = this.owed = 0;
    this.stale = true;
    const { array } = this.buffer;
    for (let i = 3; i < array.length; i += STRIDE) array[i] = NEVER;
    this.buffer.clearUpdateRanges();
    this.buffer.needsUpdate = true;
  }

  update(f: Frame): void {
    this.uTime.value = f.time;
    this.speed = f.phase === 'dead' ? 0 : f.speed;
    this.flying.visible = f.time < this.last;
    // Passando baixo com o motor ligado, o jato arranca capim.
    if (!f.thrust || f.ship.y > REACH || f.phase === 'dead') return;
    this.owed += f.dt * 110 * this.amount * (1.1 - f.ship.y / REACH);
    for (; this.owed >= 1; this.owed--) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.throw(1 / this.amount, BLADE, [0.25, 0.6], DRAG.light, () => [side * between(0.8, 3), 0.3, f.ship.z - between(-1, 5)], () => [side * between(2, 9), between(5, 17), -this.speed * between(0.7, 1.1)]);
    }
  }

  private throw(count: number, [first, kinds]: number[], [small, large]: number[], drag: number, from: () => Spot, speed: () => Spot, soil = 0): void {
    const now = this.uTime.value;
    for (let i = Math.round(count * this.amount); i > 0; i--) {
      const [x, y, z] = from();
      const v = speed();
      const dust = first === DUST[0];
      const stop = dust ? SETTLE * between(0.6, 1) : landing(y, v[1], drag);
      const size = small + (large - small) * Math.random() ** 1.8;
      const which = first + (dust ? soil : Math.floor(Math.random() * kinds));
      this.buffer.array.set([x, y, z, now, ...v, drag, size, which, between(-1, 1), stop], this.head * STRIDE);
      if (!this.stale) this.buffer.addUpdateRange(this.head * STRIDE, STRIDE);
      this.head = (this.head + 1) % (this.buffer.array.length / STRIDE);
      this.last = Math.max(this.last, now + stop + REST);
    }
    this.buffer.needsUpdate = true;
  }
}

type Spot = [number, number, number];

/** Segundos até o chão, com o ar freando: não há fórmula direta, então procura pela metade. */
export function landing(y: number, vy: number, drag: number): number {
  const fall = G / drag;
  const high = (t: number) => y - fall * t + ((vy + fall) * (1 - Math.exp(-drag * t))) / drag;
  let [a, b] = [0, 0.5];
  while (high(b) > 0) b *= 2;
  for (let i = 0; i < 20; i++) {
    const m = (a + b) / 2;
    if (high(m) > 0) a = m;
    else b = m;
  }
  return b;
}

const VERTEX = /* glsl */ `
attribute vec4 aBorn, aFly, aLook;
uniform float uTime;
varying vec3 vUv;
varying float vFresh;
void main() {
  float age = uTime - aBorn.w;
  float t = clamp(age, 0.0, aLook.w);
  // Por dentro o calcário é quase branco, e a folha solta pega o sol de frente: no fundo de capim os dois têm de aparecer.
  vFresh = aLook.y > 8.5 && aLook.y < 11.5 ? 2.0 : aLook.y > 5.5 && aLook.y < 8.5 ? 1.25 : 1.0;
  bool dust = aLook.y > 11.5 && aLook.y < 13.5;
  // Com o ar freando, tudo tende à velocidade de queda livre, levado pela brisa.
  vec3 calm = vec3(0.9, dust ? 0.25 : -${G.toFixed(4)} / aFly.w, -0.4);
  vec3 p = aBorn.xyz + calm * t + (aFly.xyz - calm) * (1.0 - exp(-aFly.w * t)) / aFly.w;
  float life = age / aLook.w;
  float size = aLook.x * (dust ? 1.0 + 2.4 * (1.0 - exp(-2.5 * t)) : 1.0);
  float turn = aLook.z * (dust ? 1.0 + 0.5 * t : 6.0 + 11.0 * t);
  // Virando no ar, o pedaço mostra ora a frente, ora a beirada.
  vec2 corner = position.xy * vec2(dust ? 1.0 : 0.25 + 0.75 * abs(cos(aLook.z * 40.0 + 7.0 * t)), 1.0);
  corner = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner * size;
  vUv = vec3((mod(aLook.y, 4.0) + 0.5 + position.x * 0.98) / 4.0, (floor(aLook.y / 4.0) + 0.5 - position.y * 0.98) / 4.0, 1.0);
  vUv.z = dust ? 0.34 * pow(max(0.0, 1.0 - life), 1.5) * smoothstep(0.0, 0.06, life) : 1.0 - smoothstep(aLook.w + ${(REST - 0.5).toFixed(1)}, aLook.w + ${REST.toFixed(1)}, age);
  gl_Position = projectionMatrix * (viewMatrix * vec4(p, 1.0) + vec4(corner, 0.0, 0.0));
  if (age < 0.0 || vUv.z <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec3 vUv;
varying float vFresh;
void main() {
  vec4 c = texture2D(uAtlas, vUv.xy);
  if (c.a < 0.01) discard;
  gl_FragColor = vec4(c.rgb / c.a * vFresh, c.a * vUv.z);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Caixa de ar em volta da câmera onde boiam as sementes: meia largura, altura e comprimento, em metros. */
const AIR = { side: 17, top: 7, long: 52 };

/** Pólen e sementes de dente-de-leão: poucos pontos claros, sempre os mesmos, que dão a volta na caixa. */
function pollen(tier: Tier, uTime: IUniform): Points {
  const count = [24, 46, 64][tier];
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(Array.from({ length: count * 3 }, Math.random), 3));
  const uView = { value: 1 };
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime, uView },
    vertexShader: /* glsl */ `
      uniform float uTime, uView;
      varying float vAlpha;
      void main() {
        float luck = fract(position.x * 61.0 + position.y * 17.0);
        // Cada uma com a sua preguiça: a brisa leva e um sopro fraco sobe e desce.
        vec3 p = position * vec3(${(AIR.side * 2).toFixed(1)}, ${AIR.top.toFixed(1)}, ${AIR.long.toFixed(1)});
        p += vec3(0.5 + 0.5 * luck, 0.0, -0.35) * uTime + vec3(sin(uTime * 0.7 + luck * 40.0), sin(uTime * 0.9 + luck * 70.0), 0.0) * 0.35;
        p.x = mod(p.x, ${(AIR.side * 2).toFixed(1)}) - ${AIR.side.toFixed(1)};
        p.y = 0.5 + p.y;
        p.z = cameraPosition.z - 3.0 - mod(cameraPosition.z - p.z, ${AIR.long.toFixed(1)});
        vec4 seen = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * seen;
        float px = (0.018 + 0.03 * luck * luck) * uView * projectionMatrix[1][1] / gl_Position.w;
        gl_PointSize = clamp(px, 2.0, 0.02 * uView);
        vAlpha = min(1.0, px / 2.0) * (0.35 + 0.65 * abs(sin(uTime * (0.8 + luck) + luck * 30.0))) * smoothstep(2.0, 11.0, -seen.z) * (1.0 - smoothstep(${(AIR.long * 0.55).toFixed(1)}, ${(AIR.long * 0.95).toFixed(1)}, -seen.z));
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vec3(1.5, 1.4, 1.15), vAlpha * 0.75 * max(0.0, 1.0 - dot(p, p)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  const size = new Vector2();
  points.onBeforeRender = (renderer) => (uView.value = renderer.getDrawingBufferSize(size).y / 2);
  return points;
}
