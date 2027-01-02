import { FrontSide, type Material, type Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame } from '../../render/types';
import type { Gate } from '../../sim/gates';
import type { Look } from '../types';
import { Arches } from '../kit/arches';
import type { Weather } from '../kit/clouds';
import { RUINS } from '../kit/rock';
import { AMBER, PULSE } from './amber';
import { Mist } from './mist';
import { Shards } from './shards';

export interface AmberOptions {
  weather: Weather;
  gravity: number;
  /** Altura do mar de nuvens num ponto do mundo. */
  ground: (x: number, z: number) => number;
  /** O que há em volta para o cristal refletir. */
  mirror: Look['mirror'];
}

const vec = (v: readonly number[]) => `vec3(${v.map((x) => x.toFixed(5)).join(', ')})`;
const SUN = vec(SUN_DIR.toArray());

/** Portais de Saturno: rocha vulcânica parda com colunas de âmbar cravadas, acesas por dentro, e o pé na névoa. */
export class AmberGates extends Arches {
  private readonly mist: Mist;
  private readonly shards: Shards;

  constructor(private readonly site: AmberOptions) {
    const { weather, gravity, ground, mirror } = site;
    const { tier, assets, air } = weather;
    super({
      tier,
      assets,
      ground,
      gravity,
      gone: 400,
      material: (patch) => stone(site, patch),
      skin: {
        grain: 2.3,
        flare: 0,
        head: /* glsl */ `
          varying vec2 vFire;
          ${AMBER}
          // O que a face do cristal reflete: o mar, a faixa clara do horizonte, o alto do céu e o lado do sol.
          vec3 around(vec3 r) {
            vec3 sky = mix(${vec(mirror.horizon.toArray())}, ${vec(mirror.zenith.toArray())}, smoothstep(0.05, 0.7, r.y));
            return mix(${vec(mirror.ground.toArray())}, sky, smoothstep(-0.14, 0.06, r.y)) + vec3(2.6, 1.5, 0.62) * pow(max(dot(r, ${SUN}), 0.0), 5.0);
          }`,
        paint: /* glsl */ `
        // Os cristais têm zero no azul da tinta. Neles o canal B da folha é a luz que se vê lá dentro.
        if (vColor.b < 0.05) {
          vec3 eye = normalize(-vViewPosition * mat3(viewMatrix));
          // O olhar se dobra na face e alcança véus e bolhas a uns palmos de fundura, que deslizam quando a câmera passa.
          vec3 into = refract(eye, rockN, 0.65), a = abs(rockN);
          vec3 q = (vRockP + into * 0.5 / max(0.3, -dot(into, rockN))) * 0.62;
          float veil = texture2D(uGrain, a.z > max(a.x, a.y) ? q.xy : a.x > a.y ? q.zy : q.xz).b;
          // A face em que ele rachou mostra o miolo aceso.
          float lit = mix(sheet.b, 0.82, inner) * vFire.x * (0.62 + 0.76 * veil);
          lit += 0.3 * smoothstep(0.6, 0.82, veil) * lit;
          vec3 worn = normalize(rockN - g * 0.07);
          vec3 r = reflect(eye, worn);
          float shine = 0.06 + 0.94 * pow(1.0 - clamp(-dot(eye, worn), 0.0, 1.0), 5.0);
          totalEmissiveRadiance += mix(amber(min(lit, 1.0)) * vFire.y, around(r), shine) + vec3(15.0, 10.0, 5.0) * pow(max(dot(r, ${SUN}), 0.0), 500.0) * sun;
          // A pele riscada e um pouco leitosa pega um fio de sol.
          diffuseColor.rgb = vec3(0.018, 0.009, 0.005) * (0.5 + m);
        } else {
          // A face partida junta cantos de pedra e de cristal, e a tinta deles misturada daria verde: ela fica com a cor da pedra.
          diffuseColor.rgb = tone * (0.3 + 1.4 * m) * mix(vColor.rgb, vec3(0.62), inner) * vec3(0.98, 0.79, 0.67);
          // O clarão laranja do cristal na pedra em volta vem assado nos vértices. Na beira do triângulo ele pode passar um fio abaixo de zero.
          totalEmissiveRadiance += diffuseColor.rgb * vec3(19.0, 4.4, 0.45) * pow(max(dust, 1e-4), 1.9) * vFire.x * vFire.x * vFire.y;
        }
        // O pé se perde numa névoa de ouro, mais clara do lado do sol.
        float low = smoothstep(3.0, -0.2, vRockY + 2.2 * (m - 0.5) + 0.9 * sin(vRockP.x * 0.7 + vRockP.z) * sin(vRockP.x * 0.31));
        low *= low;
        diffuseColor.rgb *= 1.0 - low;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, mix(vec3(0.2, 0.105, 0.048), vec3(0.95, 0.48, 0.2), sun), low);`,
        // A névoa grossa leva um resto de luz até o fundo das frestas: elas ficam quase pretas, e não pretas de furo.
        shade: 'reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse + diffuseColor.rgb * vec3(1.35, 0.84, 0.54)) * max(vec3(rockBounce), vec3(0.3, 0.19, 0.125));',
      },
    });
    this.mist = new Mist(weather);
    this.shards = new Shards(tier, air, gravity);
  }

  override async load(): Promise<void> {
    await Promise.all([super.load(), this.mist.load()]);
    this.root.add(this.mist.mesh, this.shards.mesh);
  }

  override update(f: Frame): void {
    super.update(f);
    this.shards.update(f);
  }

  /** Raspão: saltam umas lascas. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    this.shards.graze(ship, side);
  }

  override shatter(gate: Gate, at: Vector3): void {
    super.shatter(gate, at);
    this.shards.burst(at, 110);
  }

  /** A nave bate na rocha, que fica de pé. */
  chip(at: Vector3): void {
    this.shards.burst(at, 30);
  }

  override reset(): void {
    super.reset();
    this.shards.reset();
  }

  protected override place(slot: Parameters<Arches['place']>[0], g: Gate): void {
    super.place(slot, g);
    this.mist.settle(g, slot.arch.id, this.site.ground);
  }
}

function stone({ weather: { tier, air, uniforms } }: AmberOptions, patch: (shader: WebGLProgramParametersWithUniforms) => void): Material {
  return air.material({
    vertexColors: true,
    shadowSide: FrontSide,
    key: `ambar${tier}`,
    patch: (shader) => {
      shader.uniforms.uTime = uniforms.uTime;
      patch(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform float uTime; varying vec2 vFire;\n${PULSE}`)
        .replace(
          'vPieceSun = breakUp(transformed);',
          /* glsl */ `// O que mal sai do mar afunda de vez: nenhuma ponta de pedra fica boiando na frente da névoa.
          transformed.y -= 0.9 * smoothstep(1.1, 0.0, above);
          vPieceSun = breakUp(transformed);
          // Calor que ainda resta e brilho: solto da pedra, o cristal esfria enquanto cai.
          float id = getIndirectIndex(gl_DrawID);
          vFire = vec2(1.0, pulse(id));
          for (int i = 0; i < ${RUINS}; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - id) < 0.5) vFire.x = exp(-uBreak[i].y * (0.45 + 0.5 * fract(piece.w * 7.0)));`,
        );
    },
  });
}
