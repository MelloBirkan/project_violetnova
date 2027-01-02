import { MathUtils, MeshLambertMaterial, Vector3, type Texture } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import { SUN_DIR, softSun } from '../../render/stage';
import type { Assets } from '../kit/assets';
import { Land, type Relief } from '../kit/land';
import type { Air } from '../kit/sky';

/**
 * Metros que cada textura cobre antes de se repetir: o ladrilho de capim, as moitas com a luz entre elas, e as manchas
 * de cor com as flores. Os três nunca voltam juntos. Os mesmos números de scripts/terra-campo.py.
 */
export const TILE = 16;
export const CLUMPS = 128;
export const PATCHES = 216;

const sun = `vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join(', ')})`;
/**
 * A luz do campo, para o chão e para o que nasce dele. A cor das texturas é a do capim em pleno sol, no plano:
 * `SHADE` é a parte dela que vem do céu e fica na sombra.
 */
export const FIELD_GLSL = /* glsl */ `
uniform sampler2D uField, uLight;
uniform vec3 uShip; uniform float uWash, uTime;
/** Altura do capim: perto de zero na trilha, um no alto da moita. */
float clumpAt(vec2 p) { return textureLod(uField, p / ${CLUMPS.toFixed(1)} + 0.5, 0.0).r; }
/**
 * Sol que chega entre as moitas: 1 no capim baixo. Ao pé da câmera se vê o fundo entre elas; ao longe cada sombra já se
 * mistura com a ponta clara do lado. Deitada pelo jato, a moita não faz sombra em ninguém.
 */
float openAt(vec2 p, float wash) {
  float ahead = uShip.z - p.y;
  float deep = 1.25 - 0.3 * smoothstep(0.0, 30.0, ahead) - 0.45 * smoothstep(40.0, 130.0, ahead);
  return max(0.0, mix(1.0, texture2D(uLight, p / ${CLUMPS.toFixed(1)} + 0.5).r * 2.0, deep * (1.0 - 0.8 * min(wash, 1.0))));
}
/** O que a distância faz com a cor: de cima se vê o escuro entre as folhas; de longe, só as pontas, claras e com o azul do céu. */
vec3 farTint(float ahead) { return mix(vec3(0.70, 0.80, 0.66), vec3(1.0), smoothstep(-6.0, 18.0, ahead)) * mix(vec3(1.0), vec3(1.40, 1.33, 1.80), smoothstep(20.0, 110.0, ahead)); }
/** Tom, do verde fundo ao palha, e flores: margaridas abaixo de meio, papoulas acima. */
vec2 patchAt(vec2 p) { return texture2D(uField, p.yx / ${PATCHES.toFixed(1)} + 0.5).gb; }
/** Quanto a ladeira encara o sol: o capim em pé recebe luz de qualquer lado, e a conta é mais mansa que a da pedra. */
float slopeLight(vec2 slope) { return mix(1.0, max(0.0, dot(normalize(vec3(-slope.x, 1.0, -slope.y)), ${sun})) / ${SUN_DIR.y.toFixed(4)}, 0.75); }
/** O que o céu ilumina, e o que some na sombra da nave e dos portais. */
const vec3 SHADE = vec3(0.30, 0.36, 0.52);
vec3 skyPart(float open) { return SHADE * (0.62 + 0.38 * min(open, 1.0)); }
/** Sombra mole de nuvem nas encostas. No caminho da nave o sol nunca falta: é ele que ilumina a nave. */
float cloudAt(vec2 p) {
  float k = sin(p.x * 0.031 + 1.3 * sin(p.y * 0.017)) + sin(p.y * 0.026 + 1.7 * sin(p.x * 0.013 + 1.0));
  return 1.0 - 0.5 * smoothstep(0.2, 1.1, k) * smoothstep(18.0, 60.0, abs(p.x));
}
vec3 sunPart(float open, vec2 p) { return (1.0 - SHADE) * open * cloudAt(p); }
/**
 * O jato: quanto o capim está deitado aqui. A câmera vê pouco chão atrás da nave: o V já começa no bico e abre dos dois
 * lados dela, com as rajadas correndo para fora.
 */
float washAt(vec2 p) {
  float behind = p.y - uShip.z, side = abs(p.x);
  float gusts = 0.72 + 0.28 * sin(side * 2.1 + behind * 0.8 - uTime * 18.0) * sin(side * 0.7 - behind * 1.3 + uTime * 5.0);
  return uWash * gusts * (1.0 - smoothstep(0.45, 1.0, side / (1.4 + 0.55 * max(behind + 5.0, 0.0)))) * smoothstep(-6.0, -2.0, behind) * (1.0 - smoothstep(12.0, 30.0, behind));
}
/** Capim deitado mostra o avesso da folha, mais liso e mais pálido: o rastro brilha. */
vec3 washTint(float wash) { return mix(vec3(1.0), vec3(1.75, 1.8, 2.3), min(wash, 1.0)); }
vec3 meadowTint(float tone) {
  return tone < 0.5 ? mix(vec3(0.58, 0.76, 0.62), vec3(1.0), tone * 2.0) : mix(vec3(1.0), vec3(1.42, 1.22, 1.15), tone * 2.0 - 1.0);
}
`;
/** Uma leitura do mapa de sombra da nave e dos portais. Troca o bloco de luz do three.js: o resto da luz já está assado. */
export const SUN_SHADOW = /* glsl */ `
float sun = 1.0;
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
{ DirectionalLightShadow s = directionalLightShadows[0];
  sun = getShadow(directionalShadowMap[0], s.shadowMapSize, s.shadowIntensity, s.shadowBias, s.shadowRadius, vDirectionalShadowCoord[0]); }
#endif
`;
const OUT = 'vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;';

