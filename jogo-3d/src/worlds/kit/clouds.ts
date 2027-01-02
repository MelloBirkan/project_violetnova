import {
  BufferGeometry,
  DataTexture,
  DataUtils,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  HalfFloatType,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshLambertMaterial,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  type Texture,
} from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Gate } from '../../sim/gates';
import type { Frame, Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';
import { breath } from '../../pace';
import type { Assets } from './assets';
import { Land, type Relief } from './land';
import { AIR_GLSL, type Air } from './sky';

/** Cor em luz linear. */
export type RGB = readonly [number, number, number];
/** Um tom de nuvem: a cor dele da sombra funda à beirada acesa, em quantos passos for preciso. */
export interface Tone {
  /** Onde o tom fica no desenho, de 0 a 1. */
  readonly at: number;
  readonly light: readonly RGB[];
}

/**
 * Tabela de cores de um mundo: de través, o tom do desenho; de baixo para cima, a luz.
 * Dentro da nuvem a luz desvia muitas vezes e a cada desvio perde um pouco da cor: a sombra não é o tom escurecido,
 * é outra cor, mais funda. Por isso cada tom diz a sua, em vez de multiplicar luz por tinta.
 */
function palette(tones: readonly Tone[]): DataTexture {
  const [w, h] = [64, 32];
  const data = new Uint16Array(w * h * 4);
  const shade = ({ light }: Tone, l: number, c: number) => {
    const at = l * (light.length - 1);
    const i = Math.min(Math.floor(at), light.length - 2);
    return light[i][c] + (light[i + 1][c] - light[i][c]) * (at - i);
  };
  for (let x = 0; x < w; x++) {
    const t = x / (w - 1);
    const next = Math.max(1, tones.findIndex((s) => s.at >= t));
    const [a, b] = [tones[next - 1], tones[next]];
    const k = Math.min(1, Math.max(0, (t - a.at) / (b.at - a.at)));
    for (let y = 0; y < h; y++)
      for (let c = 0; c < 4; c++) {
        const l = y / (h - 1);
        data[(y * w + x) * 4 + c] = DataUtils.toHalfFloat(c === 3 ? 1 : shade(a, l, c) * (1 - k) + shade(b, l, c) * k);
      }
  }
  const map = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** O tempo que faz num mundo: as cores, o ar, onde está cada nuvem e a sombra que elas deixam. O mar e as nuvens dividem isto. */
export class Weather {
  readonly clouds: readonly Cloud[];
  readonly uniforms = {
    uTones: { value: null as Texture | null },
    uGloom: { value: null as Texture | null },
    uDetail: { value: null as Texture | null },
    uLit: { value: null as Texture | null },
    uCover: { value: null as Texture | null },
    uTime: { value: 0 },
  };
  private sheet?: Promise<Sheet>;

  constructor(readonly tier: Tier, readonly assets: Assets, readonly air: Air, tones: readonly Tone[], flocks: readonly Flock[], seed: number) {
    this.uniforms.uTones.value = assets.keep(palette(tones));
    this.clouds = scatter(flocks, seed, [1.7, 1.15, 1][tier]);
  }

  /** Baixa o que o mar, as nuvens e os jorros dividem e, com as proporções da folha, assa a sombra das nuvens no mar. */
  load(): Promise<Sheet> {
    return (this.sheet ??= this.open());
  }

  private async open(): Promise<Sheet> {
    const { tier, assets, uniforms } = this;
    const [lit, cover, detail, sheet] = await Promise.all([
      assets.texture(`nuvens-luz-${tier}.webp`, { gray: true }),
      assets.texture(`nuvens-forma-${tier}.webp`, { gray: true }),
      assets.texture(`mar-miudo-${Math.min(tier, 1)}.webp`, { gray: true, repeat: true, anisotropy: [2, 4, 8][tier] }),
      assets.json<Sheet>('nuvens.json'),
    ]);
    uniforms.uLit.value = lit;
    uniforms.uCover.value = cover;
    uniforms.uDetail.value = detail;
    uniforms.uGloom.value = assets.keep(gloomMap(this.clouds, sheet));
    return sheet;
  }

  update(f: Frame): void {
    this.uniforms.uTime.value = f.time;
  }
}

/** `vec3 cloud(float tone, float light)`: a cor da nuvem na tabela do mundo. Precisa dos uniformes de `Weather`. */
export const TONES_GLSL = /* glsl */ `
uniform sampler2D uTones; uniform float uTime;
vec3 cloud(float tone, float light) { return texture2D(uTones, vec2(tone, light) * ${vec([63 / 64, 31 / 32])} + ${vec([0.5 / 64, 0.5 / 32])}).rgb; }
`;

export interface SeaOptions {
  /** Metros que o desenho cobre antes de se repetir, de través e ao longo do voo. */
  size: readonly [number, number];
  /** Altura, em metros, do preto e do branco de `mar-relevo.webp`. */
  relief: readonly [number, number];
  /** Metros que `mar-miudo` cobre, e quanto o mar é encaroçado: pesa na luz e, rente à câmera, no relevo. Num mundo liso, pouco. */
  detail: readonly [number, number];
  /** Metros por segundo na beirada do redemoinho mais forte. */
  swirl: number;
  /** Quanto o vento alisa o mar no redemoinho, de 0 a 1. Se não disser, 0,6. */
  calm?: number;
  /** A camada rala que desliza por cima: altura e velocidade (x, z) em metros, tom, claridade, e quanto cobre à esquerda e à direita. */
  veil: { height: number; run: readonly [number, number]; tone: number; light?: number; cover: readonly [number, number] };
  /** Quanto o tom muda à esquerda e à direita do voo. */
  lean: readonly [number, number];
  /** Quanto escurece para quem olha de cima, de 0 a 1: através da névoa fina se vê o fundo; rente a ela, só o topo claro. */
  deep?: number;
  /** Ao longe o topo do mar clareia e o desenho se apaga: de quantos a quantos metros da câmera, e para que tom vai. */
  bleach?: readonly [number, number, number];
  /** GLSL de `float shade(vec2 p)`: quanto sol chega ao ponto (x, z) do mundo, se algo fora da cena faz sombra no mar. */
  shade?: string;
}

/** O topo de um mar de nuvens: relevo suave, desenho e luz prontos de casa, e uma camada rala por cima que anda noutro passo. */
export class CloudSea implements Part {
  readonly root = new Group();
  private land?: Land;
  /** Quem nasce do mar lê daqui o desenho e a luz dele, para sumir na mesma cor. */
  readonly uniforms = {
    uDrawing: { value: null as Texture | null },
    uBaked: { value: null as Texture | null },
    uSwirl: { value: null as Texture | null },
    uVeil: { value: new Vector4() },
    uWide: { value: new Vector4() },
    uRun: { value: new Vector2() },
    /** Onde cai a sombra da nave. */
    uShip: { value: new Vector2() },
  };

  constructor(private readonly weather: Weather, readonly options: SeaOptions) {
    const { veil, lean } = options;
    this.uniforms.uVeil.value.set(veil.height, veil.tone, options.detail[1], options.swirl);
    this.uniforms.uWide.value.set(...veil.cover, ...lean);
    this.uniforms.uRun.value.set(...veil.run);
  }

  async load(): Promise<void> {
    const { weather: { tier, assets, air }, options, uniforms } = this;
    const gray = { gray: true, repeat: true, anisotropy: [4, 8, 16][tier] };
    const [drawing, baked, swirl, relief] = await Promise.all([
      assets.texture(`mar-desenho-${tier}.webp`, gray),
      assets.texture(`mar-luz-${tier}.webp`, gray),
      assets.texture('mar-giro.webp', { repeat: true }),
      assets.texture('mar-relevo.webp', { gray: true }),
      this.weather.load(),
    ]);
    uniforms.uDrawing.value = drawing;
    uniforms.uBaked.value = baked;
    uniforms.uSwirl.value = swirl;

    await breath();
    const land = (this.land = new Land(tier, assets, reliefFrom(relief.image as CanvasImageSource & { width: number; height: number }, options)));
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      land.shape(shader);
      Object.assign(shader.uniforms, uniforms, this.weather.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${seaVertexPars(options)}`)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${seaVertex()}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${seaPars(tier, options)}`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = vec3(0.0, 1.0, 0.0); vec3 nonPerturbedNormal = normal;')
        // A luz já vem pronta nas imagens: do three.js só interessa o mapa de sombra.
        .replace('#include <lights_fragment_begin>', '')
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '')
        .replace(/vec3 outgoingLight = [^;]+;/, 'vec3 outgoingLight = sea(-vViewPosition * mat3(viewMatrix));');
      air.apply(shader, 0);
    };
    land.mesh.material = material;
    this.root.add(land.mesh);
  }

  update(f: Frame): void {
    this.weather.update(f);
    this.land!.update(f);
    this.uniforms.uShip.value.set(f.ship.y * CAST.side, f.ship.z - f.ship.y * CAST.ahead);
  }

  /** Altura do topo do mar: o que sai dele assenta aqui. Só depois de `load`. */
  height(x: number, z: number): number {
    return this.land!.height(x, z);
  }
}

/** A imagem do relevo, repetida de través até virar o quadrado que `Land` pede. */
function reliefFrom(image: CanvasImageSource & { width: number; height: number }, { size: [side, along], relief: [low, high] }: SeaOptions): Relief {
  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d', { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  const { data } = pen.getImageData(0, 0, width, height);
  const n = height;
  const h = new Float32Array(n * n);
  // A imagem tem o voo no meio; o relevo também, mas pode caber nele mais de uma vez.
  const shift = (((width - n) / 2) % width) + width;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = low + ((high - low) * data[(j * width + ((i + shift) % width)) * 4]) / 255;
  if (side * n !== along * width) throw new Error('relevo fora de proporção');
  return { n, period: along, h };
}

function vec(v: readonly number[]): string {
  return `vec${v.length}(${v.map((x) => x.toFixed(6)).join(', ')})`;
}

/** Segundos que um redemoinho gira antes de trocar de cópia: curto, para as duas cópias nunca se afastarem a ponto de borrar o desenho. */
const TURN = 6;
/** Metros em volta do centro da sombra da nave onde ela é lida com cuidado. */
const SHADY = 7;

/** Média de `n` leituras do mapa de sombra, espalhadas num disco. */
const disc = (n: number) =>
  `(${Array.from({ length: n }, (_, i) => {
    const [r, a] = [Math.sqrt((i + 0.5) / n), i * 2.39996];
    return `lit(map, clamp(mid + wide * ${vec([r * Math.cos(a), r * Math.sin(a)])}, 0.0, 1.0), z)`;
  }).join(' + ')}) * ${(1 / n).toFixed(5)}`;

/** Com o tom do mar em `tone`, leva-o ao de longe. `far`: metros até a câmera. */
export const bleachGlsl = ([from, to, tone]: readonly [number, number, number], far: string) =>
  `float pale = 0.9 * smoothstep(${from.toFixed(1)}, ${to.toFixed(1)}, ${far}); tone = mix(tone, ${tone.toFixed(3)}, pale);`;

/**
 * A camada rala por cima do mar: o ponto dela que está na frente de `at`, visto da câmera (`slant`: metros que a vista anda por metro
 * que desce). Os flocos são o ladrilho miúdo, visto grande. `more` põe ou tira véu, e `tone` é a cor dele. Serve também a quem afunda
 * no mar e precisa acabar na cor dele. Pede os uniformes de `CloudSea` e `cloud`.
 */
export const veiledGlsl = ({ detail, veil }: Pick<SeaOptions, 'detail'> & Partial<Pick<SeaOptions, 'veil'>>) => /* glsl */ `
vec3 veiled(vec3 color, vec2 at, vec2 slant, float fine, float more, float tone, float dark, float thin) {
  float puff = texture2D(uDetail, (at - slant * uVeil.x - uRun * uTime) * ${(0.27 / detail[0]).toFixed(6)}).r - 0.5;
  float veil = smoothstep(0.0, 0.5, mix(uWide.x, uWide.y, smoothstep(-45.0, 45.0, at.x)) + puff + 0.25 * fine + more);
  return mix(color, cloud(tone, (${(veil?.light ?? 0.5).toFixed(2)} + 0.8 * puff + 0.45 * fine) * (0.4 + 0.6 * dark) * thin), veil * 0.85 * thin);
}
`;

/** O que muda devagar no mar é lido nos pontos da malha: o redemoinho e a calmaria dele; a sombra das nuvens e a cor da região. */
const SEA_MAP = ({ size }: SeaOptions) => /* glsl */ `
varying vec3 vSwirl; varying vec2 vPlace;
vec2 onMap(vec2 p) { return p * ${vec(size.map((s) => 1 / s))} + 0.5; }
`;
const seaVertexPars = (options: SeaOptions) => `uniform sampler2D uDrawing, uSwirl, uGloom;\n${SEA_MAP(options)}`;
const seaVertex = () => /* glsl */ `
vSwirl = textureLod(uSwirl, onMap(vGround), 0.0).rgb;
vPlace.x = textureLod(uGloom, vec2(vGround.x * ${(1 / (2 * GLOOM.half)).toFixed(6)} + 0.5, -vGround.y * ${(1 / ROUND).toFixed(7)}), 0.0).r;
// O mesmo desenho, enorme e borrado, muda a cor de região em região: a repetição não aparece.
vPlace.y = (textureLod(uDrawing, onMap(vGround.yx * vec2(0.23, 0.41) + 90.0), 5.0).r - 0.42) * 5.0;
`;

const seaPars = (tier: Tier, options: SeaOptions) => /* glsl */ `
uniform sampler2D uDrawing, uBaked, uDetail;
uniform vec4 uVeil, uWide; uniform vec2 uRun, uShip;
${TONES_GLSL}
${SEA_MAP(options)}
${options.shade ?? ''}
${veiledGlsl(options)}

/**
 * Sombra de portal e de nave. Na nuvem a luz vaza para dentro da sombra: a beirada tem metros, e o desenho miúdo a esgarça.
 * A da nave diz a altura do voo: é menos borrada, para se ver, e leva mais leituras, para sair macia. Para a dos portais, poucas bastam.
 */
#ifdef USE_SHADOWMAP
float hidden(highp sampler2DShadow map, vec2 p, float rough) {
  vec4 at = vDirectionalShadowCoord[0];
  vec2 mid = bendShadow(at.xy);
  // O mapa é torto (render/stage.ts), mas em poucos metros a curva dele é quase reta: isto é um metro nele.
  float away = distance(p, uShip);
  vec2 wide = (bendShadow(at.xy + ${vec([1 / 14, 1 / 7])}) - mid) * (0.25 + 0.12 * min(away, ${SHADY.toFixed(1)})) * (0.9 + 1.4 * rough);
  float z = at.z - 0.004;
  if (away < ${SHADY.toFixed(1)}) return ${disc([8, 16, 28][tier])};
  return ${disc([3, 5, 9][tier])};
}
#endif

vec3 sea(vec3 ray) {
  vec2 p = vGround;
  float lie = smoothstep(-45.0, 45.0, p.x);
  float fine = texture2D(uDetail, p * ${(1 / options.detail[0]).toFixed(6)}).r - 0.5;
  // Quanto a vista anda no mar a cada metro que desce.
  vec2 slant = ray.xz / max(-ray.y, 0.05);
  ${
    tier > 0
      ? /* glsl */ `
  // Rente à câmera o mesmo ladrilho entra outra vez, miúdo, e os gomos saltam do desenho: o que é alto tapa o que está atrás.
  float close = smoothstep(40.0, 10.0, length(ray)) * uVeil.z;
  fine = (fine + (texture2D(uDetail, p * ${(3.7 / options.detail[0]).toFixed(6)}).r - 0.5) * 1.15 * close) * (1.0 + 0.7 * close);
  // No redemoinho o vento alisa tudo, e a névoa se abre em volta dele.
  fine *= 1.0 - ${(options.calm ?? 0.6).toFixed(2)} * vSwirl.b;
  // Duas aproximações de onde o olhar encontra o relevo: com uma só, o mar fica riscado na direção do olhar.
  vec2 reach = slant * min(1.0, 2.0 / length(slant)) * 0.45;
  vec2 met = p - reach * fine;
  fine = mix(fine, (texture2D(uDetail, met * ${(1 / options.detail[0]).toFixed(6)}).r - 0.5) * (1.0 + 0.7 * close) * (1.0 - ${(options.calm ?? 0.6).toFixed(2)} * vSwirl.b), 0.6);
  p -= reach * fine;
  // O redemoinho gira em duas cópias defasadas que se revezam: não para nunca e nunca estica demais.
  vec2 run = (vSwirl.rg - 0.5) * uVeil.w * ${(2 * TURN).toFixed(1)};
  float a = fract(uTime * ${(1 / TURN).toFixed(6)}), b = fract(a + 0.5);
  float tone = mix(texture2D(uDrawing, onMap(p - run * (a - 0.5))).r, texture2D(uDrawing, onMap(p - run * (b - 0.5))).r, abs(a * 2.0 - 1.0));`
      : 'float tone = texture2D(uDrawing, onMap(p)).r;'
  }
  // A sombra das nuvens já vem assada; a dos portais e a da nave saem do mapa de sombra.
  float dark = vPlace.x${options.shade ? ' * shade(vGround)' : ''};
#ifdef USE_SHADOWMAP
  dark *= 0.3 + 0.7 * hidden(directionalShadowMap[0], p, 0.5 + fine);
#endif
  float light = texture2D(uBaked, onMap(p)).r * (1.0 + fine * uVeil.z) * (0.22 + 0.78 * dark);
  ${options.deep ? `float thin = 1.0 - ${options.deep.toFixed(3)} * smoothstep(0.02, 0.5, -ray.y / length(ray));
  light *= thin;` : 'const float thin = 1.0;'}
  ${options.bleach ? bleachGlsl(options.bleach, 'length(ray)') : ''}
  vec3 c = cloud(clamp(tone + mix(uWide.z, uWide.w, lie) + 0.1 * vPlace.y + 0.1 * fine, 0.0, 1.0), light);
  return veiled(c, vGround, slant, fine, 0.55 * vPlace.y + 0.3 * (tone - 0.45) - 0.6 * vSwirl.b, ${options.bleach ? 'mix(uVeil.y, tone, pale)' : 'uVeil.y'}, dark, thin);
}
`;

/** Uma nuvem da folha: onde está (esquerda, topo, direita, base, de 0 a 1), proporções e que pedaços dela não são vazios. */
interface Sprite {
  readonly at: readonly [number, number, number, number];
  /** Altura e fundo, em fração da largura. */
  readonly shape: readonly [number, number];
  /** Graus que o olhar girou em volta da nuvem na hora da foto: o cartão gira o mesmo tanto e fica de frente para o voo. */
  readonly turn: number;
  readonly grid: readonly [number, number];
  /** Um caractere por pedaço, linha a linha, de cima para baixo: `1` onde há nuvem. */
  readonly cells: string;
}

type Sheet = Readonly<Record<string, Sprite>>;

/** Um bando de nuvens parecidas dos dois lados do voo. */
export interface Flock {
  /** Nomes na folha. A luz vem da esquerda: cada lado do voo mostra outra face da nuvem. */
  readonly left: readonly string[];
  readonly right: readonly string[];
  /** Metros entre uma e outra, em cada lado. */
  readonly every: number;
  /** Distância do voo até a beirada de dentro da nuvem. */
  readonly away: readonly [number, number];
  readonly width: readonly [number, number];
  /** Altura da base: negativa, ela fica enterrada no mar. */
  readonly base: readonly [number, number];
  /** Tom da nuvem embaixo e em cima. */
  readonly tone: readonly [number, number];
  /** Ganho de luz e quanto cobre. */
  readonly light: number;
  readonly cover: number;
  /** Metros da câmera em que já se desfez e em que ainda está inteira. */
  readonly near: readonly [number, number];
  /** Cor do relâmpago que de vez em quando acende uma delas por dentro, ao longe. */
  readonly storm?: RGB;
}

/** Desenhos de nuvem para cada lado do voo: o esquerdo mostra a face em sombra (`-e`), o direito a face ao sol (`-d`). */
export const left = (...names: string[]) => ({ left: names.map((n) => `${n}-e`), right: [] });
export const right = (...names: string[]) => ({ left: [], right: names.map((n) => `${n}-d`) });
export const both = (...names: string[]) => ({ ...left(...names), right: right(...names).right });

/** Metros até a fila de nuvens se repetir: mais que um voo inteiro. */
export const ROUND = 2048;
/** O que se vê à frente da câmera e o que ainda aparece ao lado dela. */
const SIGHT = { ahead: 420, back: 14 };

/** Uma nuvem no mundo: só números, para poder ser conferida sem tela. `far` é a distância desde a largada. */
export interface Cloud {
  readonly sprite: string;
  readonly flock: Flock;
  readonly far: number;
  readonly left: number;
  readonly width: number;
  readonly base: number;
  readonly luck: number;
}

/** Espalha os bandos por uma volta inteira, da nuvem mais próxima à mais distante. */
export function scatter(flocks: readonly Flock[], seed: number, thin = 1): Cloud[] {
  const rand = rng(seed);
  const between = ([a, b]: readonly [number, number]) => a + (b - a) * rand();
  const clouds: Cloud[] = [];
  for (const flock of flocks)
    for (const side of [-1, 1]) {
      const names = side < 0 ? flock.left : flock.right;
      const n = Math.round(ROUND / (flock.every * thin));
      for (let i = 0; i < n && names.length; i++) {
        const width = between(flock.width);
        const inner = between(flock.away);
        clouds.push({
          sprite: names[Math.floor(rand() * names.length)],
          flock,
          far: ((i + 0.15 + 0.7 * rand()) * ROUND) / n,
          left: side < 0 ? -inner - width : inner,
          width,
          base: between(flock.base),
          luck: rand(),
        });
      }
    }
  return clouds.sort((a, b) => a.far - b.far);
}

/** Por metro de altura, quanto a sombra anda para a direita e para a frente: o sol de src/config.ts visto do chão. */
const CAST = { side: -SUN_DIR.x / SUN_DIR.y, ahead: SUN_DIR.z / SUN_DIR.y };
/** O mapa de sombra das nuvens: metros por ponto e meia largura. */
const GLOOM = { cell: 2, half: 128 };
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Sombra macia das nuvens no mar, numa imagem pequena que dá a volta inteira: 1 é sol cheio. */
function gloomMap(clouds: readonly Cloud[], sheet: Sheet): DataTexture {
  const { cell, half } = GLOOM;
  const [w, h] = [(2 * half) / cell, ROUND / cell];
  const light = new Float32Array(w * h).fill(1);
  for (const { sprite, flock, far, left, width, base } of clouds) {
    const [tall, deep] = sheet[sprite].shape;
    const top = Math.max(0, base + width * tall * 0.8);
    if (flock.cover < 0.7 || top < 1) continue;
    const [rx, rz] = [width * 0.46, width * Math.max(deep, 0.4) * 0.5];
    const mid = left + width / 2;
    const [dx, dz] = [top * CAST.side, top * CAST.ahead];
    for (let j = Math.floor((far - rz * 1.3) / cell); j <= (far + dz + rz * 1.3) / cell; j++)
      for (let i = Math.max(1, Math.floor((mid - rx * 1.3 + half) / cell)); i <= Math.min(w - 2, (mid + dx + rx * 1.3 + half) / cell); i++) {
        const [x, z] = [(i + 0.5) * cell - half - mid, (j + 0.5) * cell - far];
        // O ponto mais próximo do eixo da sombra, do pé da nuvem até a ponta.
        const s = Math.min(1, Math.max(0, (x * dx + z * dz) / (dx * dx + dz * dz)));
        const d = Math.hypot((x - s * dx) / rx, (z - s * dz) / rz);
        light[(((j % h) + h) % h) * w + i] *= 1 - 0.62 * ease(1.3, 0.35, d) * (1 - 0.55 * s);
      }
  }
  const map = new DataTexture(Uint8Array.from(light, (v) => 255 * Math.max(0.22, v)), w, h, RedFormat);
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapT = RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

/** Quanto do sol chega a um ponto de uma nuvem, com as outras na frente dele. */
function sunAt(x: number, y: number, far: number, me: Cloud, near: readonly Cloud[], sheet: Sheet): number {
  let light = 1;
  for (const c of near) {
    const up = (far - c.far) / CAST.ahead;
    if (c === me || up <= 0.5 || up > 45) continue;
    const off = (x - up * CAST.side - c.left - c.width / 2) / (c.width * 0.46);
    if (Math.abs(off) >= 1) continue;
    const tall = c.width * sheet[c.sprite].shape[0];
    const over = c.base + tall * 0.88 * Math.sqrt(1 - off * off) - (y + up);
    light *= 1 - 0.5 * c.flock.cover * ease(-0.25, 0.3, over / tall);
  }
  return Math.max(0.42, light);
}

/** Segundos entre um relâmpago e outro, em média. */
const STORM = 11;

/** O relâmpago desta hora: qual é e quanto brilha. Entre dois passam mais de 4 s, e cada um apaga devagar: nunca pisca. */
export function bolt(time: number): { id: number; glow: number } {
  const id = Math.floor(time / STORM);
  const age = time - (id + 0.6 * rng(id + 1)()) * STORM;
  return { id, glow: age < 0 ? 0 : Math.min(1, age / 0.08) * Math.exp(-3.5 * age) };
}

/** Os portais que a câmera ainda não atravessou de todo, do mais perto ao mais longe. */
export const facing = (f: Frame): Gate[] => f.gates.filter((g) => f.camera.position.z + g.z > -BEHIND);
const BEHIND = 7;
/** Ordem de desenho do trecho `i` da fila de nuvens, contado do mais longe. Tudo antes dos jatos da nave, que somam luz por cima. */
export const turnOf = (i: number, among: number) => -1 + (i - among) * 0.01;

/**
 * Nuvens de pé: cartões com a luz já pronta, que não giram porque a câmera também não gira. Cada um é uma malha só onde
 * há nuvem, e a profundidade da folha empurra os pontos dela: de perto, o que está na frente passa mais depressa.
 * Ficam guardados do mais longe para o mais perto; a cada quadro só muda que pedaço da fila é desenhado.
 * Onde os portais também são transparentes, a fila para em cada um dos `among` mais próximos, para ele ser pintado entre as
 * nuvens de trás e as da frente (`turnOf`).
 */
export class CloudBanks implements Part {
  readonly root = new Group();
  /** Os trechos da fila, do mais longe ao mais perto: a mesma malha, cada um com o seu pedaço. */
  private readonly stretches: Mesh<BufferGeometry, ShaderMaterial>[] = [];
  /** Distância de cada nuvem na fila e onde ela começa no índice. */
  private far: number[] = [];
  private first: number[] = [];
  /** As que podem acender por dentro. */
  private storms: Cloud[] = [];
  private struck = -1;
  private readonly uniforms = {
    uDeep: { value: null as Texture | null },
    uShift: { value: 0 },
    /** Sorte da nuvem acesa, centro do clarão (x, y) e o quanto ele se espalha. */
    uBolt: { value: new Vector4() },
    uGlow: { value: new Vector3() },
  };

  /** `front`: metros que um desses portais avança do meio para a câmera. As nuvens que ele atravessa são pintadas antes dele. */
  constructor(private readonly weather: Weather, private readonly among = 0, private readonly front = 0) {
    const { tier, air } = weather;
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...this.uniforms, ...air.uniforms, ...weather.uniforms },
      vertexShader: BANK_VERTEX,
      fragmentShader: bankFragment(tier),
    });
    for (let i = 0; i <= among; i++) {
      const mesh = new Mesh(new BufferGeometry(), material);
      mesh.frustumCulled = false;
      mesh.renderOrder = turnOf(i, among);
      this.stretches.push(mesh);
    }
    this.root.add(...this.stretches);
  }

  async load(): Promise<void> {
    const [sheet, deep] = await Promise.all([this.weather.load(), this.weather.assets.texture('nuvens-fundo.webp', { gray: true })]);
    this.uniforms.uDeep.value = deep;
    await breath();
    this.fill(this.weather.clouds, sheet);
  }

  private fill(round: readonly Cloud[], sheet: Sheet): void {
    // O começo da volta aparece outra vez no fim: a fila nunca precisa emendar duas pontas.
    const again = round.filter((c) => c.far < SIGHT.ahead + SIGHT.back).map((c) => ({ ...c, far: c.far + ROUND }));
    const line = [...round, ...again].reverse();
    this.storms = line.filter((c) => c.flock.storm);
    const position: number[] = [];
    const at: number[] = [];
    const look: number[] = [];
    const near: number[] = [];
    const index: number[] = [];
    for (const cloud of line) {
      const { sprite, flock, far, left, width, base, luck } = cloud;
      const s = sheet[sprite];
      const before = line.filter((c) => c.far < far && c.far > far - 65 && c.flock.cover > 0.7);
      const [u0, v0, u1, v1] = s.at;
      const [nx, ny] = s.grid;
      const turn = MathUtils.degToRad(s.turn);
      // Até que altura a base se desfaz em névoa: mais nas nuvens grandes, mas nunca além da metade do que está à mostra.
      const foot = Math.min(0.6 + 0.1 * width * s.shape[1], 0.5 * (base + width * s.shape[0]));
      const ids = new Map<number, number>();
      const vertex = (i: number, j: number) => {
        let id = ids.get(j * 99 + i);
        if (id === undefined) {
          ids.set(j * 99 + i, (id = position.length / 3));
          const [x, y] = [i / nx, 1 - j / ny];
          const aside = (x - 0.5) * width;
          const [px, py, pz] = [left + width / 2 + aside * Math.cos(turn), base + y * width * s.shape[0], far + aside * Math.sin(turn)];
          position.push(px, py, -pz);
          at.push(u0 + (u1 - u0) * x, v0 + (v1 - v0) * (1 - y), width * s.shape[1], luck);
          look.push(flock.tone[0] + (flock.tone[1] - flock.tone[0]) * y, flock.light * sunAt(px, py, pz, cloud, before, sheet), flock.cover, Math.sin(turn));
          near.push(...flock.near, foot);
        }
        return id;
      };
      this.far.push(far);
      this.first.push(index.length);
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (s.cells[j * nx + i] !== '1') continue;
          const [a, b, c, d] = [vertex(i, j), vertex(i + 1, j), vertex(i, j + 1), vertex(i + 1, j + 1)];
          index.push(a, c, b, b, c, d);
        }
    }
    this.first.push(index.length);
    const [first, ...rest] = this.stretches.map((s) => s.geometry);
    first.setAttribute('position', new Float32BufferAttribute(position, 3));
    first.setAttribute('aAt', new Float32BufferAttribute(at, 4));
    first.setAttribute('aLook', new Float32BufferAttribute(look, 4));
    first.setAttribute('aNear', new Float32BufferAttribute(near, 3));
    first.setIndex(index);
    for (const g of rest) Object.assign(g, { attributes: first.attributes, index: first.index });
  }

  update(f: Frame): void {
    const run = -f.ship.z - SIGHT.back;
    const turn = Math.floor(run / ROUND);
    this.uniforms.uShift.value = -turn * ROUND;
    const stops = facing(f).slice(0, this.among).map((g) => g.z - this.front - turn * ROUND);
    // A fila vai do mais longe ao mais perto.
    let from = this.find(run - turn * ROUND + SIGHT.ahead + SIGHT.back);
    this.stretches.forEach(({ geometry }, i) => {
      const to = this.find(stops[this.among - 1 - i] ?? (i < this.among ? Infinity : run - turn * ROUND));
      geometry.setDrawRange(this.first[from], Math.max(0, this.first[to] - this.first[from]));
      from = Math.max(from, to);
    });
    this.strike(f.time, run - turn * ROUND);
  }

  private strike(time: number, run: number): void {
    const { uBolt, uGlow } = this.uniforms;
    const { id, glow } = bolt(time);
    if (glow > 0 && id !== this.struck) {
      this.struck = id;
      // Sempre longe: perto, o clarão encheria a tela.
      const c = this.storms.find((s, i) => s.far < run + 330 && s.far > run + 130 && (i + id) % 2 === 0);
      uBolt.value.w = 0;
      if (c) uBolt.value.set(c.luck, c.left + c.width * (0.35 + 0.3 * c.luck), c.base + c.width * 0.4, 30 / c.width ** 2);
    }
    const color = this.storms[0]?.flock.storm;
    if (color) uGlow.value.set(...color).multiplyScalar(uBolt.value.w ? glow : 0);
  }

  /** Quantas nuvens da fila estão além de `far`. */
  private find(far: number): number {
    let [a, b] = [0, this.far.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (this.far[m] > far) a = m + 1;
      else b = m;
    }
    return a;
  }
}

