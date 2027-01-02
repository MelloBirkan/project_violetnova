import { FrontSide, Vector3 } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Frame, Tier } from '../../render/types';
import { Arches } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { heightAt, type Relief } from '../kit/land';
import { moonMaterial } from '../kit/moon';
import { windowOf } from './window';

/** Portais de Mercúrio: matacões grandes e gastos, presos numa massa só, com pó claro nos patamares. */
export class MercuryArches extends Arches {
  /** `windowOf`, com as distâncias medidas da câmera: perto, longe e quanto desbota o que está no meio. */
  private readonly window: { value: Vector3 };

  constructor(tier: Tier, assets: Assets, field: Relief) {
    const window = { value: new Vector3() };
    super({
      tier,
      assets,
      ground: (x, z) => heightAt(field, x, z),
      gravity: physicsFor(worldOf('mercurio')).gravity,
      farShade: true,
      material: (patch) =>
        moonMaterial({
          vertexColors: true,
          shadowSide: FrontSide,
          key: `portal${tier}`,
          patch: (shader) => {
            shader.uniforms.uWindow = window;
            patch(shader);
          },
        }),
      skin: {
        // Da câmera à rocha vão de 5 a 30 m: o que se lê a essa distância são caroços de um palmo.
        grain: 4.6,
        // Matacão entra redondo no chão: a rampa das paredes da Lua viraria lasca entre um e outro.
        flare: 0,
        paint: /* glsl */ `
          // De perto, um ponto das manchas da folha cobre um palmo, e nas paredes que fogem de lado escorre num risco: ali quem pinta a pedra é
          // o ladrilho, e da folha fica quase só a luz.
          tone = mix(tone, 0.044, (0.68 - 0.68 * smoothstep(20.0, 70.0, vViewPosition.z)) * (1.0 - inner));
          tone *= mix(0.16 + 0.74 * m, 0.4 + 0.34 * m, dust);
          // Na sombra, a luz vem do chão aceso: o lado de baixo de cada caroço é o que clareia, e o relevo aparece ali também.
          // As costas da rocha, que só se veem rentes à câmera na passagem, olham para o chão ao sol adiante: no escuro, seriam um buraco na tela.
          rockBounce = mix(rockBounce, 0.9, smoothstep(0.35, -0.3, rockN.z)) * clamp(1.0 + 1.8 * g.y, 0.3, 2.0);
          // O sol bate quase de frente e achataria a pedra: a face que se afasta dele escurece mais depressa, e o volume aparece.
          sun *= mix(0.4, 1.3, smoothstep(0.1, 0.95, sun));
          // No pé, o pó do chão se junta nas dobras da pedra. Os caroços furam o pó, e a beira dele sobe e desce: liso, viraria uma faixa.
          float heap = 0.5 + 0.5 * sin(1.1 * vRockP.x + 2.2 * sin(0.53 * vRockP.x + 1.0) + 0.8 * vRockP.z);
          // Onde o chão afunda e a pedra aparece mais embaixo, ela volta a ser pedra.
          float foot = (1.0 - inner) * smoothstep(-1.3, -0.3, vRockY + 0.6 * (m - 0.5)) * (1.0 - smoothstep(-0.2, 0.35, vRockY - 0.5 * heap + 1.5 * (m - 0.45) - 0.5 * g.y));
          tone = mix(tone, 0.018 + 0.036 * m, foot);
          sun = mix(sun, 0.44 * smoothstep(0.0, 0.2, sun) * (0.7 + 0.6 * m), foot * 0.7);
          rockN = mix(rockN, vec3(0.0, 1.0, 0.0), foot * 0.45);
          diffuseColor.rgb = tone * mix(vColor.rgb * vec3(1.4, 1.41, 1.55), vec3(1.14, 0.9, 0.82), foot);
          // Os portais depois do próximo desbotam para o cinza-claro: o vão é sempre uma janela clara numa moldura escura.
          pale = (1.0 - vPieceSun.w) * step(uWindow.x, vViewPosition.z) * mix(uWindow.z, 1.0, step(uWindow.y, vViewPosition.z));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.104, 0.093, 0.089) * (0.55 + 6.0 * tone), 0.8 * pale);`,
        head: 'uniform vec3 uWindow; float pale;',
        shade: 'reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.46, 0.375, 0.325) * rockBounce, vec3(1.2, 1.13, 1.15) * (0.4 + 0.6 * rockBounce), 0.7 * pale);',
      },
    });
    this.window = window;
  }

  override update(f: Frame): void {
    super.update(f);
    const eye = f.camera.position.z;
    const { near, far, pale } = windowOf(f.gates, -f.ship.z);
    this.window.value.set(eye + near, eye + far, pale);
  }
}
