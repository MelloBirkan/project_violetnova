import { DataTexture, DoubleSide, FloatType, MeshDepthMaterial, NearestFilter, RGBAFormat, type BufferGeometry, type Material, type Texture, type Vector3 } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { bleachGlsl, ROUND, TONES_GLSL, veiledGlsl, type CloudSea, type SeaOptions, type Weather } from '../kit/clouds';
import type { RockUniforms } from '../kit/rock';
import type { Air } from '../kit/sky';
import { Mist } from './mist';
import { bulk, burstGlsl, ruin, shown } from './splinters';

/** Índice de refração. O mesmo de scripts/urano-portais.py. */
const GLASS = 1.38;
/** Números por cristal em `cristais.json`, de quatro em quatro: pé e comprimento; eixo e altura do bico; lado e quanto afina; as três meias larguras e a sorte; o recuo das seis facetas. */
const ROW = 6;

/** Do mar (kit/clouds.ts, com os mesmos números): meia largura do mapa de sombra das nuvens e segundos do giro de um redemoinho. */
const GLOOM = 128;
const TURN = 6;
/** Leituras da sombra dos portais no mar onde a parede afunda, num disco de raio 1, e quanto um metro anda no mapa dela. */
const SOFT = [[0.41, 0], [-0.52, 0.48], [0.08, -0.91]];
const SPREAD = `vec2(${(1 / 14).toFixed(6)}, ${(1 / 7).toFixed(6)})`;

/** Quantas peças de um portal, das maiores, fazem sombra, por nível: a beirada dela é larga, e as pequenas não aparecem. */
const SHADY: Record<Tier, number> = { 0: 16, 1: 80, 2: 150 };

const SUN = `vec3(${SUN_DIR.toArray().map((n) => n.toFixed(5)).join(', ')})`;

export interface CrystalOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  weather: Weather;
  /** Altura do mar de névoa num ponto do mundo. */
  ground: (x: number, z: number) => number;
  /** O mar de onde eles saem. */
  sea: CloudSea;
  /** Gravidade do mundo no jogo, em m/s². */
  gravity: number;
  /** Metros em que o ar já cobriu tudo: dali em diante não há portal. */
  gone: number;
}

/** Portais à frente que se desenham, por nível: cada um tapa os de trás. */
const MOST: Record<Tier, number> = { 0: 4, 1: 6, 2: 9 };

/**
 * Os portais de Urano: feixes de cristais de gelo sobre lajes escuras. A folha traz a luz que chega a cada face e a que se
 * espalha lá dentro. O shader refaz o caminho do olhar: dobra ao entrar, atravessa o cristal, bate na face de trás e sai.
 */
export class Crystals extends Arches {
  private readonly mist: Mist;
  private pace = 0;

  constructor(options: CrystalOptions) {
    const split = (solid: BufferGeometry, rand: () => number) => {
      const near = shown(solid);
      // As outras só são feitas quando `Arches` as pede: entre uma e outra, a tela anda.
      return {
        near,
        get shade() { return bulk(near, SHADY[options.tier]); },
        get ruin() { return ruin(solid, rand, options.tier, SHADY[options.tier]); },
      };
    };
    super({ ...options, most: MOST[options.tier], body: (uniforms) => ice(options, uniforms), split });
    this.mist = new Mist(options.weather, options.ground);
  }

  override async load(): Promise<void> {
    await Promise.all([super.load(), this.mist.load()]);
    this.root.add(this.mist.root);
  }

  override update(f: Frame): void {
    this.pace = f.speed;
    this.mist.update(f);
    super.update(f);
  }

  override shatter(gate: Gate, at: Vector3): void {
    super.shatter(gate, at);
    this.mist.splash(at, this.pace);
  }

  override reset(): void {
    super.reset();
    this.mist.reset();
  }

  protected override place(slot: Parameters<Arches['place']>[0], g: Gate): void {
    super.place(slot, g);
    this.mist.settle(g);
  }
}