const BANK_VERTEX = /* glsl */ `
attribute vec4 aAt, aLook; attribute vec3 aNear;
uniform sampler2D uDeep, uDetail; uniform float uShift;
varying vec3 vAt; varying vec4 vLook; varying vec4 vAir; varying vec4 vSpot;
${AIR_GLSL}
void main() {
  vec3 p = position;
  p.z += uShift;
  // Cada ponto sai do cartão para o lado de onde a nuvem foi fotografada.
  p.xz += (textureLod(uDeep, aAt.xy, 0.0).r - 0.5) * aAt.z * vec2(aLook.w, sqrt(1.0 - aLook.w * aLook.w));
  vec3 ray = p - cameraPosition;
  // O ar é calculado nos pontos da malha: uma nuvem não muda de distância de um pixel para o outro.
  vec3 sky = throughAir(vec3(0.0), ray, 6.0);
  float clear = throughAir(vec3(1.0), ray, 6.0).r - sky.r;
  vAir = vec4(sky, clear);
  // O ladrilho miúdo só entra onde a folha já não tem ponto que chegue: longe, ele apareceria repetido.
  vAt = vec3(aAt.xy, smoothstep(60.0, 18.0, -ray.z));
  vLook = vec4(aLook.xyz, smoothstep(aNear.x, aNear.y, -ray.z));
  // A névoa da base é desigual ao longo de cada nuvem.
  vSpot = vec4(p.xy, aAt.w, aNear.z * max(0.1, 2.8 * textureLod(uDetail, vec2(p.x * 0.013, aAt.w), 3.0).r - 0.4));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const bankFragment = (tier: Tier) => /* glsl */ `
