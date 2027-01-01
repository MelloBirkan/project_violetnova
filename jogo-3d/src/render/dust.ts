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
  Points,
  Vector2,
  type BufferAttribute,
  type Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { CFG, physicsFor, WORLDS } from '../config';
import { rng } from '../sim/rng';
import { moonMaterial } from './moon';
import { SUN_DIR } from './stage';
import type { Frame, Part, Tier } from './types';

/** Gravidade da poeira: a da Lua do jogo. */
const G = physicsFor(WORLDS.lua).gravity;
/** Altura em que os motores param de levantar poeira. */
const REACH = 5.2;
/**
 * Números por grão: posição e nascimento, velocidade e tempo até o chão, tamanho, opacidade, tom e
 * um número livre (nos grãos, quanto o punhado se espalha; nas lascas, a sorte do giro).
 */
const STRIDE = 12;
/** Nascimento de um grão que ainda não existe. */
const NEVER = 1e9;

/**
 * Sem ar, cada grão segue uma parábola perfeita. O processador só escreve no nascimento;
 * a placa de vídeo calcula o voo a partir do tempo.
 */
const FLIGHT_GLSL = /* glsl */ `
attribute vec4 aBorn; attribute vec4 aFly; attribute vec4 aLook;
uniform float uTime;
vec3 flight(float t) { return aBorn.xyz + aFly.xyz * t - vec3(0.0, ${(G / 2).toFixed(4)} * t * t, 0.0); }
`;

/** Fila circular de grãos: o mais antigo dá lugar ao novo. */
class Pool {
  private head = 0;
  constructor(private readonly buffer: InterleavedBuffer, private readonly count: number) {
    buffer.setUsage(DynamicDrawUsage);
    this.clear();
  }
  put(x: number, y: number, z: number, born: number, vx: number, vy: number, vz: number, size: number, alpha: number, extra: number): void {
    // Cai até o nível do chão, mesmo quando nasce no alto.
    const land = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(0, y - CFG.world.ground))) / G;
    this.buffer.array.set([x, y, z, born, vx, vy, vz, land, size, alpha, 0.75 + Math.random() * 0.5, extra], this.head * STRIDE);
    this.head = (this.head + 1) % this.count;
    this.buffer.needsUpdate = true;
  }
  clear(): void {
    for (let i = 0; i < this.count; i++) this.buffer.array[i * STRIDE + 3] = NEVER;
    this.buffer.needsUpdate = true;
  }
}

/** Poeira e lascas de rocha: duas chamadas de desenho, sempre as mesmas. */
export class Dust implements Part {
  readonly root = new Group();
  private readonly uTime = { value: 0 };
  /** Velocidade da nave e da câmera, em m/s. */
  private readonly uSpeed = { value: 0 };
  private readonly grains: Pool;
  private readonly chips: Pool;
  /** Parte dos grãos de cada efeito que este aparelho desenha. */
  private readonly amount: number;
  /** Grãos que ainda faltam soltar: a conta por quadro não é inteira. */
  private owed = 0;

  constructor(tier: Tier) {
    this.amount = [0.35, 0.65, 1][tier];
    const grains = Math.round(2200 * this.amount);
    const chips = [20, 32, 44][tier];

    const grainBuffer = new InterleavedBuffer(new Float32Array(grains * STRIDE), STRIDE);
    const chipBuffer = new InstancedInterleavedBuffer(new Float32Array(chips * STRIDE), STRIDE);
    this.grains = new Pool(grainBuffer, grains);
    this.chips = new Pool(chipBuffer, chips);
    const rock = new InstancedBufferGeometry().copy(chipGeometry() as InstancedBufferGeometry);
    rock.instanceCount = chips;
    this.root.add(this.makeGrains(attributes(new BufferGeometry(), grainBuffer)), this.makeChips(attributes(rock, chipBuffer)));
  }

