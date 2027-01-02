import { Color, Group, type Texture } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import { SHADOW, TOP } from '../kit/ground';
import { Land } from '../kit/land';
import { Scatter } from '../kit/scatter';
import type { Air } from '../kit/sky';
import { FIRE } from './fire';
import { PERIOD, placeRocks, relief } from './relief';

/** O pó ocre e o basalto: a parte da luz que cada um devolve. */
const DUST = new Color(0.43, 0.22, 0.063);
const ROCK = new Color(0.074, 0.055, 0.045);
/** A luz do céu em relação à do sol no chão liso. O mesmo SKY de scripts/venus-chao.py. */
const SKY = 0.5;

const vec3 = (c: Color) => `vec3(${c.toArray().map((v) => v.toFixed(4)).join(', ')})`;

const pars = (tier: Tier) => /* glsl */ `
uniform sampler2D uRelevo; uniform sampler2D uManchas; uniform sampler2D uLajes; uniform sampler2D uAltura; uniform sampler2D uLava;
${tier > 0 ? 'uniform sampler2D uPo; uniform sampler2D uBasalto;' : ''}
uniform float uTime;
${FIRE}
/** Onde o ladrilho das lajes troca de começo: a repetição some. Há sempre uma faixa de pó por cima da emenda (\`zone\`, em scripts/venus-chao.py). */
float zone(vec2 p) {
  vec2 w = p * ${((2 * Math.PI) / PERIOD).toFixed(7)};
  return p.y * ${(7 / PERIOD).toFixed(7)} + 0.5 * sin(2.0 * w.x + 1.1 * sin(3.0 * w.y)) + 0.28 * sin(5.0 * w.x + 1.7 * sin(2.0 * w.y));
}
vec2 tileStart(float i) { return fract(vec2(0.7548777, 0.5698403) * i); }
/** O miúdo, em ladrilhos de 8 m. No computador ele também troca de começo, de mancha em mancha. */
float grains(sampler2D map) {
  vec2 uv = vGround / 8.0;
  ${
    tier > 1
      ? /* glsl */ `
  float k = 3.0 * (sin(vGround.x * 0.027 + sin(vGround.y * 0.059) * 1.3) - sin(vGround.y * 0.031 + sin(vGround.x * 0.067) * 1.3)) + sin(vGround.x * 0.21 + vGround.y * 0.17);
  float i = floor(k);
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float a = textureGrad(map, uv + tileStart(i), dx, dy).r, b = textureGrad(map, uv + tileStart(i + 1.0), dx, dy).r;
  return mix(a, b, smoothstep(0.3, 0.7, k - i - 0.4 * (a - b))) * ${TOP.toFixed(1)};`
      : `return texture2D(map, uv).r * ${TOP.toFixed(1)};`
  }
}
`;

/** A luz assada do ponto em `baked`, a cor do chão em `soil` e o calor da rachadura em `heat`. */
const body = (tier: Tier) => /* glsl */ `
vec3 normal = normalize(mat3(viewMatrix) * vec3(-vSlope.x, 1.0, -vSlope.y));
vec3 nonPerturbedNormal = normal;
vec2 whole = vGround / ${PERIOD.toFixed(1)} + 0.5;
// Quanto pó cobre o lugar, quanta lava há embaixo e a mancha de cor.
vec3 spots = texture2D(uManchas, whole).rgb;
float relevo = texture2D(uRelevo, whole).r * ${TOP.toFixed(1)};
vec2 uv = vGround / ${tier ? '64.0' : '32.0'};
vec2 dx = dFdx(uv), dy = dFdy(uv);
uv += tileStart(floor(zone(vGround)));
float slab = textureGrad(uLajes, uv, dx, dy).r * ${TOP.toFixed(1)};
float high = textureGrad(uAltura, uv, dx, dy).r;
float heat = textureGrad(uLava, uv, dx, dy).r;
${tier > 0 ? 'float sand = grains(uPo), crust = grains(uBasalto);' : 'float sand = 1.0, crust = 1.0;'}
// O pó sobe como água: há sempre algum no fundo; depois enche as placas baixas, e por fim cobre tudo.
float level = max(1.3 * pow(spots.r, 1.85) - 0.12, 0.1);
float far = smoothstep(30.0, 170.0, vViewPosition.z);
float soft = max(mix(0.04, 0.4, far), fwidth(high));
float bare = smoothstep(level - soft, level + soft, high + 0.16 * (crust - 1.0) - 0.05 * (sand - 1.0));
// O pó encosta macio nas beiradas: a quina clara é só da pedra.
float fine = mix(mix(min(slab, 1.0), 1.0, 0.9 * smoothstep(0.3, 0.85, level)) * sand, slab * crust, bare);
float baked = relevo * fine;
// O pó vai do ocre claro ao pardo; a pedra, do cinza à ferrugem.
vec3 dusty = ${vec3(DUST)} * mix(vec3(0.5, 0.46, 0.55), vec3(0.98, 0.93, 0.85), smoothstep(0.2, 0.68, spots.b + 0.1 * (sand - 1.0)));
vec3 stony = ${vec3(ROCK)} * mix(vec3(0.85, 0.88, 0.92), vec3(1.5, 1.0, 0.7), smoothstep(0.45, 0.85, spots.b + 0.3 * (crust - 1.0)));
// Perto do pó a pedra também fica suja dele, primeiro nas covas.
stony = mix(stony, dusty, (0.3 - 0.3 * (crust - 1.0)) * (1.0 - smoothstep(0.0, 0.25, high - level)));
vec3 soil = mix(dusty, stony, bare);
// Onde há pouco pó, o que está na sombra das lajes é um buraco escuro.
soil *= 1.0 - 0.8 * (1.0 - smoothstep(0.12, 0.3, high)) * (1.0 - smoothstep(0.3, 0.85, slab)) * (1.0 - smoothstep(0.1, 0.45, level));
heat *= smoothstep(0.0, 0.5, spots.g) * (1.0 - smoothstep(0.25, 0.55, level)) * (0.94 + 0.06 * sin(uTime * 0.7 + vGround.x * 0.19 + vGround.y * 0.13));
// Placas de casca escura descem devagar pela lava.
float flow = ${tier > 0 ? `clamp(1.0 + 2.5 * (texture2D(uBasalto, vGround / 5.0 + uTime * vec2(0.02, 0.035)).r * ${TOP.toFixed(1)} - 1.0), 0.1, 1.25)` : '1.0'};
diffuseColor.rgb = soil;
${tier > 0 ? '' : 'ragged = vec2(0.007, -0.01) * (fine - 1.0);'}
`;