/** As medidas dos cristais numa textura, uma linha para cada um. Da laje só importa o plano de cima. */
function table(gems: readonly (readonly number[])[]): DataTexture {
  const data = new Float32Array(gems.length * ROW * 4);
  gems.forEach((gem, i) => data.set(gem, i * ROW * 4));
  const map = new DataTexture(data, ROW, gems.length, RGBAFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return map;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec2 sheetUv;
uniform highp sampler2D uGems;
/** Ponto e olhar nos eixos do cristal: a primeira face, a perpendicular e o comprimento. */
varying vec3 vP; varying vec3 vEye;
/** Folha (x, y), altura acima do mar, na medida da névoa do pé, e tom da peça. vSpin: o sol visto de quem gira com a lasca, e se ela já se soltou. */
varying vec4 vSheet; varying float vFrost; varying vec4 vSpin;
flat varying vec3 vN; flat varying vec4 vHalf; flat varying vec4 vGem; flat varying vec3 vPlus; flat varying vec3 vMinus;
flat varying vec3 vAxisX; flat varying vec3 vAxisY; flat varying vec3 vAxisZ;
`;

const VERTEX = /* glsl */ `#include <begin_vertex>
float flip = step(1.5, sheetUv.x);
vec3 side = vec3(1.0 - 2.0 * flip, 1.0, 1.0);
int gem = int(color.r * 255.0 + 0.5) + 256 * int(color.g * 255.0 + 0.5);
vec4 foot = texelFetch(uGems, ivec2(0, gem), 0), axis = texelFetch(uGems, ivec2(1, gem), 0), face = texelFetch(uGems, ivec2(2, gem), 0);
vHalf = texelFetch(uGems, ivec2(3, gem), 0);
vPlus = texelFetch(uGems, ivec2(4, gem), 0).xyz;
vMinus = texelFetch(uGems, ivec2(5, gem), 0).xyz;
vAxisZ = axis.xyz * side; vAxisX = face.xyz * side;
// Na cópia espelhada a terceira direção também é a espelhada.
vAxisY = cross(axis.xyz, face.xyz) * side;
mat3 frame = mat3(vAxisX, vAxisY, vAxisZ);
vGem = vec4(axis.w, face.w, foot.w, color.a);
// A metade de baixo da folha é a peça espelhada, com o sol do outro lado.
vSheet = vec4(sheetUv.x - 2.0 * flip, sheetUv.y < 0.0 ? -1.0 : (sheetUv.y + flip) * 0.5, 0.0, place.x);
vFrost = color.b;
vec3 still = transformed;
vSpin = breakUp(transformed);
vec3 eye = (batchingMatrix * vec4(transformed, 1.0)).xyz - cameraPosition;
// O vão alto mostra mais parede, e a névoa sobe mais por ela.
vSheet.z = (eye.y + cameraPosition.y) / (1.0 + 0.2 * max(0.0, place.y - 4.0));
// A lasca gira: o olhar gira ao contrário, e cada face dela acende e apaga.
if (vSpin.w > 0.0) {
  vec3 a = still + vec3(1.0, 0.0, 0.0), b = still + vec3(0.0, 1.0, 0.0), c = still + vec3(0.0, 0.0, 1.0);
  breakUp(a); breakUp(b); breakUp(c);
  eye = eye * mat3(a - transformed, b - transformed, c - transformed);
}
// Com o portal rachado, entra luz até no que ainda não caiu: a face que estava tapada não fica preta.
vSpin.w = max(vSpin.w, 0.35 * step(0.5, abs(piece.w + 1.0)));
if (color.a > 0.5) { vP = (position - foot.xyz * side) * frame; vEye = eye * frame; vN = normal * frame; }
else { vP = position; vEye = eye; vN = normal; vAxisZ = foot.xyz * side; vHalf.x = foot.w; }
`;

const fragmentHead = (tier: Tier, options: SeaOptions) => {
  const { size, relief, detail, deep = 0, bleach } = options;
  return /* glsl */ `
varying vec3 vP; varying vec3 vEye; varying vec4 vSheet; varying float vFrost; varying vec4 vSpin;
flat varying vec3 vN; flat varying vec4 vHalf; flat varying vec4 vGem; flat varying vec3 vPlus; flat varying vec3 vMinus;
flat varying vec3 vAxisX; flat varying vec3 vAxisY; flat varying vec3 vAxisZ;
uniform sampler2D uSheet, uIce, uSlate, uDrawing, uBaked, uDetail, uSwirl, uGloom, uRelief;
#ifdef USE_SHADOWMAP
uniform mat4 directionalShadowMatrix[NUM_DIR_LIGHT_SHADOWS];
#endif
uniform vec4 uVeil, uWide; uniform vec2 uRun;
${TONES_GLSL}
${veiledGlsl(options)}

/** Os três pares de faces: quanto um vetor anda na direção de cada um. */
vec3 slabs(vec2 p) { return vec3(p.x, 0.5 * p.x + 0.8660254 * p.y, 0.8660254 * p.y - 0.5 * p.x); }
vec2 unslab(vec3 k) { return vec2(k.x + 0.5 * k.y - 0.5 * k.z, 0.8660254 * (k.y + k.z)); }
float least(vec3 v) { return min(v.x, min(v.y, v.z)); }
vec3 halves(float h) { return vHalf.xyz * (1.0 - vGem.y * clamp(h / vGem.z, 0.0, 1.0)); }

/** Quanto um raio anda dentro do cristal até sair, e para onde olha a face por onde ele sai. */
float cross6(vec3 p, vec3 r, out vec3 n) {
  vec3 q = slabs(p.xy), w = slabs(r.xy), wide = halves(p.z), s = vec3(w.x < 0.0 ? -1.0 : 1.0, w.y < 0.0 ? -1.0 : 1.0, w.z < 0.0 ? -1.0 : 1.0);
  vec3 flank = max(vec3(0.0), wide - q * s) / max(abs(w), 1e-4);
  vec3 k = vGem.x / (vHalf.xyz * (1.0 - vGem.y));
  vec3 up = w * k + r.z, down = r.z - w * k;
  float left = vGem.z - p.z;
  vec3 a = mix(vec3(1e3), max(vec3(0.0), left - vPlus - q * k) / max(up, 1e-4), step(1e-4, up));
  vec3 b = mix(vec3(1e3), max(vec3(0.0), left - vMinus + q * k) / max(down, 1e-4), step(1e-4, down));
  float t = min(least(flank), min(least(a), least(b)));
  vec3 inFlank = step(flank, vec3(t)), inA = step(a, vec3(t)), inB = step(b, vec3(t));
  n = normalize(vec3(unslab(inFlank * s + (inA - inB) * k), dot(inA + inB, vec3(1.0))) + vec3(0.0, 0.0, 1e-4));
  return t;
}

/** Metros até a aresta mais próxima: a segunda face mais perto do ponto. */
float edgeAt(vec3 p) {
  vec3 q = slabs(p.xy), k = vGem.x / (vHalf.xyz * (1.0 - vGem.y));
  vec3 flank = halves(p.z) - abs(q);
  float left = vGem.z - p.z;
  vec3 tip = min(left - vPlus - q * k, left - vMinus + q * k) / sqrt(1.0 + k * k);
  float a = min(flank.x, flank.y), b = max(flank.x, flank.y);
  b = min(b, max(a, flank.z)); a = min(a, flank.z);
  b = min(b, max(a, tip.x)); a = min(a, tip.x);
  b = min(b, max(a, tip.y)); a = min(a, tip.y);
  return min(b, max(a, tip.z));
}

/** A cor da luz que se espalha no gelo de metano: funda ela é verde-petróleo; em cheio, menta quase branca. */
vec3 mint(float l) { return l * (0.62 + 0.5 * l) * mix(vec3(0.07, 0.5, 0.4), vec3(0.62, 1.0, 0.88), smoothstep(0.15, 1.05, l)); }

/** Um número de 0 a 1 para cada face de cada cristal. */
float luckOf(vec3 n) { return fract(sin(dot(floor(n * 9.0 + 0.5), vec3(12.99, 78.23, 37.72)) + vHalf.w * 91.7) * 43758.5); }

vec3 crystal(vec3 light, float shade) {
  vec3 V = normalize(vEye), N = vN;
  mat3 frame = mat3(vAxisX, vAxisY, vAxisZ);
  vec3 sun = vSpin.xyz * frame;
  float size = max(vHalf.x, max(vHalf.y, vHalf.z)), high = clamp(vP.z / vGem.z, 0.0, 1.0);
  // Coordenadas na face: de través e ao comprido. No pé quebrado, que corta o cristal de través, as duas são de través.
  vec3 across = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0));
  bool stump = N.z < -0.8;
  vec3 skin = texture2D(uIce, (stump ? vP.xy * 1.7 : vec2(dot(vP, across), vP.z)) * 0.29 + vHalf.w * vec2(7.0, 3.0)).rgb;
  // O mar de névoa devolve a luz do céu: o que olha para baixo nunca fica preto.
  float below = max(0.0, -(frame * N).y);
  light.g = max(light.g, mix(light.g, 0.62, below * below));
  // O azul é a inclinação da casca amassada: pouca para dobrar a vista, toda ela para o sol faiscar.
  float bump = skin.b - 0.5;
  vec3 rough = normalize(N + bump * 0.06 * across);

  vec3 r = refract(V, rough, ${(1 / GLASS).toFixed(5)});
  vec3 n1, n2;
  float t1 = cross6(vP, r, n1), path = t1;
  vec3 back = vP + r * t1, o = refract(r, -n1, ${GLASS.toFixed(3)});
  // De raspão a luz não sai: bate na face de trás e volta.
  if (dot(o, o) < 0.5) {
    ${
      tier > 0
        ? /* glsl */ `vec3 turned = reflect(r, n1);
    path += cross6(back, turned, n2);
    o = refract(turned, -n2, ${GLASS.toFixed(3)});
    if (dot(o, o) < 0.5) o = turned;`
        : 'o = reflect(r, n1); path *= 1.6;'
    }
  }
  // O sol entra pela face que olha para ele e enche o cristal: mais na ponta, que é limpa e nada tapa.
  float worn = luckOf(N), face = max(0.0, dot(N, sun)), full = light.g + light.r * shade * (0.28 * face + 0.28 * smoothstep(0.45, 1.0, high));
  // O pé é fundo de cor; a ponta, quase água. Uns cristais são mais carregados que os outros, e uma lasca é fina em qualquer lugar.
  float thick = path * (1.0 - 0.6 * vSpin.w) * mix(1.25, 0.3, smoothstep(0.0, 0.95, high)) * (0.55 + 1.1 * fract(vHalf.w * 5.3)) / pow(size, 0.55);

  // Atrás há o céu, dobrado pelas duas faces, ou outro cristal: é a sombra dele que diz que este é transparente.
  vec3 far = mix(mint(0.05 + 0.38 * light.g), skyAt(frame * o, 5.5), light.b) * (0.35 + 0.8 * luckOf(n1));

  // Véus de bolhas e fraturas a meio caminho: andam com a paralaxe.
  vec3 mid = vP + r * min(t1 * 0.5, 1.1 * size);
  float turn = vHalf.w * 40.0;
  vec3 veil = texture2D(uIce, vec2(dot(mid.xy, vec2(cos(turn), sin(turn))), 0.7 * mid.z) * 0.15 + vHalf.w * 5.0).rgb;
  float milk = 1.0 - exp(-thick * (0.1 + 0.45 * veil.r));
  vec3 color = far * exp(-thick * vec3(0.95, 0.28, 0.36));
  color = mix(color, mint(full * (0.24 + 0.95 * veil.r) * (0.6 + 0.4 * luckOf(n1))), milk);
  // Onde o véu é mais denso ele acende: são as nuvens claras no meio do verde.
  color += mint(0.06 + full) * (1.1 * veil.g + 0.9 * veil.r * veil.r * veil.r * (1.0 - exp(-2.0 * thick)));
${
  tier > 1
    ? /* glsl */ `
  // Uma fratura atravessa o cristal na diagonal: um espelho velado lá dentro, que acende quando o olhar e o sol combinam.
  vec3 plane = normalize(vec3(cos(turn * 1.7), sin(turn * 1.7), 0.8 + vHalf.w));
  float at = clamp(dot(plane, vec3(0.0, 0.0, vGem.z * (0.3 + 0.4 * fract(vHalf.w * 7.0))) - vP) / dot(plane, r), -1.0, t1 + 1.0);
  vec3 crack = texture2D(uIce, (vP + r * at).xy * 0.21 + vHalf.w * 3.0).rgb;
  color += mint(0.1 + light.g) * step(0.0, at) * step(at, t1) * (0.25 * crack.r * crack.r + crack.g) * (0.4 + 2.0 * pow(abs(dot(reflect(r, plane), sun)), 12.0)) * exp(-0.5 * thick);`
    : ''
}
  // O sol atravessa e se junta do lado de lá: a banda oposta a ele é a que mais brilha.
  float pool = clamp(-dot(back.xy, sun.xy) / (size * length(sun.xy) + 1e-4), 0.0, 1.0);
  color += mint(0.15 + full) * pool * pool * (0.8 - 0.5 * milk) * (0.3 + 1.1 * veil.r);
  // As arestas de trás aparecem, apagadas, através da face da frente.
  color += mint(light.g) * 0.22 * exp(-0.7 * thick) * (1.0 - smoothstep(0.01, 0.04 + 0.02 * size, edgeAt(back)));

  // O sol bate de chapa nas faces viradas para ele, que ficam peroladas; nas de lado, só faísca nas dobras da casca.
  vec3 sunlit = directionalLights[0].color * light.r * shade * face;
  vec3 glint = reflect(V, normalize(N + bump * 1.3 * across + (skin.r - 0.5) * vec3(0.0, 0.0, 0.3)));
  color += sunlit * (vec3(0.6, 1.0, 0.86) * (0.008 + 0.04 * worn) * face * face * face * (1.0 + 1.3 * bump) + vec3(0.85, 1.0, 0.95) * (0.04 + 0.07 * worn) * pow(max(0.0, dot(glint, sun)), 40.0));
  vec3 bounce = reflect(V, rough);
  color = mix(color, ${tier > 0 ? 'skyAt(frame * bounce, 4.0)' : 'vec3(0.3, 0.62, 0.8)'} * (0.3 + 0.7 * light.b), 0.025 + 0.975 * pow(1.0 - max(0.0, dot(-V, rough)), 5.0));

  // Geada: um pó fino no pé, nas juntas e, ralo, no que olha para cima. Nunca manchas brancas: o branco mora nas fraturas de dentro.
  float up = max(0.0, (frame * N).y);
  float frost = (stump ? 0.15 : 0.22 * (1.0 - smoothstep(0.0, 0.4, vP.z))) + 0.6 * vFrost + 0.14 * up * up;
  frost *= smoothstep(0.15, 0.75, skin.r + 0.6 * bump + 0.5 * skin.g + 0.3 * frost);
  color = mix(color, vec3(0.9, 0.97, 1.0) * (sunlit * RECIPROCAL_PI * (1.0 + bump) + vec3(0.4, 0.6, 0.7) * (0.2 + light.g)), min(0.45, frost));

  // A quina não é um fio: lasca aqui, some ali, e acende onde o sol a pega.
  float edge = edgeAt(vP), px = fwidth(edge), chip = smoothstep(0.45, 0.85, skin.r + 0.8 * bump);
  float line = (1.0 - smoothstep(0.3, 1.0, edge / max(0.012 + 0.05 * chip, px))) * min(1.0, 0.02 / px) * (0.06 + 0.5 * chip);
  color += line * (mint(0.1 + light.g) * 0.5 + 0.2 * directionalLights[0].color * light.r * shade * (0.15 + worn) * chip);
  return color;
}

