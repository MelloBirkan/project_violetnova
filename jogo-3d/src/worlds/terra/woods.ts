import { DataTexture, InstancedBufferAttribute, InstancedBufferGeometry, Float32BufferAttribute, LinearFilter, MathUtils, Mesh, RedFormat, RepeatWrapping, ShaderMaterial, type IUniform } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';
import type { Assets } from '../kit/assets';
import { heightAt, type Relief } from '../kit/land';
import { AIR_GLSL, type Air } from '../kit/sky';
import { FIELD_GLSL } from './ground';

const { smoothstep } = MathUtils;
/** Lado de um grupo de árvores do atlas, em metros. O mesmo número de scripts/terra-campo.py. */
export const TREE = 10;
/** Nenhuma árvore mais perto que isto do meio do caminho: dentro dele só as muralhas fazem sombra. */
export const CLEARING = 34;
/** Desenhos do atlas: quatro grupos pequenos e, com o dobro da largura, uma sebe e um capão. Até que altura cada um vai, em metros. */
const HIGH = [9, 9, 9, 6.5, 4.5, 9.5];
const HEDGE = 4;
const COPSE = 5;

export interface Tree {
  x: number;
  z: number;
  size: number;
  kind: number;
}

/** Sebes que dividem os pastos, capões no alto e árvores soltas, sempre nos mesmos lugares do relevo. */
export function plantWoods({ period }: Relief): Tree[] {
  const rand = rng(11);
  const between = (a: number, b: number) => a + (b - a) * rand();
  const side = (near: number, far: number) => (rand() < 0.5 ? -1 : 1) * between(near, far);
  const along = () => between(-period / 2, period / 2);
  const trees: Tree[] = [];
  for (let i = 0; i < 9; i++) {
    const [x, z, turn] = [side(58, 110), along(), between(-0.5, 0.5)];
    for (let j = 0; j < 4; j++) trees.push({ x: x + Math.sign(x) * j * 17, z: z + j * 17 * turn, size: between(0.85, 1.15), kind: rand() < 0.8 ? HEDGE : COPSE });
  }
  for (let i = 0; i < 9; i++) trees.push({ x: side(80, 190), z: along(), size: between(0.9, 1.3), kind: COPSE });
  for (let i = 0; i < 34; i++) trees.push({ x: side(CLEARING + 4, 150), z: along(), size: between(0.6, 1.15), kind: Math.floor(rand() * 4) });
  return trees;
}

/**
 * Quanto do sol chega a cada lugar do campo: sombra mole de nuvem nas encostas e a das árvores, deitada no capim. No caminho
 * da nave o sol nunca falta: é ele que ilumina a nave.
 */
function shadeMap(trees: Tree[], { period }: Relief): DataTexture {
  const n = 256;
  const data = new Uint8Array(n * n);
  const step = period / n;
  const turn = (2 * Math.PI) / period;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [x, z] = [(i + 0.5) * step - period / 2, (j + 0.5) * step - period / 2];
      const cloud = Math.sin(3 * turn * x + 1.3 * Math.sin(turn * z)) + Math.sin(2 * turn * z + 1.7 * Math.sin(turn * x + 1));
      data[j * n + i] = 255 * (1 - 0.5 * smoothstep(cloud, 0.2, 1.1) * smoothstep(Math.abs(x), 18, 60));
    }
  // Cada altura da copa faz sombra mais longe do pé que a de baixo.
  for (const { x, z, size, kind } of trees) {
    const [high, half] = [HIGH[kind] * size, (TREE * size * (kind < HEDGE ? 1 : 2)) / 2];
    for (let h = 0; h < high; h += 0.5) {
      const wide = half * (kind < HEDGE ? Math.sqrt(Math.max(0.1, 1 - ((h / high - 0.6) / 0.42) ** 2)) : 0.95);
      const row = Math.floor((z - (SUN_DIR.z / SUN_DIR.y) * h) / step) & (n - 1);
      for (let d = -half; d <= half; d += step / 2) {
        const at = ((row + n / 2) & (n - 1)) * n + ((Math.floor((x - (SUN_DIR.x / SUN_DIR.y) * h + d) / step) + n / 2) & (n - 1));
        data[at] = Math.min(data[at], 255 * (1 - 0.75 * smoothstep(wide - Math.abs(d), -1, 2)));
      }
    }
  }
  const t = new DataTexture(data, n, n, RedFormat);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** As árvores das colinas: cartões fotografados com o sol do jogo, numa chamada de desenho só. Dão o tamanho do vale. */
