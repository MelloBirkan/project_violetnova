import { DataTexture, DoubleSide, FloatType, MeshDepthMaterial, NearestFilter, RGBAFormat, type Material, type Texture, type Vector3 } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { TONES_GLSL, type CloudSea, type SeaOptions, type Weather } from '../kit/clouds';
import { breakGlsl, type RockUniforms } from '../kit/rock';
import type { Air } from '../kit/sky';
import { Mist } from './mist';
import { shown, splinters } from './splinters';

/** Índice de refração. O mesmo de scripts/urano-portais.py. */
const GLASS = 1.38;
/** Números por cristal em `cristais.json`, de quatro em quatro: pé e comprimento; eixo e altura do bico; lado e quanto afina; as três meias larguras e a sorte; o recuo das seis facetas. */
const ROW = 6;

/** Quantas peças de um portal, das maiores, fazem sombra, por nível: a beirada dela é larga, e as pequenas não aparecem. */
const SHADY: Record<Tier, number> = { 0: 30, 1: 80, 2: 150 };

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

/**
 * Os portais de Urano: feixes de cristais de gelo sobre lajes escuras. A folha traz a luz que chega a cada face e a que se
 * espalha lá dentro. O shader refaz o caminho do olhar: dobra ao entrar, atravessa o cristal, bate na face de trás e sai.
 */
export class Crystals extends Arches {
  private readonly mist: Mist;
  private pace = 0;

