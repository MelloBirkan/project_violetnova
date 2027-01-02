import {
  DataTexture,
  DataUtils,
  DoubleSide,
  HalfFloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Float32BufferAttribute,
  LinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  type IUniform,
  type PerspectiveCamera,
} from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import type { Relief } from '../kit/land';
import { FIELD_GLSL } from './ground';

/** A malha anda de tantos em tantos metros; o passo de cada camada cabe inteiro aqui dentro. */
export const SNAP = 8;
/** Metros atrás da nave em que a câmera ainda vê chão. */
const BACK = 6;
/**
 * Camadas de touceiras: [metros de través, metros ao longo do voo, até onde vai]. Cada uma soma densidade até a sua
 * distância. Como de longe cada touceira tapa mais chão, a cobertura fica igual do pé da câmera até a última.
 */
export const LAYERS: Record<Tier, [number, number, number][]> = {
  0: [[3.2, 1.6, 84], [2.2, 1.6, 44], [1.6, 1, 28]],
  1: [[2.8, 1, 118], [3, 1, 80], [2.2, 1, 54], [1.6, 1, 38], [1.3, 0.8, 26]],
  2: [[1.5, 1, 128], [1.5, 0.8, 84], [1.1, 0.8, 56], [0.9, 0.8, 38], [0.8, 0.8, 26]],
};
/** Quanto a tela enxerga para cada lado, por metro à frente: cada faixa só é desenhada na tela que a alcança. */
export const VIEWS = [0.36, 0.62, 0.88, 1.06, 1.3, 1.85];

/**
 * O que nasce do chão: cartões com capim e flores assados no sol do jogo. Uma malha só, sempre a mesma: cada cartão é
 * uma casa de uma grade presa ao mundo, e a placa de vídeo sorteia nela o lugar, o tamanho e a planta. O processador não
 * sabe onde está nenhuma touceira.
 */
export class Meadow implements Part {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Cartões de cada faixa de tela, somados. */
  private readonly counts: number[];
  private readonly uniforms: Record<string, IUniform>;
  private view = 0;

  constructor(private readonly tier: Tier, private readonly assets: Assets, relief: Relief, maps: Record<string, IUniform>) {
    const { cells, counts } = grid(tier);
    this.counts = counts;
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute('cell', new InstancedBufferAttribute(cells, 3));
    this.uniforms = {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...maps,
      uAtlas: { value: null },
      uRelief: { value: assets.keep(reliefTexture(relief)) },
    };
    const material = new ShaderMaterial({
      lights: true,
      side: DoubleSide,
      // Sem suavização de borda na tela, o recorte duro viraria repolho: no nível 0 a folha se mistura com o que está atrás.
      alphaToCoverage: tier > 0,
      transparent: tier === 0,
      depthWrite: tier > 0,
      uniforms: this.uniforms,
      vertexShader: vertex(tier, relief),
      fragmentShader: fragment(tier),
    });
    this.root = new Mesh(geometry, material);
    this.root.frustumCulled = false;
    this.root.receiveShadow = true;
    // Depois do chão: o que ele já tampou não é pintado duas vezes. Misturado, antes do fogo e da poeira.
    this.root.renderOrder = tier ? 1 : -1;
  }

  async load(): Promise<void> {
    this.uniforms.uAtlas.value = await this.assets.texture(`folhas-${this.tier}.webp`, { color: true, anisotropy: this.tier ? 2 : 1 });
  }

  update(f: Frame): void {
    this.root.position.z = Math.ceil(f.ship.z / SNAP) * SNAP;
    const view = 1 / (f.camera as PerspectiveCamera).projectionMatrix.elements[0];
    if (view === this.view) return;
    this.view = view;
    const last = VIEWS.findIndex((v) => v >= view);
    this.root.geometry.instanceCount = this.counts[last < 0 ? VIEWS.length - 1 : last];
  }
}

/**
 * As casas da grade que a câmera pode ver, por faixa de tela. Dentro dela, das mais perto para as mais longe, para a da
 * frente tampar a de trás; no nível 0, que mistura, ao contrário.
 */
export function grid(tier: Tier): { cells: Int16Array; counts: number[] } {
  const all: number[][] = [];
  LAYERS[tier].forEach(([side, step, reach], layer) => {
    for (let row = -Math.ceil(BACK / step); row * step < reach; row++) {
      // Medido da câmera, que vai atrás da nave.
      const ahead = (row + 1) * step + 12;
      const half = Math.ceil((1 + VIEWS.at(-1)! * ahead) / side);
      for (let column = -half; column < half; column++) {
        const slope = Math.max(0, Math.min(Math.abs(column), Math.abs(column + 1)) * side - 1) / ahead;
        const strip = VIEWS.findIndex((v) => v >= slope);
        if (strip >= 0) all.push([column, row, layer, strip, row * step]);
      }
    }
  });
  all.sort((a, b) => a[3] - b[3] || (tier ? a[4] - b[4] : b[4] - a[4]));
  const counts = VIEWS.map((_, i) => all.filter((c) => c[3] <= i).length);
  return { cells: Int16Array.from(all.flatMap((c) => c.slice(0, 3))), counts };
}