uniform sampler2D uLit, uCover, uDetail; uniform vec4 uBolt; uniform vec3 uGlow;
varying vec3 vAt; varying vec4 vLook; varying vec4 vAir; varying vec4 vSpot;
${TONES_GLSL}
void main() {
  float cover = texture2D(uCover, vAt.xy).r;
  float light = texture2D(uLit, vAt.xy).r;
  ${
    tier > 0
      ? /* glsl */ `
  float rough = texture2D(uDetail, vSpot.xy * 0.11 + vSpot.z).r - 0.5;`
      : 'float rough = 0.0;'
  }
  float fine = rough * vAt.z;
  // Perto da câmera a nuvem se rasga pelo lado mais fino, como ao entrar nela de verdade.
  float torn = 1.0 - vLook.w;
  cover = smoothstep(torn * 0.9, 0.35 + torn * 0.9, cover * (1.0 + fine) + 0.1 * fine * torn) * cover * vLook.w;
  // A base se desmancha no mar.
  cover *= vLook.z * smoothstep(-0.3, vSpot.w, vSpot.y + 0.3 * rough) * smoothstep(0.0, 0.12, vAir.w);
  if (cover < 0.004) discard;
  light = clamp(light * vLook.y * (1.0 + 0.5 * fine), 0.0, 1.0);
  vec3 c = cloud(vLook.x, light);
  vec2 off = vSpot.xy - uBolt.yz;
  if (abs(vSpot.z - uBolt.x) < 1e-5) c += uGlow * (0.3 + light) * exp(-dot(off, off) * uBolt.w);
  gl_FragColor = vec4(c * vAir.w + vAir.rgb, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Números por novelo: posição e nascimento; velocidade e duração; tamanho, cobertura, sorte e tom. */
const PUFF = 12;
/** Nascimento de um novelo que ainda não existe. */
const NEVER = 1e9;
/** Quanto o ar freia um jorro, por segundo. */
const DRAG = 2.4;
/** Altura em que a nave começa a levantar nuvem do mar. */
const SKIM = 3.6;

export interface SprayOptions {
  /** As nuvenzinhas da folha de que o jorro é feito. */
  puffs: readonly [string, string];
  /** Tom do que sai do mar e do que sai das nuvens de pé. */
  tone: readonly [number, number];
}

/** Jorros de nuvem: na batida, no raspão e no rastro de quem voa rente ao mar. A placa de vídeo calcula o voo de cada novelo; aqui ele só nasce. */
export class Spray implements Part {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly uPuffs = { value: [new Vector4(), new Vector4()] };
  /** Parte dos novelos de cada efeito que este aparelho desenha. */
  private readonly amount: number;
  private head = 0;
  /** Quando o último novelo some: depois disso não há o que desenhar. */
  private last = 0;
  /** Novelos do rastro que ainda faltam soltar: a conta por quadro não é inteira. */
  private owed = 0;
  private now = 0;
  private speed = 0;

  constructor(private readonly weather: Weather, private readonly options: SprayOptions) {
    const { tier } = weather;
    this.amount = [0.4, 0.7, 1][tier];
    const count = Math.round(190 * this.amount);
    this.buffer = new InstancedInterleavedBuffer(new Float32Array(count * PUFF), PUFF).setUsage(DynamicDrawUsage) as InstancedInterleavedBuffer;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-1, 1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0], 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    ['aBorn', 'aFly', 'aLook'].forEach((name, i) => g.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = count;
    this.root = new Mesh(
      g,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...weather.uniforms, uPuffs: this.uPuffs },
        vertexShader: SPRAY_VERTEX,
        fragmentShader: sprayFragment(tier),
      }),
    );
    this.root.frustumCulled = false;
    this.root.renderOrder = -0.5;
    this.reset();
  }

  async load(): Promise<void> {
    const sheet = await this.weather.load();
    this.options.puffs.forEach((name, i) => this.uPuffs.value[i].set(...(sheet[name].at as [number, number, number, number])));
  }

  /** Raspão: a beirada da nuvem se desfia ao longo da nave. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    const s = side === 'up' ? 1 : -1;
    for (let i = 0; i < 44 * this.amount; i++) {
      const x = (Math.random() - 0.5) * 3.4;
      const late = Math.random() * 0.16;
      // Ralos e de tamanhos bem diferentes, como no rastro: cheios, eles seriam bolas de algodão em volta da nave.
      const size = 0.3 + 0.6 * Math.random();
      this.put(
        x, ship.y + s * 1.1, ship.z + 1 - 3.5 * Math.random() - this.speed * late, late,
        x * 1.6, -s * 2.2 * Math.random(), -this.speed * (0.5 + 0.8 * Math.random()),
        0.6 + 0.7 * Math.random(), size, 0.5 - 0.3 * size, this.options.tone[Math.random() < 0.5 ? 0 : 1],
      );
    }
  }

  /** Batida: a nuvem engole a nave e se abre em volta dela. No mar, sobe uma coluna. */
  burst(at: Vector3): void {
    const low = at.y < 1.6;
    const [deep, pale] = this.options.tone;
    // No mar, uma coroa de novelos grandes já nasce aberta em volta da barriga e segue com a nave: o toque levanta a nuvem no mesmo
    // quadro. A coluna que sobe depois é a resposta dela.
    for (let i = 0; low && i < 8 + 10 * this.amount; i++) {
      const a = ((i + Math.random()) / (8 + 10 * this.amount)) * Math.PI * 2;
      const power = 3 + 5 * Math.random();
      this.put(
        at.x + Math.cos(a) * 2, 0.3 + 0.5 * Math.random(), at.z + 1 + Math.sin(a) * 1.6, -0.26,
        Math.cos(a) * power, 2.4 + 3.6 * Math.random(), Math.sin(a) * power - this.speed * 0.3,
        1.5 + 0.9 * Math.random(), 0.9 + 0.8 * Math.random(), 1, pale + (deep - pale) * 0.5 * Math.random(),
      );
    }
    for (let i = 0; i < (low ? 42 : 64) * this.amount; i++) {
      const a = Math.random() * Math.PI * 2;
      const power = 3 + 15 * Math.random() ** 1.6;
      const up = low ? 0.35 + 0.9 * Math.random() : Math.sin(a) * 0.8;
      this.put(
        at.x + Math.cos(a) * 1.2, Math.max(0.3, at.y + Math.sin(a) * 0.9), at.z - 2 + 2 * Math.random(), 0.05 * Math.random(),
        Math.cos(a) * power, power * up, (Math.random() - 0.35) * power * 0.8,
        1.3 + 1.7 * Math.random(), 0.9 + 1.7 * Math.random(), 0.95, low && i % 2 ? deep : pale,
      );
    }
  }

  /** Voando rente ao mar, a nave abre um sulco: dois véus baixos que ficam para trás, mais cheios quanto mais perto ela passa. */
  private skim(ship: Vector3, dt: number): void {
    const near = Math.min(1, (SKIM - ship.y) / (SKIM - 1.2));
    this.owed += 105 * near * this.amount * dt;
    for (; this.owed >= 1; this.owed--) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const late = Math.random() * dt;
      // Poucos novelos bem visíveis seriam bolas de algodão ao lado da nave. Muitos, ralos e sobrepostos, são um véu.
      const size = 0.3 + 0.55 * Math.random();
      this.put(
        side * (0.2 + 1.1 * Math.random()), 0.05, ship.z - 1 + 3 * Math.random() - this.speed * late, late,
        side * (1.5 + 4 * Math.random()), (0.8 + 3.4 * Math.random() ** 2) * near, -this.speed * (0.75 + 0.3 * Math.random()),
        0.6 + 0.6 * Math.random(), size, near * (0.5 - 0.3 * size), this.options.tone[Math.random() < 0.7 ? 0 : 1],
      );
    }
  }

  private put(x: number, y: number, z: number, late: number, vx: number, vy: number, vz: number, life: number, size: number, cover: number, tone: number): void {
    const born = this.now + late;
    const to = this.buffer.array;
    let i = this.head * PUFF;
    to[i++] = x; to[i++] = y; to[i++] = z; to[i++] = born;
    to[i++] = vx; to[i++] = vy; to[i++] = vz; to[i++] = life;
    to[i++] = size; to[i++] = cover; to[i++] = Math.random(); to[i++] = tone;
    this.head = (this.head + 1) % this.root.geometry.instanceCount;
    this.last = Math.max(this.last, born + life);
    this.buffer.needsUpdate = true;
  }

  update(f: Frame): void {
    this.now = f.time;
    this.speed = f.phase === 'dead' ? 0 : f.speed;
    if (f.phase !== 'dead' && f.ship.y < SKIM) this.skim(f.ship, f.dt);
    this.root.visible = f.time < this.last;
  }

  reset(): void {
    this.last = 0;
    for (let i = 3; i < this.buffer.array.length; i += PUFF) this.buffer.array[i] = NEVER;
    this.buffer.needsUpdate = true;
  }
}

