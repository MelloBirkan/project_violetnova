import { Color, Group, MeshBasicMaterial, type Mesh, type Texture } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import { groundLight, groundPars, SHADOW, shoulder } from '../kit/ground';
import { Land } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { Mountains } from '../kit/mountains';
import { Scatter } from '../kit/scatter';
import type { Paint } from '../types';
import { type Heightfield, PERIOD, placeRocks } from './heightfield';

/** Quanto o sol daqui é mais forte que o do jogo. O chão é mais escuro na mesma conta: só a nave ganha, e se solta dele. */
export const SUN = 1.6;
const DUST = new Color(0x464749).multiplyScalar(1 / SUN);
/** A luz que sai da poeira lisa. */
const FLAT = 0.084;
/** A luz que chega à sombra, devolvida pelo chão ao sol em volta e pela Terra: a sombra é escura, mas nela se lê o chão. */
export const REST = 0.4;
/**
 * Menor pedra de cada nível. Abaixo disso o grão pintado no chão dá conta, e a quebra de um portal cabe no teto de triângulos.
 * Sempre menor que `SMALL`: sem nenhuma pedra pequena, a conta do que desenhar dá em nada.
 */
export const LEAST = [0.62, 0.5, 0];
const rest = (relief: string) => `reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.96, 1.0, 1.06) * ${REST.toFixed(3)} * ${relief};`;
/** As pedras soltas recebem o mesmo resto de luz, mais embaixo do que em cima. */
const paint: Paint = ({ patch, ...options }) =>
  moonMaterial({
    ...options,
    patch: (shader) => {
      patch?.(shader);
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${rest('(0.4 + 0.6 * texture2D(uAtlas, vRock.xy).r)')}`);
    },
  });

/** Chão da Lua: crateras, morros e pedras soltas. */
export class Terrain implements Part {
  readonly root = new Group();
  private readonly land: Land;
  private readonly scatter: Scatter;
  private readonly mountains: Mountains;
  private readonly maps = {
    uRelevo: { value: null as Texture | null },
    uCrateras: { value: null as Texture | null },
    uCostura: { value: null as Texture | null },
    uGraos: { value: null as Texture | null },
  };

  constructor(private readonly tier: Tier, private readonly assets: Assets, field: Heightfield) {
    this.land = new Land(tier, assets, field);
    this.land.mesh.material = moonMaterial({
      color: DUST,
      key: `ground${tier}`,
      patch: (shader) => {
        Object.assign(shader.uniforms, this.maps);
        this.land.shape(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${groundPars(tier, PERIOD)}\n${shoulder(FLAT)}`)
          .replace('#include <shadowmap_pars_fragment>', SHADOW(tier))
          .replace('#include <normal_fragment_begin>', groundLight(tier, PERIOD))
          .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\nfloat open = min(reflectedLight.directDiffuse.g * ${(1 / FLAT).toFixed(3)}, 1.0);\nreflectedLight.directDiffuse *= baked * shoulder(reflectedLight.directDiffuse.g * relevo);`)
          // Fora da sombra dos portais, a parede da cratera que pega sol ilumina o lado escuro dela.
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${rest('(0.6 + 0.4 * min(fine, 1.6) + open * (1.0 - smoothstep(0.0, 0.5, baked)) * min(0.1 + 5.0 * fine, 0.7 + 0.5 * fine))')}`);
      },
    });
    this.scatter = new Scatter({ tier, assets, land: this.land, rocks: placeRocks(field).filter((rock) => rock.r >= LEAST[tier]), maps: this.maps, dust: DUST, rock: new Color(0x606163).multiplyScalar(0.92 / SUN), flat: FLAT, paint });
    // Os maciços de Taurus-Littrow, do relevo da NASA, a 25 km. A encosta é um pouco mais clara do que o vale.
    this.mountains = new Mountains(tier, assets, new Color().setScalar(0.06));
    this.root.add(this.land.mesh, this.scatter.root, this.mountains.mesh);
  }

  async load(): Promise<void> {
    const { tier, maps } = this;
    const map = async (uniform: { value: Texture | null }, name: string, anisotropy = [2, 4, 8][tier]) => {
      uniform.value = await this.assets.texture(`${name}.webp`, { gray: true, repeat: true, anisotropy });
    };
    await Promise.all([
      map(maps.uRelevo, `relevo-${tier}`),
      map(maps.uCrateras, `crateras-${tier}`),
      tier && map(maps.uCostura, 'costura', 1),
      tier && map(maps.uGraos, `graos-${tier}`),
      this.scatter.load(),
      this.mountains.load(),
    ]);
    // A sombra das pedras é uma mancha chapada: a cor dela tem que ser a do chão na sombra de um portal.
    this.scatter.root.traverse((o) => {
      const { material } = o as Mesh;
      if (material instanceof MeshBasicMaterial) material.color.copy(DUST).multiplyScalar(REST * 0.8);
    });
  }

  update(f: Frame): void {
    this.land.update(f);
    this.scatter.update(f);
    this.mountains.update(f);
  }
}