  /** Motores perto do chão levantam poeira rasteira enquanto estão ligados. */
  private blow(ship: Vector3, dt: number): void {
    const near = 1 - (ship.y - CFG.world.ground) / REACH;
    if (near <= 0) return;
    this.owed += (450 + 950 * near) * this.amount * dt;
    for (; this.owed >= 1; this.owed--) {
      // Os grãos nascem em fila, debaixo dos motores, e não aos montes em cada quadro.
      const late = Math.random() * dt;
      const a = ray(17);
      const power = (3 + 9 * Math.random()) * (0.6 + 0.6 * near);
      const r = 0.6 + Math.random() * (0.6 + ship.y * 0.3);
      // O chão embaixo da nave fica fora da tela: o leque abre um pouco à frente e fica para trás aos poucos.
      const along = -this.speed * (0.8 + 0.2 * Math.random());
      const [size, alpha, spread] = grain(0.75, 1.2 + 0.8 * near, 2.5);
      this.grains.put(
        Math.sin(a) * r, 0.02, ship.z - 4.5 - this.speed * late + Math.cos(a) * r, this.now + late,
        Math.sin(a) * power, power * (0.1 + 0.34 * Math.random()), along + Math.cos(a) * power * 0.5,
        // Mais véu do que pontinhos.
        ...(spread ? [size * 2.5, alpha * 0.3, spread] as const : [size, alpha * 0.5, 0] as const),
      );
    }
  }