/** O chão do campo: capim visto de lado, pintado no plano, com as moitas e as manchas de cor do mapa do campo. */
export class Ground implements Part {
  readonly land: Land;
  readonly root;
  /** Mapas do campo e o vento da nave, que o capim em pé também lê. */
  readonly maps = {
    uField: { value: null as Texture | null },
    uLight: { value: null as Texture | null },
    uShip: { value: new Vector3() },
    uWash: { value: 0 },
    uTime: { value: 0 },
  };
  private readonly grass = { uGrass: { value: null as Texture | null } };

  constructor(private readonly tier: Tier, private readonly assets: Assets, relief: Relief, air: Air) {
    this.land = new Land(tier, assets, relief);
    this.root = this.land.mesh;
    const material = new MeshLambertMaterial();
    material.onBeforeCompile = (shader) => {
      this.land.shape(shader);
      softSun(shader);
      air.apply(shader, 0);
      Object.assign(shader.uniforms, this.maps, this.grass);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FIELD_GLSL}${GRASS(tier)}`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(viewMatrix[1].xyz); vec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_begin>', SUN_SHADOW)
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '')
        .replace(OUT, LIGHT);
    };
    this.root.material = material;
  }

  async load(): Promise<void> {
    const { assets, tier } = this;
    const [grass, field, light] = await Promise.all([
      assets.texture(`capim-${tier}.webp`, { color: true, repeat: true, anisotropy: tier ? 8 : 2 }),
      assets.texture('campo.webp', { repeat: true }),
      assets.texture(`luz-${tier}.webp`, { gray: true, repeat: true, anisotropy: tier ? 4 : 1 }),
    ]);
    this.grass.uGrass.value = grass;
    this.maps.uField.value = field;
    this.maps.uLight.value = light;
  }

  update(f: Frame): void {
    const { uShip, uWash, uTime } = this.maps;
    uShip.value.copy(f.ship);
    uTime.value = f.time % 3600;
    // O jato só deita o capim quando passa baixo, e ele se levanta aos poucos.
    const wash = f.phase === 'dead' ? 0 : Math.max(0, 1 - f.ship.y / 7.5) * (f.thrust ? 1 : 0.55) * Math.min(1, f.speed / 10);
    uWash.value = MathUtils.damp(uWash.value, wash, 6, f.dt);
    this.land.update(f);
  }
}

const GRASS = (tier: Tier) => /* glsl */ `
uniform sampler2D uGrass;
${
  tier
    ? /* glsl */ `
// O mesmo ladrilho com o começo trocado de mancha em mancha: a repetição some. Girar não pode: a luz já está assada.
vec2 tileStart(float i) { return fract(vec2(0.7548777, 0.5698403) * i); }
vec3 grassAt(vec2 p) {
  vec2 uv = p / ${TILE.toFixed(1)};
  float k = 2.0 * (sin(p.x * 0.083 + sin(p.y * 0.061) * 1.3) + sin(p.y * 0.079 + sin(p.x * 0.101) * 1.3));
  float i = floor(k);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec3 a = textureGrad(uGrass, uv + tileStart(i), dx, dy).rgb;
  vec3 b = textureGrad(uGrass, uv + tileStart(i + 1.0), dx, dy).rgb;
  // A troca segue as folhas: a mais clara das duas entra primeiro, e não se vê a emenda.
  return mix(a, b, smoothstep(0.35, 0.65, k - i + 1.5 * (b.g - a.g)));
}`
    : `vec3 grassAt(vec2 p) { return texture2D(uGrass, p / ${TILE.toFixed(1)}).rgb; }`
}
/**
 * O jato penteia o capim: o mesmo ladrilho, bem menor e esticado para onde o vento sopra, um lado espelho do outro.
 * Só clareia e escurece: dividido pelo verde médio do ladrilho, MEAN em scripts/terra-campo.py.
 */
float combAt(vec2 p, float wash) {
  p.x = abs(p.x);
  vec2 uv = vec2(dot(p, vec2(0.22, -0.125)), dot(p, vec2(0.035, 0.06)));
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  return wash < 0.01 ? 1.0 : mix(1.0, textureGrad(uGrass, uv, dx, dy).g / 0.149, min(wash * 1.5, 1.0));
}
`;

const LIGHT = /* glsl */ `
float wash = washAt(vGround), open = openAt(vGround, wash) * slopeLight(vSlope);
vec2 patchy = patchAt(vGround);
vec3 grass = grassAt(vGround) * meadowTint(patchy.x) * combAt(vGround, wash);
// Onde não há mais flor em pé, o lugar delas continua pintado, salpicado pelas pontas do capim.
vec2 bloom = max(vec2(2.0, -1.4) * (patchy.y - 0.5), 0.0) * smoothstep(0.11, 0.26, grass.g) * 0.45 * smoothstep(80.0, 140.0, uShip.z - vGround.y);
grass = mix(mix(grass, vec3(0.36, 0.035, 0.018), bloom.x), vec3(0.42, 0.42, 0.37), bloom.y);
vec3 outgoingLight = grass * (skyPart(open) + sunPart(open, vGround) * sun);
outgoingLight *= washTint(0.7 * wash) * farTint(uShip.z - vGround.y);
`;
