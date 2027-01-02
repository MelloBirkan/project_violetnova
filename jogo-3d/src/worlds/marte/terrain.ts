import { Color, Group, type Texture } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import { SHADOW, TOP } from '../kit/ground';
import { Land } from '../kit/land';
import { OFFSET, PLANES } from '../kit/rock';
import { Scatter } from '../kit/scatter';
import type { Air } from '../kit/sky';
import { PERIOD, placeRocks, relief } from './relief';
import { blow, STREAKS, windUniforms } from './wind';

/** Metros em que a poeira do ar já cobriu tudo. */
export const GONE = 410;
/** A areia, a laje e o cascalho, na cor em que refletem a luz. A laje é quase tão clara quanto a areia que a cobre: o que as separa é a forma. */
export const SAND = new Color(0.37, 0.129, 0.068);
const SLAB = new Color(0.335, 0.139, 0.081);
const GRAVEL = new Color(0.27, 0.115, 0.072);
/** Metros que cada ladrilho cobre, e a altura das lajes que vale 1 no arquivo. Os mesmos de scripts/marte-chao.py. */
const TILE = { chao: 32, graos: 8 };
const TALL = 0.8;

/** O ladrilho num ponto: luz da areia, luz da laje e altura da laje, em metros. */
const CHAO = (at: string) => `((${PLANES} * texture2D(uChao, (${at}) / ${TILE.chao.toFixed(1)}).rgb + ${OFFSET}) * vec3(1.0, 1.0, ${TALL.toFixed(1)}))`;
/** Um passo do chão em direção ao sol, e quanto o raio de luz sobe nele. */
const RAY = (() => {
  const far = 0.26;
  const flat = far / Math.hypot(SUN_DIR.x, SUN_DIR.z);
  return { far, x: SUN_DIR.x * flat, z: SUN_DIR.z * flat, up: SUN_DIR.y * flat };
})();

const rgb = (c: Color) => `vec3(${c.toArray().map((v) => v.toFixed(4))})`;

/**
 * Dois chãos numa conta só. A laje e a areia têm cada uma a sua luz assada, e a altura decide quem aparece: a areia enche
 * primeiro as rachaduras e sobe até onde o mapa de manchas manda, lugar por lugar.
 */
const light = (tier: Tier) => /* glsl */ `
vec3 normal = normalize(mat3(viewMatrix) * vec3(-vSlope.x, 1.0, -vSlope.y));
vec3 nonPerturbedNormal = normal;
vec2 whole = vGround / ${PERIOD.toFixed(1)} + 0.5;
float relevo = texture2D(uRelevo, whole).r * ${TOP.toFixed(1)};
vec3 spots = texture2D(uManchas, whole).rgb;
vec3 tile = ${CHAO('vGround')};
float grain = ${tier > 0 ? `texture2D(uGraos, vGround / ${TILE.graos.toFixed(1)}).r * ${TOP.toFixed(1)}` : '1.0'};
// Até onde a areia sobe, e quantos metros a rocha passa dela.
float sand = mix(0.72, 0.08, spots.r) - 0.03 * (grain - 1.0);
float bare = tile.b - sand;
float slab = smoothstep(-0.02, 0.05, bare);
float stony = smoothstep(0.54, 0.32, spots.b) * (1.0 - slab);
float rock = tile.g * ${TOP.toFixed(1)};
// Rente à laje, a areia ainda está na sombra dela.
float fine = mix(mix(1.0, tile.r * ${TOP.toFixed(1)}, spots.g) * mix(1.0, min(1.0, rock), smoothstep(-0.16, 0.0, bare)), rock, slab);
${tier > 0 ? `// A beirada alta de uma laje faz sombra na areia: ${RAY.far} m na direção do sol, a rocha passa do raio de luz?
fine = mix(fine, 0.17, (1.0 - slab) * smoothstep(0.0, 0.06, ${CHAO(`vGround + vec2(${RAY.x.toFixed(4)}, ${RAY.z.toFixed(4)})`)}.b - max(sand, tile.b) - ${RAY.up.toFixed(4)}));` : ''}
fine *= mix(1.0, grain, 0.7 + 0.5 * stony);
`;

