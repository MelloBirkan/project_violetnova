import { Color, Group, type Texture } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import { groundLight, groundPars, SHADOW, shoulder } from '../kit/ground';
import { Land } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { Mountains } from '../kit/mountains';
import { Scatter } from '../kit/scatter';
import { heightfield, PERIOD, placeRocks } from './heightfield';

const DUST = new Color(0x4c4d4f);
/** A luz que sai da poeira lisa. */
const FLAT = 0.1;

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

  constructor(private readonly tier: Tier, private readonly assets: Assets) {
    const field = heightfield(tier === 0 ? 512 : 1024);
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
          .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= baked * shoulder(reflectedLight.directDiffuse.g * relevo);`);
      },
    });
    this.scatter = new Scatter({ tier, assets, land: this.land, rocks: placeRocks(field), maps: this.maps, dust: DUST, rock: 0x606163, flat: FLAT, paint: moonMaterial });
    // Os maciços de Taurus-Littrow, do relevo da NASA, a 25 km. A encosta é um pouco mais clara do que o vale.
    this.mountains = new Mountains(tier, assets, new Color().setScalar(0.072));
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
  }

  update(f: Frame): void {
    this.land.update(f);
    this.scatter.update(f);
    this.mountains.update(f);
  }
}