  constructor(options: CrystalOptions) {
    super({ ...options, body: (uniforms) => ice(options, uniforms), split: (solid, rand) => ({ near: shown(solid), shade: shown(solid, SHADY[options.tier]), broken: splinters(solid, rand) }) });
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
if (color.a > 0.5) { vP = (position - foot.xyz * side) * frame; vEye = eye * frame; vN = normal * frame; }
else { vP = position; vEye = eye; vN = normal; vAxisZ = foot.xyz * side; vHalf.x = foot.w; }
`;

const fragmentHead = (tier: Tier, { size, deep = 0, bleach = [0, 1, 0] }: SeaOptions) => /* glsl */ `
varying vec3 vP; varying vec3 vEye; varying vec4 vSheet; varying float vFrost; varying vec4 vSpin;
flat varying vec3 vN; flat varying vec4 vHalf; flat varying vec4 vGem; flat varying vec3 vPlus; flat varying vec3 vMinus;
flat varying vec3 vAxisX; flat varying vec3 vAxisY; flat varying vec3 vAxisZ;
uniform sampler2D uSheet, uIce, uDrawing, uBaked;
${TONES_GLSL}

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
vec3 mint(float l) { return l * mix(vec3(0.14, 0.55, 0.47), vec3(0.54, 0.93, 0.87), smoothstep(0.15, 0.85, l)); }

/** Um número de 0 a 1 para cada face de cada cristal. */
float luckOf(vec3 n) { return fract(sin(dot(floor(n * 9.0 + 0.5), vec3(12.99, 78.23, 37.72)) + vHalf.w * 91.7) * 43758.5); }

vec3 crystal(vec3 light, float shade) {
  vec3 V = normalize(vEye), N = vN;
  mat3 frame = mat3(vAxisX, vAxisY, vAxisZ);
  vec3 sun = vSpin.xyz * frame;
  float size = max(vHalf.x, max(vHalf.y, vHalf.z)), high = clamp(vP.z / vGem.z, 0.0, 1.0);
  // Coordenadas na face: de través e ao comprido.
  vec3 across = normalize(cross(N, vec3(0.0, 0.0, 1.0)) + vec3(1e-4, 0.0, 0.0));
  vec3 skin = texture2D(uIce, vec2(dot(vP, across), vP.z) * 0.29 + vHalf.w * vec2(7.0, 3.0)).rgb;
  vec3 rough = normalize(N + (skin.b - 0.5) * 0.12 * across + (skin.r - 0.5) * vec3(0.0, 0.0, 0.1));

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
  // O pé é fundo de cor; a ponta, quase água. Uns cristais são mais carregados que os outros, e uma lasca é fina em qualquer lugar.
  float thick = path * (1.0 - 0.6 * vSpin.w) * mix(1.25, 0.3, smoothstep(0.0, 0.95, high)) * (0.55 + 1.1 * fract(vHalf.w * 5.3)) / pow(size, 0.55);

  // Atrás há o céu, dobrado pelas duas faces, ou outro cristal: é a sombra dele que diz que este é transparente.
  vec3 far = mix(mint(0.05 + 0.38 * light.g), skyAt(frame * o, 5.5), light.b) * (0.35 + 0.8 * luckOf(n1));

  // Véus de bolhas e fraturas a meio caminho: andam com a paralaxe.
  vec3 mid = vP + r * min(t1 * 0.5, 1.1 * size);
  float turn = vHalf.w * 40.0;
  vec3 veil = texture2D(uIce, vec2(dot(mid.xy, vec2(cos(turn), sin(turn))), mid.z) * 0.15 + vHalf.w * 5.0).rgb;
  float milk = 1.0 - exp(-thick * (0.1 + 0.5 * veil.r));
  vec3 color = far * exp(-thick * vec3(0.95, 0.28, 0.36));
  color = mix(color, mint(light.g * (0.5 + 0.5 * veil.r) * (0.7 + 0.4 * luckOf(n1))), milk);
  color += mint(0.06 + light.g) * veil.g * 0.7;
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
  // As arestas de trás aparecem, apagadas, através da face da frente.
  color += mint(light.g) * 0.22 * exp(-0.7 * thick) * (1.0 - smoothstep(0.01, 0.04 + 0.02 * size, edgeAt(back)));

  // O sol seco: a face gasta o espalha em volta do reflexo, e cada uma é gasta de um jeito.
  float worn = luckOf(N), grain = 0.6 + 0.7 * skin.b;
  vec3 sunlit = directionalLights[0].color * light.r * shade * max(0.0, dot(N, sun));
  vec3 bounce = reflect(V, rough);
  color += sunlit * (0.006 + 0.03 * worn * worn + (0.05 + 0.3 * worn) * pow(max(0.0, dot(bounce, sun)), 9.0)) * grain;
  color = mix(color, ${tier > 0 ? 'skyAt(frame * bounce, 4.0)' : 'vec3(0.3, 0.62, 0.8)'} * (0.3 + 0.7 * light.b), 0.025 + 0.975 * pow(1.0 - max(0.0, dot(-V, rough)), 5.0));

  // Geada no que olha para cima, no pé e nas juntas.
  float up = max(0.0, (frame * N).y);
  float frost = clamp(0.45 * up * up + 0.3 * (1.0 - smoothstep(0.0, 0.1, high)) + 0.7 * vFrost, 0.0, 1.0) * smoothstep(0.2, 0.95, skin.b + 0.25 * (skin.r - 0.5));
  color = mix(color, vec3(0.86, 0.95, 0.97) * (sunlit * RECIPROCAL_PI + vec3(0.36, 0.56, 0.68) * (0.15 + light.g)), 0.6 * frost);

  // A quina chanfrada é um fio aceso, mais forte onde o sol a pega.
  float edge = edgeAt(vP), px = fwidth(edge), wide = max(0.008, 0.6 * px);
  float line = (1.0 - smoothstep(wide * 0.5, wide * 1.6, edge)) * min(1.0, 0.01 / px) * (0.1 + 0.5 * skin.r);
  color += line * (mint(0.1 + light.g) * 0.55 + 0.16 * directionalLights[0].color * light.r * shade * (0.2 + 0.8 * worn));
  return color;
}

/** Laje de gelo escuro, velho e sem bolhas: lâminas finas no corte, com o lábio de cima aceso, e geada no que olha para o alto. */
vec3 slate(vec3 light, float shade) {
  float up = smoothstep(0.6, 0.95, vN.y), deep = vHalf.x - dot(vP, vAxisZ);
  vec3 skin = texture2D(uIce, mix(vec2((abs(vN.x) > abs(vN.z) ? vP.z : vP.x) * 0.13, deep * 1.1 + vHalf.x), vP.xz * 0.23, up)).rgb;
  vec3 tone = mix(vec3(0.009, 0.02, 0.032), vec3(0.045, 0.095, 0.135), skin.b * (0.4 + skin.r));
  tone = mix(tone, vec3(0.2, 0.3, 0.37), up * (0.08 + 0.3 * smoothstep(0.3, 1.0, skin.b) * (0.4 + 0.8 * skin.r)));
  // Por dentro ela nunca viu o tempo: a quebra nova é mais clara.
  if (vSheet.y < 0.0) tone = mix(vec3(0.05, 0.11, 0.15), vec3(0.14, 0.27, 0.34), skin.r);
  vec3 color = tone * (directionalLights[0].color * RECIPROCAL_PI * light.r * shade + vec3(0.5, 0.78, 0.92) * light.g * 1.2);
  // A beirada fina deixa a luz passar.
  float lip = (1.0 - up) * (1.0 - smoothstep(0.01, 0.03 + 0.09 * skin.r, deep));
  return color + lip * vec3(0.045, 0.11, 0.15) * (0.2 + light.g + 1.5 * light.r * shade);
}

/** A névoa sobe pelo pé do portal e o come: embaixo ele já tem a cor do mar que está atrás, e não há linha de encontro. */
vec3 sunk(vec3 color, vec3 ray) {
  if (vSheet.z > 2.0) return color;
  float puff = texture2D(uIce, vec2((cameraPosition.x + ray.x) * 0.045 + 0.012 * uTime, vSheet.z * 0.07 - 0.02 * uTime)).r - 0.5;
  // Onde o olhar encontraria o mar, e as mesmas contas que ele faz ali.
  vec3 on = ray * cameraPosition.y / max(-ray.y, 0.2);
  vec2 at = (cameraPosition.xz + on.xz) / vec2(${size.map((m) => m.toFixed(1)).join(', ')}) + 0.5;
  float thin = 1.0 - ${deep.toFixed(3)} * smoothstep(0.02, 0.5, -ray.y / length(ray));
  float tone = texture2D(uDrawing, at).r + ${bleach[2].toFixed(3)} * smoothstep(${bleach[0].toFixed(1)}, ${bleach[1].toFixed(1)}, length(on));
  return mix(color, cloud(tone, (texture2D(uBaked, at).r + 0.12 * puff) * thin), 0.97 * (1.0 - smoothstep(-0.3, 1.5, vSheet.z + puff)));
}
`;

async function ice({ tier, assets, air, weather, sea, gravity }: CrystalOptions, uniforms: RockUniforms): Promise<[Material, Material]> {
  const [sheet, detail, gems] = await Promise.all([
    assets.texture(`portal-luz-${tier}.webp`, { anisotropy: [1, 2, 4][tier] }),
    assets.texture(`gelo-${tier > 1 ? 1 : 0}.webp`, { repeat: true, anisotropy: [2, 4, 8][tier] }),
    assets.json<number[][]>('cristais.json'),
  ]);
  const maps: Record<string, { value: Texture }> = { uSheet: { value: sheet }, uIce: { value: detail }, uGems: { value: assets.keep(table(gems)) } };
  const material = air.material({
    vertexColors: true,
    shadowSide: DoubleSide,
    key: `cristal|${tier}`,
    patch: (shader) => {
      const { uTones, uTime } = weather.uniforms, { uDrawing, uBaked } = sea.uniforms;
      Object.assign(shader.uniforms, uniforms, maps, { uTones, uTime, uDrawing, uBaked });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity)}`)
        .replace('#include <color_vertex>', 'vColor = color; vec4 place = getBatchingColor(getIndirectIndex(gl_DrawID));')
        .replace('#include <begin_vertex>', VERTEX)
        // A sombra do próprio portal já está na folha: procura a dos outros mais perto do sol, fora dele.
        .replace('#include <shadowmap_vertex>', `worldPosition.xyz += ${SUN} * max(0.0, (7.0 - position.z) / ${SUN_DIR.z.toFixed(5)});\n#include <shadowmap_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${fragmentHead(tier, sea.options)}`)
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
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity)}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nbreakUp(transformed);');
  };
  shadow.customProgramCacheKey = () => 'cristal-sombra';
  return [material, shadow];
}
