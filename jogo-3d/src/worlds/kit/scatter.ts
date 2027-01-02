import {
  BufferGeometry,
  CustomBlending,
  DoubleSide,
  FrontSide,
  Group,
  Int16BufferAttribute,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  SrcColorFactor,
  Uint16BufferAttribute,
  Uint32BufferAttribute,
  ZeroFactor,
  type Color,
  type ColorRepresentation,
  type IUniform,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { bendShader } from '../../render/bend';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import { rng } from '../../sim/rng';
import type { Paint } from '../types';
import type { Assets } from './assets';
import { SHADOW, shoulder, TOP } from './ground';
import type { Land } from './land';
import { AIR_GLSL, type Air } from './sky';

/** Uma pedra solta, em metros. */
export interface Rock {
  x: number;
  z: number;
  /** Raio. */
  r: number;
}

export interface ScatterOptions {
  tier: Tier;
  /** Pasta com `pedras.json` e `pedras-<nível>.webp`, feitos por scripts/terreno.py. */
  assets: Assets;
  land: Land;
  /** As pedras de um período do relevo. */
  rocks: readonly Rock[];
  /** As texturas de luz do chão: a dos morros (`uRelevo`) diz quem está na sombra, a dos grãos (`uGraos`) cobre a pedra. */
  maps: Record<string, IUniform>;
  /** A poeira, que também cobre o pé de cada pedra, e a pedra. */
  dust: Color;
  rock: ColorRepresentation;
  /** A luz que sai do chão liso, para `shoulder`. */
  flat: number;
  paint: Paint;
  /** Onde há ar a sombra não é preta: `shade` é quanto da luz do chão liso sobra nela, e `tint`, se houver, o que de fato a desenha. */
  air?: { air: Air; shade: number; tint?: Color };
}

/** Pedras até este raio só aparecem perto; as maiores, até o horizonte. */
export const SMALL = 0.65;
/** Metros à frente até onde vão as grandes em detalhe e todas as grandes. */
const SEEN = { fine: 112, large: 400 };
/** Metros atrás da nave que a câmera ainda pode ver. */
const BACK = 12;
/** A janela de pedras anda de tantos em tantos metros. */
const STRIDE = 16;
/** De metros à frente da nave para metros desde o fundo da janela. */
const reach = (ahead: number) => ahead + STRIDE + BACK;
/** Partes de metro e partes de raio guardadas em cada inteiro de 16 bits. */
const PACK = { place: 127, high: 8192 };
/** Menor pedra de cada aparelho, até onde vão as pequenas e a partir de que raio usar a forma média e a detalhada. */
const LOOK: Record<Tier, { smallest: number; seen: number; lod: [number, number] }> = {
  0: { smallest: 0.38, seen: 64, lod: [1, 9] },
  1: { smallest: 0.2, seen: 76, lod: [0.4, 1.3] },
  2: { smallest: 0.16, seen: 104, lod: [0.28, 0.8] },
};

/** Uma forma simplificada: pontos em milésimos do raio, medidos do centro da pedra, na altura do chão. */
interface Shape {
  p: number[];
  i: number[];
}
/** O que scripts/terreno.py tirou das pedras escaneadas: [pedra][0 = detalhada, 1 = média, 2 = simples]. */
type Scans = Shape[][];
/** O atlas tem 4 x 4 discos, cada um com uma pedra vista de cima, aberta até este ângulo a partir do topo. */
const DISC = { cells: 4, tilt: MathUtils.degToRad(108) };

/** Um período inteiro de pedras numa malha só. A janela escolhe o pedaço que vai para a tela: de `near` a `far` metros desde o fundo dela. */
interface Batch {
  mesh: Mesh;
  near: number;
  far: number;
  /** z de cada pedra, da mais perto para a mais longe, e onde começam os índices dela. */
  z: number[];
  first: number[];
}

/** Pedras soltas, escaneadas de verdade, e a sombra de cada uma deitada no chão. */
export class Scatter {
  readonly root = new Group();
  private readonly batches: Batch[] = [];
  private readonly atlas: IUniform = { value: null };
  private window = NaN;

  constructor(private readonly options: ScatterOptions) {}

  async load(): Promise<void> {
    const { tier, assets, land, rocks } = this.options;
    const [scans, atlas] = await Promise.all([
      assets.json<Scans>('pedras.json'),
      assets.texture(`pedras-${tier}.webp`, { gray: true, anisotropy: 2 }),
    ]);
    this.atlas.value = atlas;
    const { smallest, seen, lod } = LOOK[tier];
    const height: Ground = (x, z) => land.height(x, z);
    const level = (r: number) => (r < lod[0] ? 2 : r < lod[1] ? 1 : 0);
    const small = rocks.filter((r) => r.r >= smallest && r.r < SMALL);
    const large = rocks.filter((r) => r.r >= SMALL);
    const stones = (rocks: Rock[], lod: (r: number) => number, far: number) => build(rocks, scans, lod, height, reach(far));
    const shadows = (rocks: Rock[], lod: number, far: number) => build(rocks, scans, () => lod, height, reach(far), true);
    // De longe, e na sombra, uma forma mais simples basta.
    const [rock, shadow] = [this.rock(SEEN.large), this.shadow(SEEN.large)];
    this.add(stones(small, level, seen), this.rock(seen), 0, seen);
    this.add(shadows(small, 2, seen), this.shadow(seen), 0, seen);
    this.add(stones(large, level, SEEN.fine), rock, 0, SEEN.fine);
    this.add(shadows(large, tier ? 1 : 2, SEEN.fine), shadow, 0, SEEN.fine);
    this.add(stones(large, () => 2, SEEN.large), rock, SEEN.fine, SEEN.large);
    this.add(shadows(large, 2, SEEN.large), shadow, SEEN.fine, SEEN.large);
  }

  update(f: Frame): void {
    const at = Math.floor(f.ship.z / STRIDE);
    if (at === this.window) return;
    this.window = at;
    const { period } = this.options.land.relief;
    const back = (at + 1) * STRIDE + BACK;
    for (const { mesh, near, far, z, first } of this.batches) {
      // As pedras dão a volta no período; os índices do começo estão repetidos no fim para a janela nunca se partir.
      const behind = z.map((v) => back - v - Math.floor((back - v) / period) * period);
      let start = behind.indexOf(Math.min(...behind));
      let end = start + z.length;
      while (start < end && behind[start % z.length] < near) start++;
      while (end > start && behind[(end - 1) % z.length] >= far) end--;
      mesh.position.z = at * STRIDE;
      mesh.geometry.setDrawRange(first[start], first[end] - first[start]);
    }
  }

  private add({ geometry, z, first }: ReturnType<typeof build>, material: Material, near: number, far: number): void {
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    // Primeiro o chão, depois a sombra das pedras, e as pedras por cima dela.
    mesh.renderOrder = material instanceof MeshBasicMaterial ? 1 : 2;
    this.root.add(mesh);
    this.batches.push({ mesh, near: near && reach(near), far: reach(far), z, first });
    this.window = NaN;
  }

  private rock(seen: number): Material {
    const { tier, land, dust, rock, flat, paint, air } = this.options;
    const { period } = land.relief;
    const shade = air?.shade ?? 0;
    return paint({
      color: rock,
      key: `rocks${seen}${tier}`,
      patch: (shader) => {
        this.place(shader, seen, /* glsl */ `
          vRock = vec3(uv, smoothstep(-0.05, 0.3, rock.w));
          // O lado do sol, onde a poeira do pé está clara.
          vSunny = smoothstep(-0.1, 0.4, dot(normalize(position.xz), normalize(vec2(${SUN_DIR.x.toFixed(4)}, ${SUN_DIR.z.toFixed(4)}))));
          // Está no sol o ponto cujo raio chega a um chão claro: o topo da pedra sai da sombra do morro antes do pé.
          vec2 lands = rock.xz + 0.001 * (position.xz + vec2(${RAY.x.toFixed(4)}, ${RAY.z.toFixed(4)}) * position.y);
          vLit = smoothstep(${[0.15, 0.5].map((v) => (shade + (1 - shade) * v).toFixed(3))}, texture2D(uRelevo, lands / ${period.toFixed(1)} + 0.5).r * ${TOP.toFixed(1)});`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vRock; varying float vLit; varying float vSunny; uniform sampler2D uAtlas; uniform sampler2D uGraos;\n${shoulder(flat)}`)
          .replace('#include <shadowmap_pars_fragment>', SHADOW(tier))
          // A luz já está assada na textura; a normal é a do chão. No pé, a pedra está coberta de poeira.
          .replace('#include <normal_fragment_begin>', `vec3 normal = normalize(viewMatrix[1].xyz);\nvec3 nonPerturbedNormal = normal;`)
          .replace('#include <color_fragment>', `diffuseColor.rgb = mix(vec3(${dust.toArray().map((v) => v.toFixed(4))}), diffuseColor.rgb, vRock.z);`)
          .replace(
            '#include <lights_fragment_begin>',
            `#include <lights_fragment_begin>
            float grain = ${tier ? `0.3 + 0.7 * texture2D(uGraos, vRock.xy * 2.6).r * ${TOP.toFixed(1)}` : '1.0'};
            reflectedLight.directDiffuse *= mix(vSunny, texture2D(uAtlas, vRock.xy).r * ${TOP.toFixed(1)}, smoothstep(0.0, 0.6, vRock.z)) * grain * vLit;
            reflectedLight.directDiffuse *= shoulder(reflectedLight.directDiffuse.g);`,
          );
      },
    });
  }

  /** A sombra já vem deitada no chão: nítida a qualquer distância, e fora do mapa de sombra. */
  private shadow(seen: number): Material {
    const { air, land } = this.options;
    const material = new MeshBasicMaterial({ color: 0x030303, depthWrite: false, side: DoubleSide });
    if (air) {
      // Com ar ela só escurece o chão, e de longe o ar a apaga. Uma face só, para não escurecer duas vezes.
      material.setValues({ side: FrontSide, toneMapped: false, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor });
      if (air.tint) material.color.copy(air.tint);
      else material.color.setScalar(air.shade);
    }
    material.customProgramCacheKey = () => `rock-shadow${seen}|${land.relief.period}${air ? '|ar' : ''}`;
    material.onBeforeCompile = (shader) => {
      if (!air) bendShader(shader);
      this.place(shader, seen, 'vLit = rock.w;');
      // Um pouco para perto da câmera, na mesma linha de visão: fica sempre por cima do chão.
      shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>', `${air ? 'vRay = mvPosition.xyz * mat3(viewMatrix);' : ''} gl_Position = projectionMatrix * vec4(mvPosition.xyz * 0.98, 1.0);`);
      if (air) {
        Object.assign(shader.uniforms, air.air.uniforms);
        shader.vertexShader = `varying vec3 vRay;\n${shader.vertexShader}`;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vRay;\n${AIR_GLSL}`)
          .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), hazeAt(vRay));');
      }
      // O que está enterrado não faz sombra. O pé também não: a forma simples vazaria por baixo da detalhada, do lado do sol.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vLit;')
        .replace('#include <clipping_planes_fragment>', 'if (vLit < 0.1) discard;');
    };
    return material;
  }

  /** Posição da pedra na janela. Ela cresce na borda, em vez de surgir pronta. */
  private place(shader: WebGLProgramParametersWithUniforms, seen: number, body: string): void {
    const { land, maps } = this.options;
    Object.assign(shader.uniforms, land.uniforms, maps, { uAtlas: this.atlas });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 spot; varying vec3 vRock; varying float vLit; varying float vSunny;\nuniform sampler2D uRelevo; uniform float uShipZ;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace(
        '#include <begin_vertex>',
        `vec4 rock = spot / vec4(vec3(${PACK.place.toFixed(1)}), ${PACK.high.toFixed(1)});
        float back = ${(STRIDE + BACK).toFixed(1)};
        vec3 center = vec3(rock.xy, back - mod(modelMatrix[3].z + back - rock.z, ${land.relief.period.toFixed(1)}));
        float grow = 1.0 - smoothstep(${(seen - 34).toFixed(1)}, ${(seen - 18).toFixed(1)}, uShipZ - modelMatrix[3].z - center.z);
        vec3 transformed = center + position * 0.001 * grow;
        ${body}`,
      );
  }
}

