import { BatchedMesh, BufferAttribute, BufferGeometry, Color, FrontSide, Matrix4, type WebGLProgramParametersWithUniforms } from 'three';
import { rng } from '../sim/rng';
import type { Gate } from '../sim/gates';
import { moonDetail } from './detail';
import { moonMaterial } from './moon';
import { rockMesh, rubbleMesh, VARIANTS, type RockKind, type RockMesh } from './rockShape';
import type { Frame, Part, Tier } from './types';

/** Tamanho do menor pedaço de rocha, em metros: portal próximo e distante. */
export const CELL: Record<Tier, readonly [number, number]> = { 0: [1.1, 1.9], 1: [0.9, 1.6], 2: [0.72, 1.3] };
/** Metros da câmera até onde vale a malha fina: a troca acontece enquanto outro portal ainda esconde este. */
const NEAR = 118;
/** Portais vivos ao mesmo tempo: de 60 m atrás até o horizonte. */
const SLOTS = 13;

interface Slot {
  gate?: Gate;
  near?: boolean;
  /** Instância de cada peça: arco, sela e pedras no pé. */
  top: number;
  bottom: number;
  foot: number;
}

/** Portais de rocha: uma sela que sobe do chão e um arco partido por cima, num só desenho. */
export class GateRocks implements Part {
  readonly root: BatchedMesh;
  private readonly slots: Slot[] = [];
  /** Identificador de cada forma: [fina, distante]. */
  private readonly shapes: Record<RockKind | 'foot', [number, number][]> = { upper: [], lower: [], foot: [] };
  /** Arco em que o voo começa: muda a cada partida. */
  private first = 0;
  private readonly lit = { value: 0 };
  private readonly matrix = new Matrix4();
  private readonly tint = new Color();

  constructor(tier: Tier) {
    const geometries: BufferGeometry[] = [];
    const add = (near: RockMesh, far: RockMesh) => {
      // A cópia espelhada dobra as variações sem custo no desenho.
      return [false, true].map((flip): [number, number] => {
        geometries.push(toGeometry(near, flip), toGeometry(far, flip));
        return [geometries.length - 2, geometries.length - 1];
      });
    };
    const [fine, coarse] = CELL[tier];
    for (const kind of ['upper', 'lower'] as const)
      for (let v = 0; v < VARIANTS; v++) this.shapes[kind].push(...add(rockMesh(kind, v, fine), rockMesh(kind, v, coarse)));
    for (let v = 0; v < 2; v++) this.shapes.foot.push(...add(rubbleMesh(v, 8 + tier * 8), rubbleMesh(v, 3)));

    const material = moonMaterial({
      color: 0x545556,
      vertexColors: true,
      flatShading: true,
      shadowSide: FrontSide,
      detail: moonDetail(),
      detailScale: 7,
      detailStrength: 0.75,
      projection: 'triplanar',
      key: 'portal',
      patch: (shader) => this.patch(shader),
    });
    const vertices = geometries.reduce((n, g) => n + g.attributes.position.count, 0);
    const indices = geometries.reduce((n, g) => n + g.index!.count, 0);
    this.root = new BatchedMesh(SLOTS * 3, vertices, indices, material);
    this.root.castShadow = this.root.receiveShadow = true;
    this.root.frustumCulled = false;
    this.root.sortObjects = false;
    for (const g of geometries) {
      this.root.addGeometry(g);
      g.dispose();
    }
    const spare = () => {
      const id = this.root.addInstance(0);
      this.root.setVisibleAt(id, false);
      return id;
    };
    for (let i = 0; i < SLOTS; i++) this.slots.push({ top: spare(), bottom: spare(), foot: spare() });
  }