const SPRAY_VERTEX = /* glsl */ `
attribute vec4 aBorn, aFly, aLook;
uniform vec4 uPuffs[2]; uniform sampler2D uGloom; uniform float uTime;
varying vec2 vAt; varying vec4 vLook; varying vec3 vSpot;
void main() {
  float age = uTime - aBorn.w, k = age / aFly.w;
  // O ar freia o jorro depressa; depois disso o novelo só se abre, sobe um pouco e some.
  vec3 p = aBorn.xyz + aFly.xyz * (1.0 - exp(-${DRAG.toFixed(1)} * age)) * ${(1 / DRAG).toFixed(4)} + vec3(0.0, 0.25 * age, 0.0);
  float a = (aLook.z - 0.5) * (1.2 + age);
  p.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * (position.xy * mix(vec2(1.7, 0.75), vec2(1.0), smoothstep(0.4, 1.1, aLook.x))) * aLook.x * (0.7 + 1.5 * sqrt(max(k, 0.0)));
  vec4 at = uPuffs[int(aLook.z * 1.999)];
  vAt = mix(at.xy, at.zw, position.xy * vec2(0.5, -0.5) + 0.5);
  float near = cameraPosition.z - p.z;
  vLook = vec4(aLook.w, aLook.y * smoothstep(0.0, 0.12, k) * smoothstep(4.0, 9.0, near), k, p.y);
  // Na sombra das nuvens de pé ele escurece junto com o mar de onde saiu.
  float gloom = textureLod(uGloom, vec2(p.x * ${(1 / (2 * GLOOM.half)).toFixed(6)} + 0.5, -p.z * ${(1 / ROUND).toFixed(7)}), 0.0).r;
  vSpot = vec3(position.xy * 0.12 + aLook.z * 7.0, 0.85 + 0.15 * gloom);
  // Colado na câmera, ou já quase todo desfeito, um novelo encheria a tela para não mostrar nada: é o que mais pesa no mergulho.
  gl_Position = k < 0.0 || k > 0.9 || near < 4.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const sprayFragment = (tier: Tier) => /* glsl */ `
uniform sampler2D uLit, uCover, uDetail;
varying vec2 vAt; varying vec4 vLook; varying vec3 vSpot;
${TONES_GLSL}
void main() {
  float cover = texture2D(uCover, vAt).r;
  ${tier > 0 ? 'float fine = texture2D(uDetail, vSpot.xy).r - 0.5;' : 'float fine = 0.0;'}
  // Some como fumaça: o mais fino primeiro.
  cover *= smoothstep(vLook.z * 0.8, vLook.z * 0.8 + 0.4, cover + fine * 0.5) * vLook.y * smoothstep(-0.2, 0.9, vLook.w);
  if (cover < 0.004) discard;
  gl_FragColor = vec4(cloud(vLook.x + 0.15 * fine, clamp(texture2D(uLit, vAt).r * (1.05 + 1.7 * fine), 0.0, 1.0) * vSpot.z), cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