/** Na luz assada o céu já vem somado: o que passa dele é sol. */
const SPLIT = /* glsl */ `
reflectedLight.directDiffuse *= max(0.0, 1.17 * relevo * fine - 0.17);
reflectedLight.indirectDiffuse *= (0.35 + 0.65 * min(1.0, relevo)) * min(1.2, 0.3 + 0.7 * fine);
`;

/** Chão de Marte: areia com ondinhas de vento, lajes rachadas, degraus de rocha e pedras escuras. */
export class Terrain implements Part {
  readonly root = new Group();
  readonly land: Land;
  private readonly scatter: Scatter;
  private readonly wind = windUniforms();
  readonly maps = {
    uRelevo: { value: null as Texture | null },
    uManchas: { value: null as Texture | null },
    uChao: { value: null as Texture | null },
    uGraos: { value: null as Texture | null },
  };

  constructor(private readonly tier: Tier, private readonly assets: Assets, air: Air) {
    this.land = new Land(tier, assets, relief(tier === 0 ? 512 : 1024));
    this.land.mesh.material = air.material({
      blur: 0,
      key: `chao${tier}`,
      patch: (shader) => {
        Object.assign(shader.uniforms, this.maps, this.wind);
        this.land.shape(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform sampler2D uRelevo; uniform sampler2D uManchas; uniform sampler2D uChao; uniform sampler2D uGraos;
${tier > 0 ? STREAKS : ''}`)
          .replace('#include <shadowmap_pars_fragment>', SHADOW(tier))
          .replace('#include <color_fragment>', '')
          .replace(
            '#include <normal_fragment_begin>',
            `${light(tier)}
            diffuseColor.rgb = mix(mix(${rgb(SAND)}, ${rgb(GRAVEL)}, stony), ${rgb(SLAB)}, slab) * (0.75 + 0.5 * spots.b);
            ${tier > 0 ? `float flying = streaks(vGround); fine = mix(fine, 1.1, 0.25 * flying); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.2, 0.11), 0.25 * flying);` : 'ragged = vec2(0.007, -0.01) * (fine - 1.0);'}`,
          )
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SPLIT}`);
      },
    });
    this.scatter = new Scatter({
      tier,
      assets,
      land: this.land,
      rocks: placeRocks(),
      maps: this.maps,
      dust: SAND,
      rock: new Color(0.112, 0.067, 0.052),
      flat: 0.14,
      // De longe a pedra se desfaz no chão pintado, como a areia em volta: com a cor do céu, ficaria um ponto branco.
      paint: (o) => air.material({ ...o, blur: 0 }),
      // Direto na tela a sombra multiplica a cor já comprimida, e cinza ficaria esverdeada sobre o chão vermelho.
      air: { air, shade: 0.24, tint: tier < 2 ? new Color(0.17, 0.1, 0.085) : undefined },
    });
    this.root.add(this.land.mesh, this.scatter.root);
  }

  async load(): Promise<void> {
    const { tier, maps, assets } = this;
    const anisotropy = [2, 4, 8][tier];
    const map = async (uniform: { value: Texture | null }, file: string, gray = false) => {
      uniform.value = await assets.texture(file, { gray, repeat: true, anisotropy });
    };
    await Promise.all([
      map(maps.uRelevo, `relevo-${tier}.webp`, true),
      map(maps.uManchas, `manchas-${Math.min(tier, 1)}.webp`),
      map(maps.uChao, `chao-${tier}.jpg`),
      tier && map(maps.uGraos, `graos-${tier}.webp`, true),
      this.scatter.load(),
    ]);
  }

  update(f: Frame): void {
    blow(this.wind, f.time);
    this.land.update(f);
    this.scatter.update(f);
  }
}