  /** Os portais depois do próximo escurecem aos poucos, para o próximo vão saltar à vista. */
  private patch(shader: WebGLProgramParametersWithUniforms): void {
    shader.uniforms.uLit = this.lit;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRockY;')
      .replace('#include <project_vertex>', 'vRockY = (batchingMatrix * vec4(transformed, 1.0)).y;\n#include <project_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRockY;\nuniform float uLit;')
      .replace(
        '#include <lights_lambert_fragment>',
        /* glsl */ `{
          // Grão fino da pedra, projetado só no eixo principal da face.
          vec3 axis = abs(moonFace);
          vec2 uv = axis.z > max(axis.x, axis.y) ? vMoonP.xy : axis.x > axis.y ? vMoonP.zy : vMoonP.xz;
          vec4 grain = texture2D(uDetail, uv * 0.41);
          // Faces planas com quinas gastas, não lapidadas.
          normal = normalize(mix(normal, normalize(mat3(viewMatrix) * vMoonN), 0.2));
          normal = normalize(normal - mat3(viewMatrix) * vec3(grain.xy * 2.0 - 1.0, 0.0) * 0.35);
          // Fratura nova, mais clara, com a beirada irregular.
          float fresh = smoothstep(0.35, 0.8, vColor.a + 0.3 * (grain.a - 0.5));
          diffuseColor.rgb *= (0.65 + 0.7 * grain.a) * (1.0 + 1.5 * fresh);
          // Pedra limpa espalha menos a luz que a poeira: o lado oposto ao sol escurece mais.
          diffuseColor.rgb *= 0.42 + 0.72 * saturate(dot(normal, directionalLights[0].direction));
          diffuseColor.rgb *= 1.0 - 0.7 * smoothstep(uLit, uLit + 46.0, vViewPosition.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.116, 0.113, 0.109), 0.55 * (1.0 - smoothstep(0.1, 0.9, vRockY + grain.a - 0.5)));
        }
        #include <lights_lambert_fragment>`,
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `#include <lights_fragment_end>
        {
          // O chão iluminado clareia a rocha por baixo; sem isso a sombra se confunde com o céu preto.
          float down = 0.5 - 0.5 * dot(normal, viewMatrix[1].xyz);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.40, 0.395, 0.38) * (0.35 + 0.65 * down);
        }`,
      );
  }

  update(f: Frame): void {
    const eye = f.camera.position.z;
    let next = 0;
    for (const g of f.gates) {
      const slot = this.slots[g.index % SLOTS];
      const distance = eye + g.z;
      if (!next && !g.passed) next = distance;
      if (slot.gate !== g) this.place(slot, g);
      const near = distance < NEAR;
      if (slot.near !== near) this.setDetail(slot, near);
    }
    // Entre um portal e o seguinte o valor fica parado: nada clareia de repente.
    this.lit.value = Math.max(next, 62) + 4;
  }

  private place(slot: Slot, g: Gate): void {
    slot.gate = g;
    if (g.index === 0) this.first = Math.floor(g.look * VARIANTS);
    slot.near = undefined;
    const { root, matrix } = this;
    root.setMatrixAt(slot.top, matrix.makeTranslation(0, g.y + g.gap / 2, -g.z));
    root.setMatrixAt(slot.bottom, matrix.makeTranslation(0, g.y - g.gap / 2, -g.z));
    root.setMatrixAt(slot.foot, matrix.makeTranslation(0, 0, -g.z));
    const r = rng(g.look * 2 ** 32);
    this.tint.setScalar(0.88 + 0.24 * r());
    this.tint.b *= 0.95 + 0.08 * r();
    for (const id of [slot.top, slot.bottom, slot.foot]) {
      root.setColorAt(id, this.tint);
      root.setVisibleAt(id, true);
    }
  }

  private setDetail(slot: Slot, near: boolean): void {
    slot.near = near;
    const { upper, lower, foot } = this.shapes;
    const { index, look } = slot.gate!;
    const level = near ? 0 : 1;
    // Passa por todas as variantes antes de repetir, cada volta em outra ordem, e dois vizinhos nunca são iguais.
    const bits = Math.floor(look * 2 ** 16);
    const choose = (list: readonly [number, number][], step: number, mirror: number) =>
      list[((step % (list.length / 2)) * 2 + (mirror & 1)) % list.length][level];
    this.root.setGeometryIdAt(slot.top, choose(upper, this.first + index * 2 + Math.floor(index / VARIANTS), bits));
    this.root.setGeometryIdAt(slot.bottom, choose(lower, index + (bits >> 4), bits >> 1));
    this.root.setGeometryIdAt(slot.foot, choose(foot, bits >> 8, bits >> 2));
  }
}

function toGeometry(m: RockMesh, flip: boolean): BufferGeometry {
  const [position, normal] = [m.position.slice(), m.normal.slice()];
  const index = m.index.slice();
  if (flip) {
    for (let i = 0; i < position.length; i += 3) {
      position[i] *= -1;
      normal[i] *= -1;
    }
    for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  }
  return new BufferGeometry()
    .setAttribute('position', new BufferAttribute(position, 3))
    .setAttribute('normal', new BufferAttribute(normal, 3))
    .setAttribute('color', new BufferAttribute(m.color, 4))
    .setIndex(new BufferAttribute(index, 1));
}
