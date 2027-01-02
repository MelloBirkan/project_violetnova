import {
  BackSide,
  BoxGeometry,
  type Data3DTexture,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  MeshDepthMaterial,
  ShaderMaterial,
  Vector3,
} from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { Arches, SLOTS } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { facing, turnOf } from '../kit/clouds';
import { RUINS, type RockUniforms } from '../kit/rock';
import { AIR_GLSL, type Air } from '../kit/sky';
import { BRIGHT, CURVE, HI, LO, openBumps, openVolumes, SHAPES, slices, SPAN, ZERO } from './volume';

/** Passos do olhar dentro de uma torre. */
const STEPS: Record<Tier, number> = { 0: 14, 1: 22, 2: 34 };
/** Torres que entram na fila das nuvens do cenário, cada uma no seu lugar; as de trás vão juntas, antes delas. */
export const AMONG = 4;
/** Ordem de desenho das torres `i`: antes das nuvens que há entre elas e a câmera, e depois das que há atrás. */
const turn = (i: number) => turnOf(i, AMONG) + (i ? -0.005 : 0.003);
/** Metros do meio do vão até onde se mede o mar de cada lado. */
const ASIDE = 12;
/** Metros atrás da câmera em que nem a sombra de uma torre, de uns 27 m de altura, chega à tela. */
const PAST = 45;
/** Segundos que uma torre leva para se desmanchar. */
const FADE = 1.6;

const vec = (v: readonly number[]) => `vec3(${v.map((n) => n.toFixed(5)).join(', ')})`;
const num = (n: number) => n.toFixed(4);

export interface TowersOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  /** Altura do mar de nuvens num ponto do mundo. */
  ground: (x: number, z: number) => number;
}

/** Uma torre de pé. */
interface Tower {
  gate: Gate;
  /** Qual dos volumes, e se ele vem espelhado. */
  shape: number;
  flip: 0 | 1;
  wide: number;
  /** Altura do mar à esquerda, no meio e à direita, a partir do meio do vão. */
  sea: [number, number, number];
  /** Onde levou o golpe, a partir do meio do vão, e há quantos segundos. */
  blow: Vector3;
  age: number;
}

/**
 * As torres de nuvem de Júpiter: cúmulos com uma janela. São volumes de verdade: cada ponto da tela anda por dentro da
 * nuvem, que tem a luz já assada, e a beirada é rala e macia a qualquer distância. De `Arches` vêm a escolha das formas e um
 * miolo opaco e leve, que tapa o que está atrás e faz a sombra.
 */
export class Towers extends Arches {
  /** Da mais longe à mais perto. A primeira leva todas as que passam de `AMONG`. */
  private readonly layers: Layer[];
  private readonly towers: (Tower | undefined)[] = Array(SLOTS);
  private readonly volume = { value: null as Data3DTexture | null };
  private readonly bumps = { value: null as Data3DTexture | null };

  constructor(private readonly site: TowersOptions) {
    const { x: clear, y: pace } = site.air.uniforms.uAir.value;
    super({ ...site, gone: clear + 1 / pace, past: PAST, farShade: true, body: async (ruins) => [core(ruins, site.air), shade(ruins)] });
    const material = new ShaderMaterial({
      side: BackSide,
      transparent: true,
      depthWrite: false,
      uniforms: { ...site.air.uniforms, uVolume: this.volume, uBumps: this.bumps },
      vertexShader: VERTEX,
      fragmentShader: fragment(site.tier),
    });
    this.layers = Array.from({ length: AMONG + 1 }, (_, i) => new Layer(material, i ? 1 : SLOTS, i));
  }

  override async load(): Promise<void> {
    const { tier, assets } = this.site;
    const [volume, bumps] = await Promise.all([openVolumes(assets, tier), openBumps(assets), super.load()]);
    this.volume.value = volume.map;
    // A altura que conta é a da nuvem que se vê, e não a do miolo.
    volume.tops.forEach((top, k) => (this.arches[k].top = top));
    this.bumps.value = bumps;
    // O miolo vem antes do mar e do céu, que assim nem são pintados atrás dele.
    this.root.children[0].renderOrder = -10;
    this.root.add(...this.layers.map((l) => l.mesh));
  }