  /** Raspão na rocha: faísca de pedrinhas em cima ou embaixo da nave. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    const s = side === 'up' ? 1 : -1;
    const y = ship.y + s * (CFG.ship.hit[1] / 2 + 0.25);
    const n = Math.round(170 * this.amount);
    for (let i = 0; i < n + 6; i++) {
      const late = Math.random() * 0.12;
      const x = (Math.random() - 0.5) * 2;
      // Parte da velocidade da nave passa para os grãos, senão eles somem da tela num piscar.
      const along = -this.speed * (0.45 + 0.45 * Math.random());
      const pool = i < n ? this.grains : this.chips;
      pool.put(
        x, y, ship.z - 0.5 - this.speed * late + Math.random(), this.now + late,
        x * 2 + (Math.random() - 0.5) * 5, -s * (0.4 + 2.6 * Math.random() ** 2), along,
        ...(i < n ? grain(0.35, 1, 12) : chip(0.05, 0.1)),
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
        ...chip(0.07, 0.36),
      );
    }
  }

  reset(): void {
    this.grains.clear();
    this.chips.clear();
  }

  update(f: Frame): void {
    this.uTime.value = f.time;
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
    const material = moonMaterial({
      color: 0x97938d,
      transparent: true,
      depthWrite: false,
      key: 'grao',
      patch: (shader) => {
        Object.assign(shader.uniforms, { uTime: this.uTime, uSpeed: this.uSpeed, uView, uSun });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${FLIGHT_GLSL}\nuniform float uView; uniform float uSpeed; varying vec2 vLook; varying vec3 vRun;`)
          .replace('#include <begin_vertex>', `float age = uTime - aBorn.w;\nvec3 transformed = flight(max(age, 0.0));`)
          .replace(
            '#include <fog_vertex>',
            /* glsl */ `
            // Grão menor que um pixel e meio fica desse tamanho, só que mais transparente.
            float want = aLook.x * uView * projectionMatrix[1][1] / gl_Position.w;
            float px = max(want, 1.5);
            // Rastro de 1/40 s na direção em que o grão anda na tela, como no filme da Apollo.
            vec3 pace = aFly.xyz - vec3(0.0, ${G.toFixed(4)} * age, -uSpeed);
            vec4 next = projectionMatrix * (mvPosition + viewMatrix * vec4(pace / 40.0, 0.0));
            vec2 run = (next.xy / next.w - gl_Position.xy / gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0) * uView;
            float len = max(length(run), 0.001);
            float stretch = min(1.0 + len / px, 8.0);
            vRun = vec3(run / len, stretch);
            gl_PointSize = min(px * stretch, 0.25 * uView);
            // aLook.w espalha os punhados de pó: ficam transparentes com o tempo, sem crescer.
            vLook = vec2(aLook.y * min(1.0, want * want / 2.25 + 0.3) / ((1.0 + aLook.w * age * age) * sqrt(stretch)), aLook.z);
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
            diffuseColor.a = vLook.x * max(0.0, exp(-2.5 * dot(gp, gp)) - 0.08);`,
          )
          // Solto no vazio, o grão pega o sol de frente: brilha mais que o chão, que o recebe de raspão, e o pó novo é mais claro.
          .replace('#include <normal_fragment_maps>', `normal = mat3(viewMatrix) * uSun;`);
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
    const material = moonMaterial({
      color: 0x75736f,
      flatShading: true,
      key: 'lasca',
      patch: (shader: WebGLProgramParametersWithUniforms) => {
        shader.uniforms.uTime = this.uTime;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${FLIGHT_GLSL}`).replace(
          '#include <begin_vertex>',
          /* glsl */ `
          float age = uTime - aBorn.w;
          float fall = clamp(age, 0.0, aFly.w);
          // Um quique baixo e a pedra para.
          float hop = 0.28 * (${G.toFixed(4)} * aFly.w - aFly.y);
          float roll = clamp(age - aFly.w, 0.0, hop * ${(2 / G).toFixed(4)});
          vec3 middle = flight(fall) + vec3(aFly.x * 0.4, hop - ${(G / 2).toFixed(4)} * roll, aFly.z * 0.4) * roll;
          vec3 axis = normalize(vec3(aLook.w - 0.5, fract(aLook.w * 17.0) - 0.5, fract(aLook.w * 53.0) - 0.5));
          float turn = aLook.w * 40.0 + (fall + roll) * (2.0 + 9.0 * fract(aLook.w * 91.0));
          vec3 stone = position * aLook.x * vec3(1.0, 0.55 + 0.45 * aLook.w, 0.8);
          stone = stone * cos(turn) + cross(axis, stone) * sin(turn) + axis * dot(axis, stone) * (1.0 - cos(turn));
          vec3 transformed = age < 0.0 ? vec3(0.0) : middle + stone;`,
        );
      },
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** O pó sai em raios, como em volta das crateras novas, e não por igual. */
function ray(count: number): number {
  const k = Math.floor(Math.random() * count);
  return ((k + 0.5 * Math.sin(k * 7) + (Math.random() - 0.5) * 0.7) / count) * Math.PI * 2;
}

/** Pontinhos e, na proporção `soft`, punhados de pó fino, que se espalham com o tempo. */
function grain(soft: number, alpha: number, spread: number): [number, number, number] {
  return Math.random() < soft
    ? [0.08 + 0.28 * Math.random() ** 2, (0.2 + 0.25 * Math.random()) * alpha, spread]
    : [0.03 + 0.1 * Math.random() ** 4, 1, 0];
}

function chip(min: number, max: number): [number, number, number] {
  return [min + (max - min) * Math.random() ** 2.5, 1, Math.random()];
}

function attributes<T extends BufferGeometry>(geometry: T, buffer: InterleavedBuffer): T {
  geometry.setAttribute('aBorn', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('aFly', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('aLook', new InterleavedBufferAttribute(buffer, 4, 8));
  return geometry;
}

/** Pedra angulosa de 20 faces: cada ponta é puxada ou empurrada. */
function chipGeometry(): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 0);
  const p = geometry.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    // As faces não dividem pontas: o sorteio vem da posição, para a pedra continuar fechada.
    const k = 0.55 + 0.6 * rng(Math.round(p.getX(i) * 90 + p.getY(i) * 900 + p.getZ(i) * 9000))();
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  return geometry;
}