/** Na sombra assada quem clareia é o céu: o que se tira do sol é tirado de modo que as duas luzes juntas deem o que foi assado. */
const LIGHTS = /* glsl */ `#include <lights_fragment_begin>
{
  const float K = ${(SKY * 0.6).toFixed(3)};
  float lit = max(0.0, baked * (1.0 + K) - K);
  reflectedLight.directDiffuse *= lit / (1.0 + 0.18 * max(0.0, lit - 1.0));
  reflectedLight.indirectDiffuse *= 0.6 + 0.4 * min(baked, 1.5);
  totalEmissiveRadiance += fire(heat, soil, flow);
}`;

/** Chão de Vênus: lajes de basalto rachadas, pó ocre, morros de lava velha e pedras soltas. */
export class Ground implements Part {
  readonly root = new Group();
  readonly land: Land;
  private readonly scatter: Scatter;
  /** Segundos, para a lava pulsar e escorrer. */
  readonly time = { value: 0 };
  private readonly maps = Object.fromEntries(['uRelevo', 'uManchas', 'uLajes', 'uAltura', 'uLava', 'uPo', 'uBasalto'].map((k) => [k, { value: null as Texture | null }]));

  constructor(private readonly tier: Tier, private readonly assets: Assets, air: Air) {
    // Um ponto por metro: o passo da malha mais fina.
    const field = relief(PERIOD);
    this.land = new Land(tier, assets, field);
    this.land.mesh.material = air.material({
      blur: 0,
      key: `chao${tier}`,
      patch: (shader) => {
        Object.assign(shader.uniforms, this.maps, { uTime: this.time });
        this.land.shape(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${pars(tier)}`)
          .replace('#include <shadowmap_pars_fragment>', SHADOW(tier))
          .replace('#include <normal_fragment_begin>', body(tier))
          .replace('#include <lights_fragment_begin>', LIGHTS);
      },
    });
    this.scatter = new Scatter({
      tier,
      assets,
      land: this.land,
      // O aparelho fraco leva uma em cada quatro.
      rocks: placeRocks(field).filter((_, i) => tier > 0 || i % 4 === 0),
      maps: { uRelevo: this.maps.uRelevo, uGraos: this.maps.uBasalto },
      // Mais escuros que no chão: as faces viradas para o sol recebem o dobro da luz dele.
      dust: DUST.clone().multiplyScalar(0.55),
      rock: ROCK.clone().multiplyScalar(0.8),
      flat: 0.1,
      // Pedra baixa some no chão da pintura, como o chão. No céu, de longe ela viraria um papel claro.
      paint: (o) => air.material({ ...o, blur: 0 }),
      air: { air, shade: SKY / (1 + SKY) },
    });
    this.root.add(this.land.mesh, this.scatter.root);
  }

  async load(): Promise<void> {
    const { tier, maps } = this;
    const map = async (uniform: string, name: string, anisotropy = [2, 4, 8][tier]) => {
      maps[uniform].value = await this.assets.texture(`${name}-${tier}.webp`, { gray: true, repeat: true, anisotropy });
    };
    await Promise.all([
      map('uRelevo', 'relevo'),
      map('uLajes', 'lajes'),
      map('uAltura', 'altura'),
      map('uLava', 'lava'),
      tier && map('uPo', 'po'),
      tier && map('uBasalto', 'basalto'),
      this.assets.texture('manchas.webp', { repeat: true }).then((t) => (maps.uManchas.value = t)),
      this.scatter.load(),
    ]);
  }

  update(f: Frame): void {
    this.time.value = (this.time.value + f.dt) % 3600;
    this.land.update(f);
    this.scatter.update(f);
  }
}