  override update(f: Frame): void {
    super.update(f);
    const line = facing(f).map((g) => this.towers[g.index % SLOTS]!);
    for (const t of line) if (t.age >= 0) t.age += f.dt;
    this.layers.forEach((layer, i) => layer.show(i ? line.slice(AMONG - i, AMONG - i + 1) : line.slice(AMONG).reverse()));
  }

  override shatter(gate: Gate, at: Vector3): void {
    super.shatter(gate, at);
    const t = this.towers[gate.index % SLOTS];
    if (t?.gate !== gate || t.age >= 0) return;
    t.age = 1e-4;
    t.blow.set(at.x, at.y - gate.y, at.z + gate.z);
  }

  /** A nave se acabou em `at` e a torre fica. Some só o miolo dela, que cortaria reto a fumaça da batida. */
  bare(at: Vector3): void {
    const t = this.towers.find((t) => t && t.age < 0 && Math.abs(at.z + t.gate.z) < HI[2]);
    if (t) super.shatter(t.gate, at);
  }

  protected override place(slot: Parameters<Arches['place']>[0], gate: Gate): void {
    super.place(slot, gate);
    const { shape, flip } = slot.arch;
    this.towers[gate.index % SLOTS] = { gate, shape: this.arches.indexOf(shape!), flip, wide: slot.wide, sea: [-ASIDE, 0, ASIDE].map((x) => this.site.ground(x, 3 - gate.z) - gate.y) as Tower['sea'], blow: new Vector3(), age: -1 };
  }
}

/** Um desenho: uma torre ou, ao longe, várias. */
class Layer {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly data: InstancedBufferAttribute[];

  constructor(material: ShaderMaterial, most: number, order: number) {
    const g = new InstancedBufferGeometry();
    const box = new BoxGeometry().translate(0.5, 0.5, 0.5);
    g.setIndex(box.index).setAttribute('position', box.attributes.position);
    this.data = ['aAt', 'aSea', 'aHit'].map((name) => {
      const data = new InstancedBufferAttribute(new Float32Array(most * 4), 4);
      g.setAttribute(name, data);
      return data;
    });
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = turn(order);
  }

  show(all: readonly Tower[]): void {
    const towers = all.filter((t) => t.age < FADE);
    this.mesh.visible = towers.length > 0;
    this.mesh.geometry.instanceCount = towers.length;
    const [at, level, hit] = this.data;
    towers.forEach(({ gate, shape, flip, wide, sea, blow, age }, i) => {
      at.setXYZW(i, flip ? -wide : wide, gate.y, -gate.z, shape);
      level.setXYZ(i, ...sea);
      hit.setXYZW(i, blow.x, blow.y, blow.z, age);
    });
    for (const a of this.data) a.needsUpdate = true;
  }
}

const AMBER = /* glsl */ `
/** O ar cobre uma torre distante mais do que o resto: a que aparece dentro do vão de outra não se confunde com ela. */
vec3 hazed(vec3 ray) { return ray * (1.2 + 1.2 * smoothstep(55.0, 115.0, length(ray))); }
/** A cor sai da claridade: a sombra puxa para o castanho e a luz cheia para o amarelo, como no quadro-alvo. */
vec3 amber(float l) {
  float k = smoothstep(0.12, 0.36, l), q = smoothstep(0.6, 1.8, l);
  return l * vec3(1.0, 0.405 - 0.055 * k + 0.07 * q, 0.178 - 0.09 * k + 0.015 * q);
}`;