/** Altura do chão desenhado, e inclinação dos raios do sol: quanto andam para cada metro que descem. */
type Ground = (x: number, z: number) => number;
const RAY = { x: -SUN_DIR.x / SUN_DIR.y, z: -SUN_DIR.z / SUN_DIR.y };

/** Quantos metros um raio desce até bater no chão, partindo de (x, y, z). */
function drop(ground: Ground, x: number, y: number, z: number, high: number): number {
  const above = (t: number) => y - t - ground(x + RAY.x * t, z + RAY.z * t);
  let [a, b] = [0, high * 0.5];
  while (above(b) > 0 && b < high * 4) [a, b] = [b, b * 1.5];
  for (let i = 0; i < 5; i++) {
    const m = (a + b) / 2;
    if (above(m) > 0) a = m;
    else b = m;
  }
  return b;
}

/** Junta as pedras, ou as sombras delas, numa malha só, da mais perto para a mais longe. */
function build(rocks: Rock[], scans: Scans, level: (r: number) => number, ground: Ground, far: number, shadow = false) {
  const sorted = [...rocks].sort((a, b) => b.z - a.z);
  const pick = sorted.map((rock) => {
    // O sorteio depende só do lugar: a pedra e a sombra dela saem iguais.
    const rand = rng(Math.round((rock.x * 977 + rock.z) * 1000));
    const which = Math.floor(rand() * scans.length);
    return { rock, rand, which, shape: scans[which][level(rock.r)] };
  });
  const points = pick.reduce((n, { shape }) => n + shape.p.length / 3, 0);
  const corners = pick.reduce((n, { shape }) => n + shape.i.length, 0);
  const position = new Int16Array(points * 4);
  const uv = new Uint16Array(points * 2);
  // Por ponto: onde está a pedra (x, chão, z) e a altura dele acima do chão, em raios. Nas unidades de PACK, para caber em 8 bytes.
  const at = new Int16Array(points * 4);
  const index = new Uint32Array(corners);
  const first = [0];
  let v = 0;
  let c = 0;
  pick.forEach(({ rock: { x, z, r }, shape, which, rand }) => {
    // Um giro pequeno: a luz assada ainda vale.
    const a = (rand() - 0.5) * 0.5;
    const [cos, sin] = [Math.cos(a) * r * 0.001, Math.sin(a) * r * 0.001];
    const tall = r * 0.001 * (0.75 + 0.4 * rand());
    const sink = r * 0.13 * rand();
    const [cx, cy] = [(which % DISC.cells) + 0.5, Math.floor(which / DISC.cells) + 0.5];
    const y = ground(x, z);
    for (const i of shape.i) index[c++] = v + i;
    first.push(c);
    for (let k = 0; k < shape.p.length / 3; k++, v++) {
      const [px, up, pz] = shape.p.slice(k * 3, k * 3 + 3);
      let [dx, dz] = [px * cos + pz * sin, pz * cos - px * sin];
      const high = up * tall - sink;
      // O pé acompanha a ladeira: nenhuma pedra fica no ar.
      let py = ground(x + dx, z + dz) + high;
      if (shadow && high > 0) {
        const t = drop(ground, x + dx, py, z + dz, high);
        dx += RAY.x * t;
        dz += RAY.z * t;
        py -= t;
      }
      position.set([dx * 1000, (py - y) * 1000, dz * 1000], v * 4);
      const flat = Math.hypot(px, pz);
      const out = Math.atan2(flat, up) / DISC.tilt / 2 / (flat || 1);
      uv.set([((cx + px * out) / DISC.cells) * 65535, ((cy + pz * out) / DISC.cells) * 65535], v * 2);
      at.set([x * PACK.place, y * PACK.place, z * PACK.place, (high / r) * PACK.high], v * 4);
    }
  });
  // Uma janela inteira de novo no fim.
  const again = sorted.filter((r) => sorted[0].z - r.z < far).length;
  const indices = new Uint32Array(corners + first[again]);
  indices.set(index);
  indices.set(index.subarray(0, first[again]), corners);
  for (let n = 1; n <= again; n++) first.push(corners + first[n]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Int16BufferAttribute(position, 4));
  if (!shadow) geometry.setAttribute('uv', new Uint16BufferAttribute(uv, 2, true));
  geometry.setAttribute('spot', new Int16BufferAttribute(at, 4));
  geometry.setIndex(new Uint32BufferAttribute(indices, 1));
  return { geometry, z: sorted.map((r) => r.z), first };
}