export class Woods implements Part {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly uAtlas: IUniform = { value: null };

  constructor(private readonly tier: Tier, private readonly assets: Assets, relief: Relief, maps: Record<string, IUniform>, air: Air) {
    const trees = plantWoods(relief);
    maps.uShade.value = assets.keep(shadeMap(trees, relief));
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute('root', new InstancedBufferAttribute(Float32Array.from(trees.flatMap(({ x, z }) => [x, heightAt(relief, x, z), z])), 3));
    geometry.setAttribute('sort', new InstancedBufferAttribute(Float32Array.from(trees.flatMap(({ size, kind }) => [size, kind])), 2));
    const material = new ShaderMaterial({
      alphaToCoverage: tier > 0,
      uniforms: { ...maps, ...air.uniforms, uAtlas: this.uAtlas },
      vertexShader: vertex(relief.period),
      fragmentShader: FRAGMENT(tier),
    });
    this.root = new Mesh(geometry, material);
    this.root.frustumCulled = false;
    this.root.renderOrder = 1;
  }

  async load(): Promise<void> {
    this.uAtlas.value = await this.assets.texture(`arvores-${this.tier}.webp`, { color: true });
  }

  update(): void {}
}

const vertex = (period: number) => /* glsl */ `
${FIELD_GLSL}
attribute vec3 root; attribute vec2 sort;
varying vec2 vUv; varying vec3 vRay, vLight;
void main() {
  // O relevo se repete: quem fica para trás da câmera reaparece lá na frente, ainda sem altura.
  vec3 foot = vec3(root.xy, uShip.z + 24.0 - mod(uShip.z + 24.0 - root.z, ${period.toFixed(1)}));
  float wide = step(${HEDGE.toFixed(1)} - 0.5, sort.y);
  vec2 toward = cameraPosition.xz - foot.xz;
  // Em vez de surgir do ar, como o resto, ela cresce de trás do morro.
  float grown = 1.0 - smoothstep(290.0, 390.0, length(toward));
  toward = normalize(toward);
  vec2 size = ${TREE.toFixed(1)} * sort.x * vec2(1.0 + wide, grown);
  vec3 p = foot + vec3(toward.y * position.x * size.x, (position.y - 0.045) * size.y, -toward.x * position.x * size.x);
  float across = wide > 0.5 ? 0.5 * (sort.y - ${HEDGE.toFixed(1)}) : 0.25 * sort.y;
  vUv = vec2(across + (0.5 + position.x * 0.99) * (0.25 + 0.25 * wide), (wide + 0.995 - position.y * 0.99) * 0.5);
  // A luz da copa é a de quem está do lado do sol dela, fora da sombra que ela mesma deita.
  vLight = mix(SHADE, vec3(1.0), shadeAt(foot.xz + ${`vec2(${(SUN_DIR.x * 7).toFixed(2)}, ${(SUN_DIR.z * 7).toFixed(2)})`}));
  vRay = p - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = (tier: Tier) => /* glsl */ `
#include <common>
${AIR_GLSL}
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec3 vRay, vLight;
void main() {
  vec4 c = texture2D(uAtlas, vUv);
  ${tier ? 'float cover = min(c.a * 1.2, 1.0);\n  if (cover < 0.06) discard;' : 'const float cover = 1.0;\n  if (c.a < 0.4) discard;'}
  // O ar conta pela metade: escura contra um céu claro, a árvore viraria um vulto transparente.
  gl_FragColor = vec4(throughAir(c.rgb / max(c.a, 0.02) * vLight, 0.5 * vRay, 0.0), cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