/** Altura do chão e para onde ele se inclina, numa leitura só. */
function reliefTexture({ n, period, h }: Relief): DataTexture {
  const data = new Uint16Array(n * n * 4);
  const at = (i: number, j: number) => h[(j & (n - 1)) * n + (i & (n - 1))];
  const k = n / (2 * period);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      data.set([at(i, j), (at(i + 1, j) - at(i - 1, j)) * k, (at(i, j + 1) - at(i, j - 1)) * k, 0].map(DataUtils.toHalfFloat), (j * n + i) * 4);
  const t = new DataTexture(data, n, n, undefined, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

const vertex = (tier: Tier, { n, period }: Relief) => /* glsl */ `
#include <common>
#if NUM_DIR_LIGHT_SHADOWS > 0
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif
${FIELD_GLSL}
attribute vec3 cell;
uniform sampler2D uRelief;
varying vec2 vUv; varying vec3 vSky, vSun, vShadow;
/** O campo do jogo é mais alto que o do estúdio: a flor precisa ser vista de uma nave a 18 m/s. */
const float GROWN = 1.4;
const vec3 LAYER[${LAYERS[tier].length}] = vec3[](${LAYERS[tier].map((l) => `vec3(${l.map((v) => v.toFixed(3)).join(', ')})`).join(', ')});

uvec3 dice(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

void main() {
  vec3 layer = LAYER[int(cell.z)];
  float origin = modelMatrix[3].z;
  // A casa avança uma fileira a cada passo da nave; o sorteio depende só do lugar dela no mundo.
  float row = cell.y + floor((origin - uShip.z) / layer.y);
  uvec3 luck = dice(uvec3(uint(cell.x + 2048.0), uint(row - floor(origin / layer.y + 0.5) + 4096.0), uint(cell.z)));
  vec3 a = vec3(luck & 0xffffu) / 65535.0;
  vec3 b = vec3(luck >> 16u) / 65535.0;
  vec2 spot = vec2((cell.x + a.x) * layer.x, origin - (row + a.y) * layer.y);

  float clump = clumpAt(spot);
  vec2 patchy = patchAt(spot);
  vec3 ground = textureLod(uRelief, spot / ${period.toFixed(1)} + ${(0.5 + 0.5 / n).toFixed(7)}, 0.0).rgb;
  float ahead = uShip.z - spot.y;
  float grow = 1.0 - smoothstep(0.78, 1.0, ahead / (layer.z * (0.7 + 0.3 * a.z)));
  // Atrás da crista do morro só apareceria a ponta, solta contra o céu: ali nada nasce. Longe, a malha do chão é mais
  // grossa e passa por baixo da crista de verdade: o capim para um pouco antes dela.
  float crest = 0.03 * clamp(ground.x, 0.0, 3.0) * smoothstep(30.0, 80.0, ahead);
  grow *= smoothstep(crest, crest + 0.02, dot(normalize(cameraPosition - vec3(spot.x, ground.x, spot.y)), normalize(vec3(-ground.y, 1.0, -ground.z))));

  // Na terra batida da trilha quase nada vinga, e debaixo da muralha nada.
  float wall = wallAt(spot), lush = lushAt(spot), nook = nookAt(spot, wall);
  grow *= step(0.0, wall) * (1.0 - 0.85 * trailAt(spot));
  // Onde o gado não alcança, encostado na pedra, o capim é tão alto quanto nas manchas viçosas.
  lush = max(lush, nook);

  // Que planta nasce aqui. Nas linhas de cima da folha, capim baixo, arbustos e pedras; nas de baixo, moitas, hastes secas e flores.
  float pick = b.x;
  float red = 0.01 + max(0.0, 0.6 * patchy.y - 0.3), white = 0.025 + max(0.0, 0.3 - 0.6 * patchy.y);
  // O cartão na folha: qual deles, a faixa em que está (quartos da altura) e em quantas colunas e linhas ela se divide.
  // Estes números e os tamanhos, em metros, são os de scripts/terra-campo.py.
  vec4 card;
  vec2 size;
  if (pick < red) { card = vec4(8.0 + floor(b.y * 3.999), 2.0, 8.0, 4.0); size = vec2(0.72); }
  else if (pick < red + white) { card = vec4(12.0 + floor(b.y * 3.999), 2.0, 8.0, 4.0); size = vec2(0.62); }
  else if (clump > 0.86) { card = vec4(24.0 + floor(b.y * 5.999), 0.0, 8.0, 8.0); size = vec2(1.9, 0.95); }
  else if (pick > 0.9965 - 0.07 * nook) { card = vec4(30.0 + floor(b.y * 1.999), 0.0, 8.0, 8.0); size = vec2(1.1, 0.55) * (0.3 + 0.7 * a.y * smoothstep(6.0, 12.0, abs(spot.x))); }
  else if (clump > 0.34 - 0.2 * lush) { card = vec4(floor(b.y * 5.999), 2.0, 8.0, 4.0); size = vec2(0.95, 0.7) * (0.5 + 0.6 * clump + 0.4 * lush + 0.9 * nook * a.y); }
  else if (pick > 0.97) { card = vec4(6.0 + floor(b.y * 1.999), 2.0, 8.0, 4.0); size = vec2(0.7); }
  else { card = vec4(floor(b.y * 23.999), 0.0, 8.0, 8.0); size = vec2(0.95, 0.475) * (0.62 + 1.2 * clump + 0.4 * lush); }
  size *= GROWN * (0.85 + 0.35 * b.z);
  float column = mod(card.x, 8.0), line = floor(card.x / 8.0) + card.y * card.w * 0.25;
  vUv = vec2((column + 0.03 + 0.94 * (position.x + 0.5)) / 8.0, (line + 0.985 - 0.97 * position.y) / card.w);

  // De frente para quem passa pelo meio do campo, cada um com o seu desvio.
  float turn = clamp(spot.x * 0.022, -0.55, 0.55) + (a.z - 0.5) * 0.7;
  vec2 right = vec2(cos(turn), sin(turn));
  float high = position.y * size.y * grow;

  // Vento: uma onda larga que atravessa o campo.
  float gust = sin(dot(spot, vec2(0.11, 0.17)) - uTime * 1.5 + sin(spot.x * 0.05 + uTime * 0.3) * 1.5);
  vec2 bend = vec2(0.10, -0.05) * (0.55 + 0.45 * gust) * (0.7 + 0.6 * b.y) + vec2(0.0, -0.16 - 0.16 * b.z);
  // O jato: o capim foge da nave, se encolhe e deita.
  float wash = washAt(spot);
  float down = min(wash * 1.5, 1.0);
  bend = mix(bend, 1.2 * normalize(vec2(spot.x, 2.5 - ahead)), down);
  high *= 1.0 - 0.5 * down;
  right *= 1.0 - 0.4 * down;
  float foot = ground.x - 0.02 - 0.0018 * max(ahead, 0.0);
  vec3 p = vec3(spot.x + right.x * position.x * size.x + bend.x * high, foot + high * (1.0 - 0.45 * down), spot.y + right.y * position.x * size.x + bend.y * high);

  #if NUM_DIR_LIGHT_SHADOWS > 0
  vShadow = (directionalShadowMatrix[0] * vec4(p, 1.0)).xyz;
  #endif

  // Um pouco do tom vem da sorte: nem duas vizinhas são iguais. Flor não muda de cor com a mancha de capim.
  float tone = pick < red + white ? 0.5 : patchy.x + 0.15 - 0.3 * lush + (b.y - 0.5) * 0.35 - 0.2 * smoothstep(0.3, 0.8, clump);
  vec3 tint = meadowTint(clamp(tone, 0.0, 1.0)) * (0.85 + 0.3 * a.x);
  tint *= farTint(ahead);
  // Arbusto e pedra passam por cima do capim: o escuro que o mapa guarda no lugar deles é para o chão.
  float open = (card.x > 23.5 ? 1.0 : openAt(spot, wash)) * slopeLight(ground.yz) * (1.0 - 0.4 * nook);
  vSky = tint * skyPart(open);
  vSun = tint * sunPart(open, spot) * washTint(wash);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const fragment = (tier: Tier) => /* glsl */ `
#include <common>
#include <shadowmap_pars_fragment>
uniform sampler2D uAtlas;
varying vec2 vUv; varying vec3 vSky, vSun, vShadow;
void main() {
  vec4 c = texture2D(uAtlas, vUv);
  ${
    tier
      ? // A folha é mais fina que um ponto da tela: o recorte já diz quanto dele ela cobre, perto ou longe.
        'float cover = min(c.a * 1.2, 1.0);\n  if (cover < 0.06) discard;'
      : 'float cover = min(c.a * 1.2, 1.0);'
  }
  float sun = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  vec2 uv = bendShadow(vShadow.xy);
  if (min(uv.x, uv.y) > 0.0 && max(uv.x, uv.y) < 1.0) sun = lit(directionalShadowMap[0], uv, vShadow.z + directionalLightShadows[0].shadowBias * sqrt(1.0 + vShadow.x * vShadow.x));
  #endif
  // A folha guarda a cor já multiplicada pelo recorte: a média de longe sai certa e não há borda escura.
  gl_FragColor = vec4(c.rgb / max(c.a, 0.02) * (vSky + vSun * sun), cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