/**
 * Laje de gelo escuro, velho e sem bolhas, com a cara da ardósia: a folha dela traz a rocha em camadas do corte e a face de cima,
 * já com o sol no relevo. Neve só no que olha para o alto, e pouca: a que ficou presa nos baixos da pedra.
 */
vec3 slate(vec3 light, float shade) {
  bool up = vN.y > 0.72;
  float deep = vHalf.x - dot(vP, vAxisZ);
  vec2 at = abs(vN.y) > 0.72 ? vP.xz * 0.19 : vec2(abs(vN.x) > abs(vN.z) ? vP.z : vP.x, deep) * vec2(0.1, 0.23);
  vec3 rock = texture2D(uSlate, at + vHalf.x * vec2(0.37, 0.61)).rgb;
  // Manchas largas passam de uma laje para a outra e escondem a emenda.
  float large = texture2D(uIce, vP.xz * 0.045 + vP.y * 0.03).r;
  float stone = 2.5 * (up ? rock.b : rock.r), inner = step(vSheet.y, -0.001);
  // Por dentro ela nunca viu o tempo: a quebra nova é mais clara.
  vec3 tone = mix(vec3(0.012, 0.03, 0.052), vec3(0.046, 0.1, 0.148), clamp(0.15 + 0.9 * large + 0.35 * inner, 0.0, 1.0)) * stone;
  float snow = up ? 0.4 * smoothstep(0.4, 0.95, large + 0.5 * (1.0 - stone)) * (1.0 - inner) : 0.0;
  tone = mix(tone, vec3(0.34, 0.47, 0.56) * (0.5 + 0.5 * stone), snow);
  vec3 sunlit = directionalLights[0].color * light.r * shade;
  // A névoa clara em volta nunca deixa uma fresta ficar preta.
  vec3 color = tone * (sunlit * RECIPROCAL_PI * 0.95 + vec3(0.5, 0.78, 0.92) * (0.16 + 1.15 * light.g));
  vec3 V = normalize(vEye), N = normalize(vN + vec3(0.0, up ? 0.0 : rock.g - 0.5, 0.0));
  color += sunlit * 0.05 * stone * stone * pow(max(0.0, dot(reflect(V, N), vSpin.xyz)), 10.0);
  color += vec3(0.25, 0.45, 0.55) * light.g * (0.02 + 0.4 * pow(1.0 - abs(dot(V, N)), 4.0));
  // A quina de cima é gasta: clareia aos pedaços, onde a pedra lascou.
  float lip = up ? 0.0 : (1.0 - smoothstep(0.0, 0.03 + 0.1 * rock.r, deep)) * smoothstep(0.3, 0.6, rock.r + 0.5 * large - 0.15);
  return color + lip * vec3(0.06, 0.13, 0.17) * (0.3 + light.g + 1.5 * light.r * shade);
}