/** O miolo de uma torre golpeada encolhe até o lugar do golpe, e a sombra dela com ele. Na tela ele some na hora: dali em diante se vê através. */
const SHRINK = (screen: boolean) => /* glsl */ `
uniform vec4 uBreak[${RUINS}]; uniform vec3 uBlow[${RUINS}];
vec3 shrink(vec3 p) {
  float id = getIndirectIndex(gl_DrawID);
  for (int i = 0; i < ${RUINS}; i++)
    if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - id) < 0.5) p = ${screen ? 'vec3(0.0)' : `mix(p, uBlow[i], smoothstep(0.0, ${num(FADE)}, uBreak[i].y))`};
  return p;
}`;

/** O miolo opaco, um palmo para dentro da nuvem, da cor da sombra dela: onde o olhar gasta os passos antes de chegar, é ele que se vê. Rente à câmera a nuvem se abre, e ele dá passagem. */
const core = (uniforms: RockUniforms, air: Air) =>
  new ShaderMaterial({
    uniforms: { ...uniforms, ...air.uniforms },
    vertexShader: /* glsl */ `
    #include <common>
    #include <batching_pars_vertex>
    ${SHRINK(true)}
    varying vec3 vRay;
    void main() {
      #include <batching_vertex>
      vec4 p = modelMatrix * batchingMatrix * vec4(shrink(position), 1.0);
      vRay = p.xyz - cameraPosition;
      gl_Position = projectionMatrix * viewMatrix * p;
    }`,
    fragmentShader: /* glsl */ `
    varying vec3 vRay;
    ${AIR_GLSL}
    ${AMBER}
    void main() {
      if (gl_FragCoord.w > 0.14) discard;
      gl_FragColor = vec4(throughAir(amber(0.3), hazed(vRay), 4.0), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });

function shade(uniforms: RockUniforms): MeshDepthMaterial {
  const material = new MeshDepthMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${SHRINK(false)}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = shrink(transformed);');
  };
  material.customProgramCacheKey = () => 'torre-sombra';
  return material;
}

const VERTEX = /* glsl */ `
attribute vec4 aAt, aSea, aHit;
varying vec3 vRay; flat varying vec3 vFrom; flat varying vec4 vAt; flat varying vec3 vSea; flat varying vec4 vHit;
void main() {
  vec3 lo = ${vec(LO)}, hi = ${vec(HI)};
  // No vão mais alto o pé fica no ar: o volume se estende para baixo até o mar.
  lo.y = min(lo.y, min(aSea.x, min(aSea.y, aSea.z)) - 1.0);
  vec3 at = vec3(0.0, aAt.yz), p = at + mix(lo, hi, position) * vec3(abs(aAt.x), 1.0, 1.0);
  vRay = p - cameraPosition;
  vFrom = cameraPosition - at;
  vAt = aAt;
  vSea = aSea.xyz;
  vHit = aHit;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const fragment = (tier: Tier) => /* glsl */ `
precision highp sampler3D;
uniform sampler3D uVolume, uBumps; uniform mat4 projectionMatrix;
varying vec3 vRay; flat varying vec3 vFrom; flat varying vec4 vAt; flat varying vec3 vSea; flat varying vec4 vHit;
${AIR_GLSL}
const vec3 LO = ${vec(LO)}, HI = ${vec(HI)}, SUN = ${vec(SUN_DIR.toArray())};
${AMBER}
/** 1 na borda do vão, no caminho da nave: ali a nuvem não se desfaz nem se mexe. */
float lane(vec3 p) { return (1.0 - smoothstep(2.6, 3.8, abs(p.x))) * (1.0 - smoothstep(0.4, 1.2, abs(abs(p.y) - 2.66))); }
/** Bolotas: um ladrilho de 7 m e, de perto, outro de 2 m. */
float bumps(vec3 p) { return textureLod(uBumps, vec3(p.x * 0.8 - p.z * 0.6, p.y, p.x * 0.6 + p.z * 0.8) * 0.13, 0.0).r; }
float specks(vec3 p) { return textureLod(uBumps, p.zxy * 0.47 + 0.3, 0.0).r - 0.6; }
void main() {
  vec3 dir = normalize(vRay), wide = vec3(abs(vAt.x), 1.0, 1.0);
  vec3 from = vFrom / wide, go = dir / wide;
  vec3 lo = LO; lo.y = min(lo.y, min(vSea.x, min(vSea.y, vSea.z)) - 1.0);
  vec3 a = (lo - from) / go, b = (HI - from) / go, near = min(a, b), far = max(a, b);
  float t = max(max(near.x, near.y), max(near.z, 0.3)), end = min(far.x, min(far.y, far.z));
  // Cada ponto da tela começa um pouco antes ou depois: os passos não aparecem como degraus.
  float luck = fract(52.983 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584))));
  float age = max(vHit.w, 0.0);
  float clear = 1.0, light = 0.0, mid = 0.0, mist = 0.0, first = 1e4, left = 1e4;
  for (int i = 0; i < ${STEPS[tier]}; i++) {
    if (t > end || clear < 0.02) break;
    vec3 p = from + go * t;
    // O golpe empurra a nuvem para longe dele.
    vec3 away = p - vHit.xyz;
    float burst = length(away * vec3(0.85, 1.0, 0.5));
    if (age > 0.0) p -= away * 0.4 * (1.0 - exp(-7.0 * age)) * exp(-burst * 0.16);
    vec3 at = (p * vec3(sign(vAt.x), 1.0, 1.0) - LO) / (HI - LO);
    at.z = (vAt.w + clamp(at.z, ${num(0.5 / slices(tier))}, ${num(1 - 0.5 / slices(tier))})) * ${num(1 / SHAPES)};
    vec4 s = textureLod(uVolume, at, 0.0);
    float gap = -${num(SPAN)} * log(max(1.0 - s.r, 0.004) * ${num(1 / (1 - ZERO))});
    float hold = age > 0.0 ? 0.0 : lane(p), soft = mix(mix(0.9, 0.3, smoothstep(6.0, 40.0, t)), 0.2, hold), n = 0.6, fine = 0.0, mass = 0.5;
    float rim = length(max(abs(p.xy) - vec2(3.2, 0.0), 0.0)) - 2.65;
    float close = smoothstep(110.0, 40.0, t) * smoothstep(5.0, 12.0, t);
    // Mais longe que isto, nem o maior lobo chega aqui.
    if (gap < 0.9) {
      // Lobos de 5 m: sem eles a frente da torre é uma parede. Fora do caminho da nave, onde a borda e o alto ficam no lugar.
      mass = textureLod(uBumps, p.yzx * 0.045 + vAt.w * 0.37, 0.0).r;
      gap += (0.5 - mass) * smoothstep(0.8, 3.0, rim) * smoothstep(2.5, 5.0, abs(p.x));
      n = bumps(p);
      gap += (0.6 - n) * 0.6 * (1.0 - hold);
${tier ? `      if (gap < 0.3 && close > 0.0) {
        fine = close * 0.5 * specks(p);
        gap -= fine * 0.6 * (1.0 - hold);
      }
` : ''}    }
    if (age > 0.0) {
      // Abre-se um rombo, e o que sobra em volta fica ralo e some aos farrapos.
      gap = max(gap, 4.5 * (1.0 - exp(-12.0 * age)) + 5.0 * age - burst + 4.0 * (0.6 - n)) + age * (3.4 - 4.0 * n);
      soft += 0.9 * age;
    }
    // Nada encosta no lado da caixa, que se veria como um corte reto.
    vec3 side = min(HI - p, p - lo);
    gap += 1.5 * smoothstep(1.2, 0.0, side.x);
    float high = p.y - mix(vSea.y, p.x < 0.0 ? vSea.x : vSea.z, min(1.3, abs(p.x) * ${num(1 / ASIDE)})), foam = 0.0;
    // Rente ao mar ela se desfaz.
    float damp = smoothstep(3.0, 0.0, high) * (1.0 - hold);
    soft += 1.6 * damp;
    float cloud = clamp(0.5 - gap / soft, 0.0, 1.0);
    float pace = max(gap * 0.75 - 0.25 * soft, soft * 0.4);
    // No pé ela se espalha em névoa baixa e rala, que começa a estes metros daqui.
    float skirt = high + 0.55 * max(gap, 0.0) - 2.6 * n;
    pace = min(pace, max(skirt * 0.7, 0.5));
    if (high < 3.0) {
      float above = smoothstep(-0.2, 1.2, high);
      foam = clamp(-skirt * 0.5, 0.0, 1.0) * (1.0 - cloud) * smoothstep(0.0, 3.5, min(side.x, side.z)) * above;
      cloud *= above;
    }
    // Rente à câmera a nuvem toda se abre.
    float open = smoothstep(0.8, 5.0, t) * (1.0 - smoothstep(${num(FADE * 0.5)}, ${num(FADE)}, age));
    if (i == 0) pace *= 0.6 + 0.4 * luck;
    float thick = (cloud * 3.5 / soft + foam * 1.5) * open;
    if (thick > 0.01) {
      float k = 1.0 - exp(-thick * pace);
      float l = ${num(BRIGHT)} * pow(vAt.x < 0.0 ? s.b : s.g, ${num(CURVE + 0.8)});
      // Em volta do vão a parede é funda e fica à sombra, mais ainda de longe: é por esse anel que se mira.
      l *= mix(mix(0.42, 0.16, smoothstep(25.0, 60.0, t)), 1.0, smoothstep(0.2, 3.5, rim)) * (0.72 + 0.4 * mass);
      // A bolota clareia do lado do sol, e a fresta entre duas é funda.
      vec3 lit = p + SUN * 0.35;
      float slope = n - bumps(lit) + ${tier > 1 ? 'fine - (close > 0.0 ? close * 0.5 * specks(lit) : 0.0)' : 'fine'};
      l *= clamp(1.0 + 1.3 * slope, 0.5, 1.6) * mix(0.75, 1.15, clamp((n + fine) * 1.3 - 0.15, 0.0, 1.0));
      // O lado da torre que dá as costas ao sol é mais fundo.
      l *= clamp(1.0 + 0.065 * dot(p.xy, SUN.xy), 0.35, 1.6);
      // Numa que se desmancha o sol chega a cada farrapo.
      l = mix(l, max(0.05, 0.6 * l + 0.3 + 1.6 * slope), smoothstep(0.0, 0.3, age));
      l += 0.07;
      light += clear * k * l / sqrt(1.0 + l * l * 0.2);
      mist += clear * k * foam;
      mid += clear * k * t;
      // Da superfície, e não de onde o passo caiu: senão a sorte de cada ponto viraria pontilhado onde o mar o corta.
      first = min(first, t + clamp(gap, -soft, soft) - 1.5 * damp);
      clear *= 1.0 - k;
    }
    left = gap + 2.0 * (hold + damp);
    t += pace;
  }
  // Os passos acabaram rente a ela, numa fresta: o que falta é sombra, e não o céu de trás. Na borda do vão não, que mudaria de lugar.
  if (t < end && age == 0.0) {
    float k = clear * smoothstep(0.45, 0.1, left);
    light += k * 0.35;
    mid += k * t;
    first = k > 0.0 ? min(first, t) : first;
    clear -= k;
  }
  float cover = 1.0 - clear;
  if (cover < 0.012) discard;
  light /= cover;
  mist /= cover;
  vec3 ray = dir * mid / cover;

  gl_FragColor = vec4(throughAir(mix(amber(light), vec3(1.5, 0.95, 0.62) * (0.35 + 0.5 * light), 0.7 * mist), hazed(ray), 4.0), min(1.0, cover * 1.03));
  // A profundidade é a de onde a nuvem começa: a nave passa na frente, e o mar só cobre o que está mesmo embaixo dele. A névoa
  // do pé já some sozinha rente ao mar: vem mais para cá, para ele não a cortar.
  vec4 seen = projectionMatrix * viewMatrix * vec4(cameraPosition + dir * max(0.5, first - 5.0 * mist), 1.0);
  gl_FragDepth = 0.5 + 0.5 * seen.z / seen.w;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
