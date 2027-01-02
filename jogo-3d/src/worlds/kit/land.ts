import {
  BufferGeometry,
  DataTexture,
  DataUtils,
  Float32BufferAttribute,
  HalfFloatType,
  LinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Frame, Tier } from '../../render/types';
import type { Assets } from './assets';

/** Relevo que se repete em x e em z. A altura (i, j), em metros, fica em (i, j) * period / n - period / 2; `n` é potência de 2. */
export interface Relief {
  readonly n: number;
  /** Metros até o relevo se repetir. Múltiplo de 8, que é o passo mais largo da malha. */
  readonly period: number;
  readonly h: Float32Array;
}

/**
 * Malha do chão: quadrados de `steps` metros, do mais fino (perto) ao mais largo (longe).
 * Cada nível vai até `reach` passos para os lados e para a frente. `view` é quanto a tela mais larga enxerga para cada
 * lado, por metro à frente: celular deitado de 21:9 ou monitor de 32:9.
 */
const MESH: Record<Tier, { steps: number[]; reach: [number, number]; view: number }> = {
  0: { steps: [2, 4, 8], reach: [14, 24], view: 1.2 },
  1: { steps: [1, 2, 4, 8], reach: [20, 32], view: 1.2 },
  2: { steps: [1, 2, 4, 8], reach: [36, 60], view: 1.8 },
};
/** Até onde o chão vai: passa do horizonte curvo, que fica a uns 330 m, e do ar mais limpo, que fecha em 420 m. */
const EDGE = { side: 352, ahead: 440, back: 24 };
/** A malha anda de tantos em tantos metros: todos os níveis caem sempre nos mesmos pontos do mundo. */
const SNAP = 8;
/** A inclinação da malha é medida entre pontos a tantos metros; o que for menor deve vir na luz assada ou na textura. */
const SLOPE = 4;

/** O que o fragmento recebe: x e z do ponto no mundo, e quanto o chão sobe por metro em x e em z. */
const VARYINGS = 'varying vec2 vGround; varying vec2 vSlope;\n';

/** O chão de qualquer mundo: uma malha só, fina perto da nave e larga longe, que anda com ela sobre um relevo que se repete. */
export class Land {
  readonly mesh: Mesh;
  readonly uniforms;

  constructor(private readonly tier: Tier, assets: Assets, readonly relief: Relief) {
    this.uniforms = { uShipZ: { value: 0 }, uHeight: { value: assets.keep(heightTexture(relief)) } };
    const { steps, reach, view } = MESH[tier];
    this.mesh = new Mesh(geometry(steps, reach, view));
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Chame dentro do `onBeforeCompile` do material do chão (Lambert ou Standard). */
  shape(shader: WebGLProgramParametersWithUniforms): void {
    const { steps, reach } = MESH[this.tier];
    Object.assign(shader.uniforms, this.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uHeight; uniform float uShipZ; ${VARYINGS}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', vertexGlsl(this.relief, steps.at(-1)!, reach));
    shader.fragmentShader = VARYINGS + shader.fragmentShader;
  }

  /** Altura da malha em qualquer ponto do mundo. O que assenta no chão usa esta conta, e não flutua nem afunda. */
  height(x: number, z: number): number {
    const { steps, reach } = MESH[this.tier];
    return heightAt(this.relief, x, z, steps.find((s) => Math.abs(x) < reach[0] * s * 0.85) ?? steps.at(-1)!);
  }

  update(f: Frame): void {
    this.uniforms.uShipZ.value = f.ship.z;
    this.mesh.position.z = Math.ceil(f.ship.z / SNAP) * SNAP;
  }
}

/** Altura do relevo como uma malha de quadrados de `step` metros o desenha. */
export function heightAt({ n, period, h }: Relief, x: number, z: number, step = period / n): number {
  const k = (step * n) / period;
  const at = (i: number, j: number) => h[((j * k + n / 2) & (n - 1)) * n + ((i * k + n / 2) & (n - 1))];
  const i = Math.floor(x / step);
  const j = Math.floor(z / step);
  const u = x / step - i;
  const v = z / step - j;
  const [b, c] = [at(i + 1, j), at(i, j + 1)];
  // Cada quadrado são dois triângulos, divididos pela diagonal b-c.
  if (u + v < 1) return at(i, j) * (1 - u - v) + b * u + c * v;
  return at(i + 1, j + 1) * (u + v - 1) + b * (1 - v) + c * (1 - u);
}

/** Alturas para o vértice. */
function heightTexture({ n, h }: Relief): DataTexture {
  // Um milhão de pontos: `Uint16Array.from` faria antes uma lista com todos, e custaria dez vezes mais.
  const half = new Uint16Array(h.length);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(h[i]);
  const t = new DataTexture(half, n, n, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Uma malha só, com níveis encaixados. A posição guarda (x, passo do nível, z). */
function geometry(steps: number[], [side, ahead]: [number, number], view: number): BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  let hole = { x: 0, z: 0 };
  steps.forEach((s, level) => {
    const last = level === steps.length - 1;
    const X = last ? EDGE.side : side * s;
    const Z = last ? EDGE.ahead : ahead * s;
    const ids = new Map<number, number>();
    const vertex = (x: number, z: number) => {
      const key = (x + 1000) * 4000 + z + 2000;
      let id = ids.get(key);
      if (id === undefined) {
        ids.set(key, (id = position.length / 3));
        position.push(x, s, z);
      }
      return id;
    };
    for (let z = -Z; z < EDGE.back; z += s)
      for (let x = -X; x < X; x += s) {
        if (z >= -hole.z && x >= -hole.x && x < hole.x) continue;
        if (Math.min(Math.abs(x), Math.abs(x + s)) > 24 + view * (EDGE.back - z)) continue;
        const [a, b, c, d] = [vertex(x, z), vertex(x + s, z), vertex(x, z + s), vertex(x + s, z + s)];
        index.push(a, c, b, b, c, d);
      }
    hole = { x: X, z: Z };
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return g;
}

/**
 * Perto da borda de um nível, os pontos que o próximo não tem deslizam até o vizinho que ele tem:
 * nenhuma fresta e nenhum salto quando a malha anda.
 */
const vertexGlsl = ({ n, period }: Relief, last: number, [side, ahead]: [number, number]) => /* glsl */ `
vec2 ground = (modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xz;
float cell = position.y;
if (cell < ${last.toFixed(1)}) {
  vec2 reach = vec2(${side.toFixed(1)}, ${ahead.toFixed(1)}) * cell - vec2(0.0, ${SNAP.toFixed(1)});
  vec2 edge = smoothstep(reach * 0.7, reach, vec2(abs(ground.x), uShipZ - ground.y));
  ground -= mod(ground, 2.0 * cell) * max(edge.x, edge.y);
}
vGround = ground;
vec2 at = ground / ${period.toFixed(1)} + ${(0.5 + 0.5 / n).toFixed(7)};
const float far = ${(SLOPE / period).toFixed(7)};
vSlope = vec2(
  texture2D(uHeight, at + vec2(far, 0.0)).r - texture2D(uHeight, at - vec2(far, 0.0)).r,
  texture2D(uHeight, at + vec2(0.0, far)).r - texture2D(uHeight, at - vec2(0.0, far)).r
) / ${(2 * SLOPE).toFixed(1)};
vec3 transformed = vec3(ground.x, texture2D(uHeight, at).r, ground.y - modelMatrix[3].z);
`;
