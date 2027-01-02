import { Color, Group, type Texture } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Part, Tier } from '../../render/types';
import type { Assets } from '../kit/assets';
import { groundLight, groundPars, SHADOW, shoulder } from '../kit/ground';
import { Land } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { Mountains } from '../kit/mountains';
import { Scatter } from '../kit/scatter';
import { placeRocks } from '../lua/heightfield';
import { type Field, PERIOD } from './heightfield';

/** O pó no meio do caminho entre o pardo e o claro. */
const DUST = new Color(0.0400, 0.0315, 0.0288);
/** A luz que sai do pó liso. */
const FLAT = 0.055;

/**
 * Do pardo queimado ao cinza-claro dos raios, e o fundo das cavidades, quase branco, com um fio de tom frio. O azul forte das
 * fotos da MESSENGER é cor realçada: a olho nu elas são só manchas claras.
 */
const PAINT = /* glsl */ `
float tinta = texture2D(uCor, vGround / ${PERIOD.toFixed(1)} + 0.5).r;
float mancha = tinta + 0.16 * (fine - 1.0);
float claro = smoothstep(0.58, 0.84, mancha);
// Buraco pequeno fica pardo, não preto: a parede acesa clareia a outra. O fundo das cavidades é novo e não deu tempo de ganhar crateras.
// A beira da sombra se parte em grãos, para não sair borrada.
baked = relevo * mix(0.14 + 0.86 * fine, 0.3 + 0.7 * fine, claro) * mix(0.5, 1.0, smoothstep(0.2, 0.42, relevo * (0.2 + 0.8 * fine)));
diffuseColor.rgb = mix(
  mix(vec3(0.0300, 0.0228, 0.0205), vec3(0.082, 0.0725, 0.0695), smoothstep(0.17, 0.5, tinta)),
  mix(vec3(0.098, 0.101, 0.108), vec3(0.205, 0.212, 0.226), smoothstep(0.72, 1.0, mancha)), claro);
`;

/**
 * Sem ar, na sombra só chega o que o chão e as rochas acesas em volta devolvem: uns 5% do sol, o bastante para o relevo não sumir.
 * A conta puxa o pardo para perto do claro, que já está claro o bastante, e as covas ficam mais escuras, como ao sol.
 */
const BOUNCE = 'reflectedLight.indirectDiffuse += (diffuseColor.rgb + 0.02) * vec3(0.31, 0.275, 0.262) * (0.12 + 0.88 * min(fine, 1.8));';

/** Chão de Mercúrio: crateras grandes em degraus, raios claros, cavidades quase brancas e, no horizonte, a borda de uma cratera gigante. */
export class Terrain implements Part {
  readonly root = new Group();
  private readonly land: Land;
  private readonly scatter: Scatter;
  private readonly rim: Mountains;
  private readonly maps = {
    uRelevo: { value: null as Texture | null },
    uCrateras: { value: null as Texture | null },
    uCostura: { value: null as Texture | null },
    uGraos: { value: null as Texture | null },
    uCor: { value: null as Texture | null },
  };

  constructor(private readonly tier: Tier, private readonly assets: Assets, field: Field) {
    this.land = new Land(tier, assets, field);
    this.land.mesh.material = moonMaterial({
      key: `ground${tier}`,
      patch: (shader) => {
        Object.assign(shader.uniforms, this.maps);
        this.land.shape(shader);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform sampler2D uCor;\n${groundPars(tier, PERIOD)}\n${shoulder(FLAT)}`)
          .replace('#include <shadowmap_pars_fragment>', SHADOW(tier))
          .replace('#include <normal_fragment_begin>', `${groundLight(tier, PERIOD)}\n${PAINT}`)
          .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\nreflectedLight.directDiffuse *= baked * shoulder(reflectedLight.directDiffuse.g * relevo);\n${BOUNCE}`);
      },
    });
    // Só em volta das crateras mais novas as pedras ainda não viraram pó. As de fundo claro ficam limpas.
    // Na ladeira que foge do sol, e na beira dela, a sombra de uma pedra viraria um risco comprido: ali não há nenhuma.
    const rocks = placeRocks({ ...field, craters: field.craters.filter((c) => c.fresh > [0.85, 0.7, 0.66][tier]) }).filter(
      ({ x, z }) => [1, 3, 9].every((d) => this.land.height(x, z) - this.land.height(x - SUN_DIR.x * d, z - SUN_DIR.z * d) < 0.16 * d),
    );
    this.scatter = new Scatter({ tier, assets, land: this.land, rocks, maps: this.maps, dust: DUST, rock: new Color(0.046, 0.0378, 0.034), flat: FLAT, paint: moonMaterial });
    this.rim = new Mountains(tier, assets, new Color(0.097, 0.088, 0.085));
    this.root.add(this.land.mesh, this.scatter.root, this.rim.mesh);
  }

  async load(): Promise<void> {
    const { tier, maps } = this;
    const map = async (uniform: { value: Texture | null }, name: string, anisotropy = [2, 4, 8][tier]) => {
      uniform.value = await this.assets.texture(`${name}.webp`, { gray: true, repeat: true, anisotropy });
    };
    await Promise.all([
      map(maps.uRelevo, `relevo-${tier}`),
      map(maps.uCor, `cor-${tier}`),
      map(maps.uCrateras, `crateras-${tier}`),
      tier && map(maps.uCostura, 'costura', 1),
      tier && map(maps.uGraos, `graos-${tier}`),
      this.scatter.load(),
      this.rim.load(),
    ]);
  }

  update(f: Frame): void {
    this.land.update(f);
    this.scatter.update(f);
    this.rim.update(f);
  }
}
