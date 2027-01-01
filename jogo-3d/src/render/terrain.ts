import {
  BufferGeometry,
  DataTexture,
  DataUtils,
  Float32BufferAttribute,
  Group,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
} from 'three';
import { DETAIL_SIZE, moonDetail } from './detail';
import { bakeSurface, heightfield, PERIOD, type Heightfield } from './heightfield';
import { moonMaterial } from './moon';
import { placeRocks, Scatter, SMALL } from './scatter';
import { SUN_DIR } from './stage';
import type { Frame, Part, Tier } from './types';

/**
 * Malha do chão: quadrados de `steps` metros, do mais fino (perto) ao mais largo (longe).
 * Cada nível vai até `reach` passos para os lados e para a frente.
 */
const MESH: Record<Tier, { steps: number[]; reach: [number, number] }> = {
  0: { steps: [2, 4, 8], reach: [20, 32] },
  1: { steps: [2, 4, 8], reach: [28, 44] },
  2: { steps: [1, 2, 4], reach: [36, 60] },
};
/** Até onde o chão vai. Passa do horizonte curvo, que fica a uns 330 m. */
const EDGE = { side: 352, ahead: 440, back: 24 };
/** A malha anda de tantos em tantos metros: todos os níveis caem sempre nos mesmos pontos do mundo. */
const SNAP = 8;

/** Chão da Lua: crateras, morros e pedras soltas. */
export class Terrain implements Part {
  readonly root = new Group();
  private readonly ground: Mesh;
  private readonly scatter: Scatter;
  private readonly shipZ = { value: 0 };

  constructor(tier: Tier) {
    const field = heightfield(tier === 0 ? 512 : 1024);
    const rocks = placeRocks(field);
    const { steps, reach } = MESH[tier];
    const surface = new DataTexture(bakeSurface(field, rocks.filter((r) => r.r >= SMALL), SUN_DIR), field.n, field.n, RGBAFormat);
    surface.minFilter = LinearMipmapLinearFilter;
    surface.magFilter = LinearFilter;
    surface.generateMipmaps = true;
    surface.anisotropy = [2, 4, 8][tier];
    surface.wrapS = surface.wrapT = RepeatWrapping;
    surface.needsUpdate = true;

    const uniforms = { uHeight: { value: heightTexture(field) }, uSurface: { value: surface }, uShipZ: this.shipZ };
    const material = moonMaterial({
      color: 0x48494b,
      detail: moonDetail(),
      detailScale: DETAIL_SIZE,
      detailStrength: 0.5,
      detailTaps: tier === 2 ? 3 : 1,
      key: `ground${tier}`,
      patch: (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\nuniform sampler2D uHeight; uniform float uShipZ;`)
          .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
          .replace('#include <begin_vertex>', vertexGlsl(steps.at(-1)!, reach));
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform sampler2D uSurface;`)
          .replace('#include <normal_fragment_begin>', surfaceGlsl(field.n))
          .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= sunlit;`);
      },
    });
    this.ground = new Mesh(groundGeometry(steps, reach), material);
    this.ground.receiveShadow = true;
    this.ground.frustumCulled = false;
    this.scatter = new Scatter(tier, rocks);
    this.root.add(this.ground, this.scatter.root);
  }

  update(f: Frame): void {
    this.shipZ.value = f.ship.z;
    this.ground.position.z = Math.ceil(f.ship.z / SNAP) * SNAP;
    this.scatter.update(f);
  }
}

/** Alturas de metro em metro, para o vértice. */
function heightTexture({ n, h }: Heightfield): DataTexture {
  const k = n / PERIOD;
  const data = new Uint16Array(PERIOD * PERIOD);
  for (let j = 0; j < PERIOD; j++) for (let i = 0; i < PERIOD; i++) data[j * PERIOD + i] = DataUtils.toHalfFloat(h[j * k * n + i * k]);
  const t = new DataTexture(data, PERIOD, PERIOD, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** Uma malha só, com níveis encaixados. A posição guarda (x, passo do nível, z). */
function groundGeometry(steps: number[], [side, ahead]: [number, number]): BufferGeometry {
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
        // Fora do campo de visão, mesmo em tela bem larga.
        if (Math.min(Math.abs(x), Math.abs(x + s)) > 24 + 1.15 * (EDGE.back - z)) continue;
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
const vertexGlsl = (last: number, [side, ahead]: [number, number]) => /* glsl */ `
vec2 ground = (modelMatrix * vec4(position.x, 0.0, position.z, 1.0)).xz;
float cell = position.y;
if (cell < ${last.toFixed(1)}) {
  vec2 reach = vec2(${side.toFixed(1)}, ${ahead.toFixed(1)}) * cell - vec2(0.0, ${SNAP.toFixed(1)});
  vec2 edge = smoothstep(reach * 0.7, reach, vec2(abs(ground.x), uShipZ - ground.y));
  ground -= mod(ground, 2.0 * cell) * max(edge.x, edge.y);
}
vec3 transformed = vec3(ground.x, texture2D(uHeight, (ground + 0.5) / ${PERIOD.toFixed(1)} + 0.5).r, ground.y - modelMatrix[3].z);
`;

const surfaceGlsl = (n: number) => /* glsl */ `
vec4 surface = texture2D(uSurface, vMoonP.xz / ${PERIOD.toFixed(1)} + ${(0.5 + 0.5 / n).toFixed(6)});
vec2 slope = surface.rg * 2.0 - 1.0;
slope *= abs(slope) * 1.5;
vec3 normal = normalize(mat3(viewMatrix) * vec3(-slope.x, 1.0, -slope.y));
vec3 nonPerturbedNormal = normal;
float sunlit = smoothstep(0.49, 0.54, surface.b);
diffuseColor.rgb *= surface.a * 1.992;
`;