/** A névoa sobe pelo pé do portal e o come: embaixo ele já tem a cor do mar que está atrás, e não há linha de encontro. */
vec3 sunk(vec3 color, vec3 ray) {
  if (vSheet.z > 2.0) return color;
  float puff = texture2D(uIce, vec2((cameraPosition.x + ray.x) * 0.045 + 0.012 * uTime, vSheet.z * 0.07 - 0.02 * uTime)).r - 0.5;
  // Os tufos só valem acima do mar: na linha d'água não pode sobrar nem um resto da pedra.
  puff *= smoothstep(0.0, 1.0, vSheet.z);
  // Onde o olhar encontraria o mar, e as mesmas contas que ele faz ali (CloudSea, em kit/clouds.ts): sem a sombra e o redemoinho, a
  // parede afundada sobraria como um recorte claro no meio do escuro.
  vec2 scale = 1.0 / vec2(${size.map((m) => m.toFixed(1)).join(', ')}), slant = ray.xz / max(-ray.y, 0.05), ground = cameraPosition.xz + slant * cameraPosition.y;
  // O mar tem ondas de um metro: quem olha de raspão encontra a superfície metros antes ou depois do nível dele.
  float level = 0.0;
  for (int i = 0; i < 2; i++) {
    level = mix(${relief[0].toFixed(2)}, ${relief[1].toFixed(2)}, textureLod(uRelief, ground * scale + 0.5, 0.0).r);
    ground = cameraPosition.xz + slant * (cameraPosition.y - level);
  }
  vec2 p = ground;
  float far = length(vec3(ground - cameraPosition.xz, cameraPosition.y));
  float thin = 1.0 - ${deep.toFixed(3)} * smoothstep(0.02, 0.5, -ray.y / length(ray));
  float region = (textureLod(uDrawing, (ground.yx * vec2(0.23, 0.41) + 90.0) * scale + 0.5, 5.0).r - 0.42) * 5.0;
  float dark = textureLod(uGloom, vec2(ground.x * ${(1 / (2 * GLOOM)).toFixed(6)} + 0.5, -ground.y * ${(1 / ROUND).toFixed(7)}), 0.0).r;
  float fine = texture2D(uDetail, ground * ${(1 / detail[0]).toFixed(6)}).r - 0.5, veil = uVeil.y;
  ${
    tier > 0
      ? /* glsl */ `vec3 swirl = textureLod(uSwirl, ground * scale + 0.5, 0.0).rgb;
  float close = smoothstep(40.0, 10.0, far) * uVeil.z;
  float force = (1.0 + 0.7 * close) * (1.0 - 0.6 * swirl.b);
  fine = (fine + (texture2D(uDetail, ground * ${(3.7 / detail[0]).toFixed(6)}).r - 0.5) * 1.15 * close) * force;
  vec2 reach = slant * min(1.0, 2.0 / length(slant)) * 0.45;
  fine = mix(fine, (texture2D(uDetail, (ground - reach * fine) * ${(1 / detail[0]).toFixed(6)}).r - 0.5) * force, 0.6);
  p -= reach * fine;
  vec2 run = (swirl.rg - 0.5) * uVeil.w * ${(2 * TURN).toFixed(1)};
  float a = fract(uTime * ${(1 / TURN).toFixed(6)}), b = fract(a + 0.5);
  float calm = swirl.b, tone = mix(texture2D(uDrawing, (p - run * (a - 0.5)) * scale + 0.5).r, texture2D(uDrawing, (p - run * (b - 0.5)) * scale + 0.5).r, abs(a * 2.0 - 1.0));`
      : 'float calm = 0.0, tone = texture2D(uDrawing, p * scale + 0.5).r;'
  }
#ifdef USE_SHADOWMAP
  vec4 at = directionalShadowMatrix[0] * vec4(ground.x, level, ground.y, 1.0);
  vec2 mid = bendShadow(at.xy), wide = (bendShadow(at.xy + ${SPREAD}) - mid) * 1.09 * (0.9 + 1.4 * (0.5 + fine));
  dark *= 0.3 + 0.7 * (${SOFT.map(([x, y]) => `lit(directionalShadowMap[0], clamp(mid + wide * vec2(${x}, ${y}), 0.0, 1.0), at.z - 0.004)`).join(' + ')}) / ${SOFT.length}.0;
#endif
  ${bleach ? `${bleachGlsl(bleach, 'far')} veil = mix(veil, tone, pale);` : ''}
  float light = (texture2D(uBaked, p * scale + 0.5).r * (1.0 + fine * uVeil.z) * (0.22 + 0.78 * dark) + 0.12 * puff) * thin;
  vec3 sea = cloud(clamp(tone + mix(uWide.z, uWide.w, smoothstep(-45.0, 45.0, ground.x)) + 0.1 * region + 0.1 * fine, 0.0, 1.0), light);
  sea = veiled(sea, ground, slant, fine, 0.55 * region + 0.3 * (tone - 0.45) - 0.6 * calm, veil, dark, thin);
  return mix(color, sea, 1.0 - smoothstep(0.1, 1.5, vSheet.z + puff));
}
`;
};

async function ice({ tier, assets, air, weather, sea, gravity }: CrystalOptions, uniforms: RockUniforms): Promise<[Material, Material]> {
  const [sheet, detail, slate, relief, gems] = await Promise.all([
    assets.texture(`portal-luz-${tier}.webp`, { anisotropy: [1, 2, 4][tier] }),
    assets.texture(`gelo-${tier}.webp`, { repeat: true, anisotropy: [2, 4, 8][tier] }),
    assets.texture(`ardosia-${tier}.webp`, { repeat: true, anisotropy: [2, 4, 8][tier] }),
    assets.texture('mar-relevo.webp', { gray: true, repeat: true }),
    assets.json<number[][]>('cristais.json'),
  ]);
  const maps: Record<string, { value: Texture }> = { uSheet: { value: sheet }, uIce: { value: detail }, uSlate: { value: slate }, uRelief: { value: relief }, uGems: { value: assets.keep(table(gems)) } };
  const material = air.material({
    vertexColors: true,
    shadowSide: DoubleSide,
    key: `cristal|${tier}`,
    patch: (shader) => {
      const { uTones, uTime, uDetail, uGloom } = weather.uniforms, { uDrawing, uBaked, uSwirl, uVeil, uWide, uRun } = sea.uniforms;
      Object.assign(shader.uniforms, uniforms, maps, { uTones, uTime, uDrawing, uBaked, uDetail, uSwirl, uGloom, uVeil, uWide, uRun });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${burstGlsl(gravity)}`)
        .replace('#include <color_vertex>', 'vColor = color; vec4 place = getBatchingColor(getIndirectIndex(gl_DrawID));')
        .replace('#include <begin_vertex>', VERTEX)
        // A sombra do próprio portal já está na folha: procura a dos outros mais perto do sol, fora dele.
        .replace('#include <shadowmap_vertex>', `worldPosition.xyz += ${SUN} * max(0.0, (7.0 - position.z) / ${SUN_DIR.z.toFixed(5)});\n#include <shadowmap_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${fragmentHead(tier, sea.options)}`)
        .replace('#include <color_fragment>', '')
        // Só para o three.js calcular a sombra que vem de fora: de frente para o sol e branco. Sem ler a normal dele, sobra um dos
        // quinze vetores que um celular simples garante do vértice ao pixel.
        .replace('#include <normal_fragment_begin>', `vec3 normal = mat3(viewMatrix) * ${SUN}; diffuseColor.rgb = vec3(1.0);`)
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
          float shade = reflectedLight.directDiffuse.g / (directionalLights[0].color.g * RECIPROCAL_PI);
          // As faces de dentro das lascas não estão na folha; e o que se solta sai da sombra das outras peças.
          vec3 light = vSheet.y < 0.0 ? vec3(0.8, 0.75, 0.85) : texture2D(uSheet, vSheet.xy).rgb;
          light = mix(light, max(light, vec3(0.75, 0.7, 0.85)), vSpin.w);
          light *= light;
          reflectedLight.directDiffuse = sunk((vGem.w > 0.5 ? crystal(light, shade) : slate(light, shade)) * vSheet.w, -vViewPosition * mat3(viewMatrix));
          reflectedLight.indirectDiffuse = vec3(0.0);`,
        );
    },
  });
  const shadow = new MeshDepthMaterial();
  shadow.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${burstGlsl(gravity)}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nbreakUp(transformed);');
  };
  shadow.customProgramCacheKey = () => 'cristal-sombra';
  return [material, shadow];
}
