import {
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshDepthMaterial,
  Points,
  Vector2,
  Vector3,
  type BufferAttribute,
  type ColorRepresentation,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { CFG } from '../../config';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';
import type { Paint } from '../types';

export interface DustOptions {
  tier: Tier;
  /** Gravidade do mundo no jogo, em m/s². */
  gravity: number;
  /** Cor do pó solto e da rocha quebrada. */
  dust: ColorRepresentation;
  rock: ColorRepresentation;
  paint: Paint;
  /** Quanto o ar freia o pó, por segundo; os punhados incham e ficam suspensos. Sem ar, cada grão segue uma parábola perfeita. */
  drag?: number;
  /** Quanto do pó vira nuvem, de 0 a 1: o do motor sobe em vez de correr rente ao chão, e a pedra que quebra some atrás dele. Pede `drag`. */
  cloud?: number;
  /** Parte do peso que o pó sente: num ar muito grosso ele quase boia. As lascas caem com o peso inteiro. */
  weight?: number;
}

/** Altura em que os motores param de levantar poeira. */
const REACH = 5.2;
/**
 * Números por grão: posição e nascimento, velocidade e tempo até o chão, tamanho, opacidade, tom e
 * um número livre (nos grãos, quanto o punhado se espalha; nas lascas, a sorte do giro).
 */
const STRIDE = 12;
/** Nascimento de um grão que ainda não existe. */
const NEVER = 1e9;
/** O número livre dos fios de pó do motor: marca quais são e quanto se espalham. */
const THREAD = 1.5;

/** O processador só escreve no nascimento; a placa de vídeo calcula o voo a partir do tempo. */
const flightGlsl = (gravity: number, drag: number) => /* glsl */ `
attribute vec4 aBorn; attribute vec4 aFly; attribute vec4 aLook;
uniform float uTime;
const vec3 FALL = vec3(0.0, ${gravity.toFixed(4)}, 0.0);
${
  drag
    ? `float slowed(float t) { return (1.0 - exp(-${drag.toFixed(4)} * t)) * ${(1 / drag).toFixed(4)}; }
vec3 flight(float t) { return aBorn.xyz + aFly.xyz * slowed(t) - FALL * (t - slowed(t)) * ${(1 / drag).toFixed(4)}; }
vec3 pace(float t) { return aFly.xyz * exp(-${drag.toFixed(4)} * t) - FALL * slowed(t); }`
    : `vec3 flight(float t) { return aBorn.xyz + aFly.xyz * t - FALL * (0.5 * t * t); }
vec3 pace(float t) { return aFly.xyz - FALL * t; }`
}
`;

const chipGlsl = (gravity: number) => /* glsl */ `
float age = uTime - aBorn.w;
float fall = clamp(age, 0.0, aFly.w);
// Um quique baixo e a pedra para.
float hop = -0.28 * pace(aFly.w).y;
float roll = clamp(age - aFly.w, 0.0, hop * ${(2 / gravity).toFixed(4)});
vec3 middle = flight(fall) + vec3(aFly.x * 0.4, hop - ${(gravity / 2).toFixed(4)} * roll, aFly.z * 0.4) * roll;
vec3 axis = normalize(vec3(aLook.w - 0.5, fract(aLook.w * 17.0) - 0.5, fract(aLook.w * 53.0) - 0.5));
float turn = aLook.w * 40.0 + (fall + roll) * (2.0 + 9.0 * fract(aLook.w * 91.0));
vec3 stone = position * aLook.x * vec3(1.0, 0.45 + 0.55 * aLook.w, 0.6 + 0.4 * fract(aLook.w * 31.0));
stone = stone * cos(turn) + cross(axis, stone) * sin(turn) + axis * dot(axis, stone) * (1.0 - cos(turn));
vec3 transformed = age < 0.0 ? vec3(0.0) : middle + stone;
`;

/** Fila circular de grãos: o mais antigo dá lugar ao novo. */
class Pool {
  private head = 0;
  /** Quando o último grão nascido cai no chão: depois disso não há o que desenhar. */
  last = 0;
  /** A fila foi esvaziada e a placa de vídeo ainda não sabe: o próximo envio leva tudo, senão os grãos da partida anterior voltam. */
  private stale = true;
  constructor(private readonly buffer: InterleavedBuffer, private readonly count: number, private readonly gravity: number, private readonly drag: number) {
    buffer.setUsage(DynamicDrawUsage);
    buffer.onUpload(() => (this.stale = false));
    this.clear();
  }
  put(x: number, y: number, z: number, born: number, vx: number, vy: number, vz: number, size: number, alpha: number, extra: number): void {
    const land = this.land(y, vy);
    this.buffer.array.set([x, y, z, born, vx, vy, vz, land, size, alpha, 0.75 + Math.random() * 0.5, extra], this.head * STRIDE);
    // Só o pedaço que mudou vai para a placa de vídeo.
    if (!this.stale) this.buffer.addUpdateRange(this.head * STRIDE, STRIDE);
    this.head = (this.head + 1) % this.count;
    this.last = Math.max(this.last, born + land);
    this.buffer.needsUpdate = true;
  }
  /** Segundos até o nível do chão, mesmo para quem nasce no alto. */
  private land(y: number, vy: number): number {
    const { gravity: g, drag: k } = this;
    const high = Math.max(0, y - CFG.world.ground);
    const free = (vy + Math.sqrt(vy * vy + 2 * g * high)) / g;
    if (!k) return free;
    // Com ar a queda demora mais: procura a hora por metades.
    let [a, b] = [free, free + (high * k) / g + 2 / k];
    for (let i = 0; i < 8; i++) {
      const t = (a + b) / 2;
      const slowed = (1 - Math.exp(-k * t)) / k;
      if (high + vy * slowed - (g * (t - slowed)) / k > 0) a = t;
      else b = t;
    }
    return b;
  }
  clear(): void {
    this.last = 0;
    this.stale = true;
    for (let i = 0; i < this.count; i++) this.buffer.array[i * STRIDE + 3] = NEVER;
    this.buffer.clearUpdateRanges();
    this.buffer.needsUpdate = true;
  }
}

/** Poeira e lascas de rocha: três chamadas de desenho com a sombra das lascas, e nenhuma quando nada voa. */
export class Dust implements Part {
  readonly root = new Group();
  private readonly uTime = { value: 0 };
  /** Velocidade da nave e da câmera, em m/s. */
  private readonly uSpeed = { value: 0 };
  private readonly grains: Pool;
  private readonly chips: Pool;
  private readonly points: Points;
  private readonly stones: Mesh;
  /** Parte dos grãos de cada efeito que este aparelho desenha. */
  private readonly amount: number;
  /** Grãos que ainda faltam soltar: a conta por quadro não é inteira. */
  private owed = 0;

  constructor(private readonly options: DustOptions) {
    const { tier, gravity, drag = 0, weight = 1 } = options;
    this.amount = [0.35, 0.65, 1][tier];
    const grains = Math.round(3600 * this.amount);
    const chips = [20, 32, 44][tier];

    const grainBuffer = new InterleavedBuffer(new Float32Array(grains * STRIDE), STRIDE);
    const chipBuffer = new InstancedInterleavedBuffer(new Float32Array(chips * STRIDE), STRIDE);
    this.grains = new Pool(grainBuffer, grains, gravity * weight, drag);
    this.chips = new Pool(chipBuffer, chips, gravity, 0);
    const rock = new InstancedBufferGeometry().copy(chipGeometry(tier) as InstancedBufferGeometry);
    rock.instanceCount = chips;
    this.points = this.makeGrains(attributes(new BufferGeometry(), grainBuffer));
    this.stones = this.makeChips(attributes(rock, chipBuffer));
    this.root.add(this.points, this.stones);
  }

  /** Motores perto do chão levantam poeira rasteira enquanto estão ligados. */
  private blow(ship: Vector3, dt: number): void {
    const near = 1 - (ship.y - CFG.world.ground) / REACH;
    if (near <= 0) return;
    this.owed += (1200 + 2600 * near) * this.amount * dt;
    for (; this.owed >= 1; this.owed--) {
      // Os grãos nascem em fila, debaixo dos motores, e não aos montes em cada quadro.
      const late = Math.random() * dt;
      const a = ray(17);
      const power = (4 + 12 * Math.random()) * (0.6 + 0.6 * near);
      const r = 0.6 + Math.random() * (0.6 + ship.y * 0.3);
      // O chão embaixo da nave fica fora da tela: o leque abre um pouco à frente e fica para trás aos poucos.
      const along = -this.speed * (0.8 + 0.2 * Math.random());
      // Um lençol ralo e rasteiro, feito de fios de pó, e por cima dele os grãos maiores.
      const cloud = Math.random() < (this.options.cloud ?? 0);
      const look: Look = cloud
        ? [0.16 + 0.3 * Math.random(), (0.16 + 0.24 * Math.random()) * Math.min(1, 1.6 * near), 0.4]
        : Math.random() < 0.85 ? [0.012 + 0.055 * Math.random() ** 2.5, (0.15 + 0.5 * Math.random()) * (0.4 + 0.6 * near), THREAD] : grain(0, 1, 0);
      this.grains.put(
        Math.sin(a) * r, 0.02, ship.z - 4.5 - this.speed * late + Math.cos(a) * r, this.now + late,
        Math.sin(a) * power, power * (cloud ? 0.3 + 0.9 * Math.random() : 0.04 + 0.26 * Math.random() ** 2), along + Math.cos(a) * power * 0.5,
        ...look,
      );
    }
  }

  /** Raspão na rocha: faísca de pedrinhas em cima ou embaixo da nave. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    const s = side === 'up' ? 1 : -1;
    const y = ship.y + s * (CFG.ship.hit[1] / 2 + 0.25);
    const n = Math.round(170 * this.amount);
    const stones = Math.round(16 * this.amount);
    for (let i = 0; i < n + stones; i++) {
      const late = Math.random() * 0.12;
      const x = (Math.random() - 0.5) * 2;
      // Parte da velocidade da nave passa para os grãos, senão eles somem da tela num piscar.
      const along = -this.speed * (0.45 + 0.45 * Math.random());
      const pool = i < n ? this.grains : this.chips;
      pool.put(
        x, y, ship.z - 0.5 - this.speed * late + Math.random(), this.now + late,
        x * 2 + (Math.random() - 0.5) * 5, -s * (0.4 + 2.6 * Math.random() ** 2), along,
        ...(i < n ? grain(0.35, 1, 12) : chip(0.04, 0.16)),
      );
    }
  }

  /** Batida: pedras e poeira em arco. */
  burst(at: Vector3): void {
    const low = at.y < 1.6;
    const front = at.z - (low ? 0 : CFG.ship.visual[2] / 2);
    const n = Math.round(850 * this.amount);
    for (let i = 0; i < n; i++) {
      const a = ray(13);
      const power = 1.5 + 9 * Math.random() ** 2;
      const up = 0.15 + 0.85 * Math.random();
      this.grains.put(
        Math.cos(a) * 0.7, Math.max(0.05, at.y + (low ? -0.6 : Math.sin(a) * 0.6)), front, this.now,
        Math.cos(a) * power, low ? power * up : Math.sin(a) * power * 0.6 + 1.6, low ? Math.sin(a) * power * 0.7 : 0.5 + power * up * 0.55,
        ...grain(0.4, 1, 8),
      );
    }
    const stones = Math.round(28 * Math.max(0.55, this.amount));
    for (let i = 0; i < stones; i++) {
      const a = Math.random() * Math.PI * 2;
      const power = 1 + 4.5 * Math.random();
      this.chips.put(
        Math.cos(a) * 0.8, Math.max(0.2, at.y + Math.sin(a) * 0.7), front + Math.random() * 0.5, this.now,
        Math.cos(a) * power, 1.2 + 4.2 * Math.random(), (low ? Math.sin(a) * 0.6 - 0.3 : 0.3 + 0.35 * Math.random()) * power,
        ...chip(0.07, 0.5),
      );
    }
    this.billow(at, 1.5);
  }

  /** A formação se parte em `at`: pó e lascas saem de toda a volta do golpe. */
  shatter(at: Vector3): void {
    const n = Math.round(900 * this.amount);
    const stones = Math.round(20 * Math.max(0.55, this.amount));
    for (let i = 0; i < n + stones; i++) {
      const a = ray(11);
      const far = Math.sqrt(Math.random());
      const power = (2 + 9 * Math.random()) * (1 - 0.6 * far);
      const pool = i < n ? this.grains : this.chips;
      // O golpe corre pela rocha: quem está mais longe se solta um pouco depois.
      pool.put(
        at.x + Math.cos(a) * far * 7, Math.max(0.05, at.y + Math.sin(a) * far * 6), at.z + (Math.random() - 0.5) * 4, this.now + far * 0.12,
        Math.cos(a) * power, Math.sin(a) * power * 0.7 + 1.5, (Math.random() - 0.35) * power,
        ...(i < n ? grain(0.5, 1, 4) : chip(0.1, 0.6)),
      );
    }
    this.billow(at, 8);
  }

  /** Onde há ar, a pancada levanta também uma nuvem de pó, que incha e demora a baixar. */
  private billow(at: Vector3, wide: number): void {
    const n = Math.round(280 * this.amount * (this.options.cloud ?? 0));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const far = Math.sqrt(Math.random());
      const power = 2 + 7 * Math.random();
      this.grains.put(
        at.x + Math.cos(a) * far * wide, Math.max(0.1, at.y + Math.sin(a) * far * wide * 0.7), at.z + (Math.random() - 0.5) * 3, this.now + far * 0.1,
        Math.cos(a) * power, 1 + Math.sin(a) * power * 0.6, -this.speed * 0.5 * Math.random(),
        0.8 + 1.2 * Math.random(), 0.16 + 0.2 * Math.random(), 0.35,
      );
    }
  }

  reset(): void {
    this.grains.clear();
    this.chips.clear();
  }

  update(f: Frame): void {
    this.uTime.value = f.time;
    this.points.visible = f.time < this.grains.last;
    // As lascas ficam no chão depois da queda, até a nave as deixar para trás.
    this.stones.visible = f.phase === 'dead' || f.time < this.chips.last + 2;
    this.uSpeed.value = f.phase === 'dead' ? 0 : f.speed;
    if (f.thrust) this.blow(f.ship, f.dt);
  }

  private get now(): number {
    return this.uTime.value;
  }

  private get speed(): number {
    return this.uSpeed.value;
  }

  private makeGrains(geometry: BufferGeometry): Points {
    const uView = { value: 1 };
    const uSun = { value: SUN_DIR };
    const { dust, gravity, drag = 0, cloud, weight = 1, paint } = this.options;
    const material = paint({
      color: dust,
      transparent: true,
      depthWrite: false,
      key: 'grao',
      patch: (shader) => {
        Object.assign(shader.uniforms, { uTime: this.uTime, uSpeed: this.uSpeed, uView, uSun });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${flightGlsl(gravity * weight, drag)}\nuniform float uView; uniform float uSpeed; varying vec2 vLook; varying vec3 vRun;`)
          .replace('#include <begin_vertex>', `float age = uTime - aBorn.w;\nvec3 transformed = flight(max(age, 0.0));`)
          .replace(
            '#include <fog_vertex>',
            /* glsl */ `
            // Grão menor que um pixel e meio fica desse tamanho, só que mais transparente.
            float want = aLook.x * uView * projectionMatrix[1][1] / gl_Position.w;
            bool thread = aLook.w == ${THREAD.toFixed(1)};
            ${drag ? `// No ar o punhado vira uma nuvenzinha: incha depressa, e cada vez mais devagar.
            float puff = aLook.w > 0.0 && !thread ? 1.0 + 5.0 * slowed(age) * ${drag.toFixed(4)} : 1.0;
            want *= puff;` : ''}
            float px = max(want, 1.5);
            // Rastro na direção em que o grão anda na tela, como no filme da Apollo; o do pó fino é mais longo e vira risco.
            vec4 next = projectionMatrix * (mvPosition + viewMatrix * vec4((pace(age) + vec3(0.0, 0.0, uSpeed)) * (thread ? 0.1 : 0.025), 0.0));
            vec2 run = (next.xy / next.w - gl_Position.xy / gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0) * uView;
            float len = max(length(run), 0.001);
            float stretch = min(1.0 + len / px, 24.0);
            vRun = vec3(run / len, stretch);
            gl_PointSize = min(px * stretch, ${cloud ? 0.6 : 0.25} * uView);
            // aLook.w espalha os punhados de pó: ficam transparentes com o tempo${drag ? '' : ', sem crescer'}.
            vLook = vec2(aLook.y * min(1.0, want * want / 2.25 + 0.3) / ((1.0 + aLook.w * age * age) * (thread ? 1.0 : sqrt(stretch))${drag ? ' * sqrt(puff)' : ''}), aLook.z);
            if (age < 0.0 || age > aFly.w || gl_Position.w < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vLook; varying vec3 vRun; uniform vec3 uSun;`)
          .replace(
            '#include <color_fragment>',
            /* glsl */ `
            vec2 gp = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
            gp = vec2(dot(gp, vRun.xy), dot(gp, vec2(-vRun.y, vRun.x)) * vRun.z);
            diffuseColor.rgb *= vLook.y;
            diffuseColor.a = vLook.x * (exp(-2.5 * dot(gp, gp)) - 0.08);
            #ifdef TONE_MAPPING
              // Direto na tela a mistura é feita com a luz já comprimida, e o pó claro aparece menos: cobre mais.
              diffuseColor.a = min(1.0, diffuseColor.a * ${cloud ? '3.2' : '2.6'});
            #else
              ${cloud ? '// A nuvem tem quase a cor do chão: para aparecer, precisa cobrir mais do que os grãos soltos.\ndiffuseColor.a = min(1.0, diffuseColor.a * 2.2);' : ''}
            #endif
            // O pontinho é quadrado e o grão é um risco: o resto sai antes de gastar conta de luz e sombra.
            if (diffuseColor.a < 0.004) discard;`,
          )
          // Solto no vazio, o grão pega o sol de frente: brilha mais que o chão, que o recebe de raspão, e o pó novo é mais claro.
          .replace('#include <normal_fragment_maps>', `normal = mat3(viewMatrix) * uSun;`)
          // A luz se espalha por dentro da nuvem: na sombra de uma pedra ela escurece, mas não vira fumaça preta.
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${cloud ? '\nreflectedLight.indirectDiffuse *= 2.6;' : ''}`);
      },
    });
    // O three.js conta os pontos por `position`.
    geometry.setAttribute('position', geometry.getAttribute('aBorn'));
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    points.receiveShadow = true;
    const size = new Vector2();
    points.onBeforeRender = (renderer) => (uView.value = renderer.getDrawingBufferSize(size).y / 2);
    return points;
  }

  private makeChips(geometry: BufferGeometry): Mesh {
    const { rock, gravity, paint } = this.options;
    const patch = (shader: WebGLProgramParametersWithUniforms) => {
      shader.uniforms.uTime = this.uTime;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${flightGlsl(gravity, 0)}`).replace('#include <begin_vertex>', chipGlsl(gravity));
    };
    const mesh = new Mesh(geometry, paint({ color: rock, flatShading: true, key: 'lasca', patch }));
    mesh.customDepthMaterial = new MeshDepthMaterial();
    mesh.customDepthMaterial.onBeforeCompile = patch;
    mesh.customDepthMaterial.customProgramCacheKey = () => `lasca|${gravity}`;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Tamanho, opacidade e número livre de um grão. */
type Look = [number, number, number];

/** O pó sai em raios, como em volta das crateras novas, e não por igual. */
function ray(count: number): number {
  const k = Math.floor(Math.random() * count);
  return ((k + 0.5 * Math.sin(k * 7) + (Math.random() - 0.5) * 0.7) / count) * Math.PI * 2;
}

/** Pontinhos e, na proporção `soft`, punhados de pó fino, que se espalham com o tempo. */
function grain(soft: number, alpha: number, spread: number): Look {
  return Math.random() < soft
    ? [0.05 + 0.17 * Math.random() ** 2, (0.2 + 0.25 * Math.random()) * alpha, spread]
    : [0.02 + 0.07 * Math.random() ** 4, 1, 0];
}

function chip(min: number, max: number): Look {
  return [min + (max - min) * Math.random() ** 2.5, 1, Math.random()];
}

function attributes<T extends BufferGeometry>(geometry: T, buffer: InterleavedBuffer): T {
  geometry.setAttribute('aBorn', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aFly', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aLook', new InterleavedBufferAttribute(buffer, 4, 8));
  return geometry;
}

/** Pedra quebrada: uma bola cortada por planos ao acaso. */
function chipGeometry(tier: Tier): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, tier > 0 ? 1 : 0);
  const p = geometry.getAttribute('position') as BufferAttribute;
  const rand = rng(11);
  const cuts = Array.from({ length: 9 }, () => ({ n: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), h: 0.42 + 0.34 * rand() }));
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const { n, h } of cuts) v.addScaledVector(n, Math.min(0, h - v.dot(n)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return geometry;
}
