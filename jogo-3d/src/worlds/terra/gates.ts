import { FrontSide, MeshLambertMaterial } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { softSun } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import type { Skin } from '../kit/rock';
import type { Air } from '../kit/sky';
import { BEYOND, ivy } from './ivy';

/** Gravidade com que os blocos caem: a da Terra do jogo. */
export const GRAVITY = physicsFor(worldOf('terra')).gravity;

/** Calcário velho: a face escaneada de cada bloco, com a tinta dele, e musgo nos sulcos e no que olha para cima. */
const LIMESTONE: Skin = {
  // O par destes números está em COLS e ROWS, scripts/terra-portal.py.
  faces: [6, 5],
  paint: /* glsl */ `
    // O script não deixa nada mais escuro que isto: abaixo é chuvisco do JPEG em volta da sombra das folhas. Solto no ar, o
    // bloco recebe a luz do céu e do campo de todo lado.
    rockBounce = mix(max(rockBounce, 0.35), 0.9, vPieceSun.w);
    float grey = dot(face, vec3(0.3, 0.6, 0.1));
    // O terceiro plano da folha é a umidade, e ela aumenta perto do chão: primeiro escurece a pedra, depois vira musgo nos sulcos.
    // Manchas de metros, que escorrem e passam por cima de vários blocos: sem elas a muralha parece recém-lavada.
    float stain = sin(vRockP.x * 0.83 + 1.7 * sin(vRockP.y * 0.31 + 0.5)) * sin(vRockP.y * 0.37 + 1.9 * sin(vRockP.x * 0.57 + 2.0));
    float damp = inner > 0.5 ? 0.0 : sheet.b + 0.22 * stain + 0.5 * exp(-0.9 * max(0.0, vRockY));
    // A frente em volta do vão é a mais gasta e seca: a beirada clara diz de longe por onde passar.
    damp -= 0.45 * max(0.0, vRockN.z) * exp(-2.2 * length(max(abs(vRockP.xy) - vec2(5.2, 2.6), 0.0)));
    vec3 stone = face * vColor.rgb * mix(vec3(1.25, 1.14, 0.98), vec3(0.44, 0.405, 0.35), smoothstep(-0.15, 0.6, damp));
    float moss = smoothstep(0.5, 0.95, damp + (0.16 - grey) * 1.5);
    vec3 green = mix(vec3(0.022, 0.032, 0.01), vec3(0.075, 0.095, 0.026), clamp(grey * 4.0, 0.0, 1.0));
    diffuseColor.rgb = mix(mix(stone, green, moss), vec3(0.23, 0.205, 0.165), ${BEYOND});
  `,
  // Uma parede ao sol tem em volta o campo e a própria pedra, que devolvem mais luz do que a conta do céu dá.
  shade: 'reflectedLight.indirectDiffuse *= 3.6 * rockBounce;',
};

/** Os portais da Terra: muralhas de calcário em ruínas, tomadas pela hera. */
export class Ruins extends Arches {
  private readonly time: { value: number };

  constructor(tier: Tier, assets: Assets, ground: (x: number, z: number) => number, air: Air) {
    const uTime = { value: 0 };
    super({
      tier,
      assets,
      ground,
      gravity: GRAVITY,
      near: [30, 40, 50][tier],
      // A muralha só aparece quando a câmera passa por outra, no Fácil três à frente: mais longe ela seria, na janela da terceira, um
      // retângulo pálido no lugar do campo.
      gone: 280,
      // A sombra da torre mais alta, de uns 20 m, anda 29 para a frente.
      past: 30,
      // Pela janela de uma muralha se vê a seguinte, e pela dela, a outra; da quinta em diante é raro sobrar uma fresta.
      most: [3, 6, Infinity][tier],
      skin: LIMESTONE,
      material: (patch) => {
        const stone = new MeshLambertMaterial({ vertexColors: true, shadowSide: FrontSide });
        stone.onBeforeCompile = (shader) => {
          softSun(shader);
          patch(shader);
          air.apply(shader, 4);
        };
        stone.customProgramCacheKey = () => 'muralha';
        return stone;
      },
      leaves: async (uniforms) => ivy(tier, await assets.texture(`hera-${tier}.webp`, { color: true, anisotropy: [1, 2, 4][tier] }), { ...uniforms, uTime }, GRAVITY, air),
    });
    this.time = uTime;
  }

  override update(f: Frame): void {
    super.update(f);
    this.time.value = f.time;
  }
}
