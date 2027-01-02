import { FrontSide, type BatchedMesh, type Material, type Vector3, type WebGLProgramParametersWithUniforms } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import type { Look } from '../types';
import { Arches, SLOTS, type ArchesOptions } from '../kit/arches';
import { ROUND, TONES_GLSL, type CloudSea, type Weather } from '../kit/clouds';
import { RUINS } from '../kit/rock';
import { AMBER, PULSE } from './amber';
import { Mist, SWELL_GLSL } from './mist';
import { RING_SHADE } from './rings';
import { Shards } from './shards';

export interface AmberOptions {
  weather: Weather;
  /** O mar em que o pé dos portais some. */
  sea: CloudSea;
  gravity: number;
  /** Altura do mar de nuvens num ponto do mundo. */
  ground: (x: number, z: number) => number;
  /** Metros da câmera em que o ar já cobriu tudo. */
  gone: number;
  /** O que há em volta para o cristal refletir. */
  mirror: Look['mirror'];
}

/** Metros atrás da câmera em que uma ruína deixa de ser desenhada: os pedaços voam para a frente antes de cair. */
const LEFT: Record<Tier, number> = { 0: 12, 1: 60, 2: 45 };
/** Metros da câmera até onde vale a malha fina, e quantos portais à frente aparecem: cada maciço tapa os de trás. */
const FLYING: Record<Tier, Pick<ArchesOptions, 'near' | 'most'>> = { 0: { near: 56, most: 4 }, 1: { near: 120, most: 6 }, 2: { near: 150 } };
/** O mesmo enquanto há um portal aberto em pedaços, que pesa por dois. */
const BREAKING: typeof FLYING = { 0: { near: 12, most: 3 }, 1: FLYING[1], 2: { near: 50 } };

const vec = (v: readonly number[]) => `vec${v.length}(${v.map((x) => x.toFixed(6)).join(', ')})`;
const SUN = vec(SUN_DIR.toArray());

/** Portais de Saturno: rocha vulcânica parda com colunas de âmbar cravadas, acesas por dentro, e o pé na névoa. */
export class AmberGates extends Arches {
  private readonly mist: Mist;
  private readonly shards: Shards;
  /** Portais desfeitos que ainda se veem. */
  private readonly broken: Gate[] = [];
  /** As opções dadas a `Arches`, que as lê a cada quadro. */
  private readonly plan: ArchesOptions;

  constructor(private readonly site: AmberOptions) {
    const { weather, gravity, ground, gone, mirror } = site;
    const { tier, assets, air } = weather;
    const mist = new Mist(weather);
    const plan: ArchesOptions = {
      tier,
      assets,
      ground,
      gravity,
      gone,
      // A mais de 20 m, ou no mapa grosso do nível 0, a sombra da malha de longe é igual à da de perto.
      farShade: tier ? 20 : true,
      lean: true,
      ...FLYING[tier],
      material: (patch) => stone(site, mist, patch),
      skin: {
        grain: 2.3,
        flare: 0,
        head: /* glsl */ `
          varying vec2 vFire; varying vec3 vSea;
          ${AMBER}
          vec2 flat2(vec3 q, vec3 n) { vec3 a = abs(n); return a.z > max(a.x, a.y) ? q.xy : a.x > a.y ? q.zy : q.xz; }
          // O que a face do cristal reflete: o mar, a faixa clara do horizonte, o alto do céu e o lado do sol.
          vec3 around(vec3 r) {
            vec3 sky = mix(${vec(mirror.horizon.toArray())}, ${vec(mirror.zenith.toArray())}, smoothstep(0.05, 0.7, r.y));
            return mix(${vec(mirror.ground.toArray())}, sky, smoothstep(-0.14, 0.06, r.y)) + vec3(1.5, 0.85, 0.34) * pow(max(dot(r, ${SUN}), 0.0), 12.0);
          }`,
        // Cristal é liso: sem isto o ladrilho da pedra arrepia a luz que se vê dentro dele e risca a face.
        before: 'if (vColor.b < 0.05) g = vec3(0.0);',
        paint: /* glsl */ `
        // Os cristais têm zero no azul da tinta. Neles o canal B da folha é a luz que se vê lá dentro.
        if (vColor.b < 0.05) {
          vec3 eye = normalize(-vViewPosition * mat3(viewMatrix));
          float head = clamp(-dot(eye, rockN), 0.0, 1.0);
          // O olhar se dobra na face e segue até as paredes do fundo, que deslizam atrás dela quando a câmera passa. Mais perto, o
          // ladrilho da pedra, borrado, é o leite que há no âmbar.
          vec3 into = refract(eye, rockN, 0.65) / max(0.35, head);
          float veil = smoothstep(0.36, 0.64, textureLod(uGrain, flat2(vRockP + into * 0.25, rockN) * 0.34, ${tier ? '5.2' : '5.0'}).b);
          float back = walls((vRockP + into * 0.7) * 0.8);
          // A face em que ele rachou mostra o miolo aceso. O sol que entra clareia o corpo por dentro, mais onde ele é fino: na beirada,
          // que o olhar pega de raspão, e nas quinas chanfradas (o alfa da tinta).
          float edge = vColor.a, rim = 1.0 - head;
          float lit = mix(sheet.b * sheet.b, 0.5, inner) * vFire.x;
          lit = lit * (0.42 + 0.22 * veil + 0.75 * back * back) + 0.22 * back * (0.3 + 0.7 * light) + 0.2 * rim * rim * rim + edge * (0.1 + 0.26 * light);
          vec3 r = reflect(eye, rockN);
          // Âmbar não é vidro polido: de lado ele espelha só metade do céu, senão a face de cima vira papel branco.
          float shine = 0.03 + 0.05 * edge + 0.3 * pow(rim, 5.0);
          totalEmissiveRadiance += mix(amber(min(lit, 1.0)) * vFire.y, around(r), shine);
          // A pele, um pouco leitosa, pega um fio de sol.
          diffuseColor.rgb = vec3(0.012, 0.006, 0.003);
        } else {
          // A face partida junta cantos de pedra e de cristal, e a tinta deles misturada daria verde: ela fica com a cor da pedra.
          diffuseColor.rgb = tone * (0.3 + 1.4 * m) * mix(vColor.rgb, vec3(0.62), inner) * vec3(0.86, 0.67, 0.55);
          // O clarão laranja do cristal na pedra em volta vem assado nos vértices. Na beira do triângulo ele pode passar um fio abaixo de zero.
          totalEmissiveRadiance += diffuseColor.rgb * vec3(19.0, 4.4, 0.45) * pow(max(dust, 1e-4), 1.9) * vFire.x * vFire.x * vFire.y;
        }
        // O pé se desfaz na cor do próprio mar, com a sombra e a luz que ele tem ali.
        // A linha é torta, mas rente à onda não sobra pedra nenhuma: ali o mar a cortaria como faca.
        float low = smoothstep(2.9, 0.2, vRockY + (1.1 * (m - 0.5) + 0.9 * sin(vRockP.x * 0.7 + vRockP.z) * sin(vRockP.x * 0.31)) * smoothstep(0.0, 1.6, vRockY));
        low *= low;
        diffuseColor.rgb *= 1.0 - low;
        // O cristal é aceso demais para só se misturar: o contorno dele ainda brilharia dentro da névoa.
        totalEmissiveRadiance *= 1.0 - low;
        // Ali ela já é névoa: o ladrilho, grande e borrado, faz as manchas.
        float smoke = textureLod(uGrain, (vRockP.xy + vRockP.z * vec2(0.6, 0.2)) * vec2(0.07, 0.13), 4.0).b;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, vSea * mix(1.0, 0.7 + 0.9 * smoothstep(0.38, 0.62, smoke), smoothstep(0.0, 1.0, vRockY)), low);`,
        // A névoa grossa leva um resto de luz até o fundo das frestas, e mais perto do mar dourado, que é quase um segundo sol
        // por baixo: as cavas do pé ficam pardas, e não pretas de furo.
        shade: `{
          float glow = smoothstep(11.0, 1.0, vRockY);
          reflectedLight.indirectDiffuse = (reflectedLight.indirectDiffuse + diffuseColor.rgb * vec3(1.35, 0.84, 0.54)) * max(vec3(rockBounce), mix(vec3(0.3, 0.19, 0.125), vec3(0.66, 0.43, 0.27), glow));
        }`,
      },
    };
    super(plan);
    this.plan = plan;
    this.mist = mist;
    this.shards = new Shards(tier, air, gravity);
  }

  override async load(): Promise<void> {
    await Promise.all([super.load(), this.mist.load()]);
    this.root.add(this.mist.mesh, this.shards.mesh);
  }

  override update(f: Frame): void {
    const { tier } = this.site.weather;
    Object.assign(this.plan, (this.broken.length ? BREAKING : FLYING)[tier]);
    super.update(f);
    this.shards.update(f);
    // `Arches` deixa as ruínas à mostra até o lugar delas servir a outro portal. Aqui cada uma sai da conta quando fica para trás,
    // ou assim que outro portal se parte à frente: duas seguidas não se somam.
    while (this.broken.length && f.camera.position.z + this.broken[0].z < (this.broken.length > 1 ? 0 : -LEFT[tier]))
      (this.root.children[0] as BatchedMesh).setVisibleAt((this.broken.shift()!.index % SLOTS) * 3, false);
  }

  /** Raspão: saltam umas lascas. */
  graze(ship: Vector3, side: 'up' | 'down'): void {
    this.shards.graze(ship, side);
  }

  override shatter(gate: Gate, at: Vector3): void {
    super.shatter(gate, at);
    this.broken.push(gate);
    this.shards.burst(at, 110);
  }

  /** A nave bate na rocha, que fica de pé. */
  chip(at: Vector3): void {
    this.shards.burst(at, 30);
  }

  override reset(): void {
    super.reset();
    this.broken.length = 0;
    this.shards.reset();
  }

  protected override place(slot: Parameters<Arches['place']>[0], g: Gate): void {
    super.place(slot, g);
    this.mist.settle(g, slot.arch.id, this.site.ground);
  }
}

function stone({ weather: { tier, air, uniforms }, sea }: AmberOptions, mist: Mist, patch: (shader: WebGLProgramParametersWithUniforms) => void): Material {
  return air.material({
    vertexColors: true,
    shadowSide: FrontSide,
    key: `ambar${tier}`,
    patch: (shader) => {
      Object.assign(shader.uniforms, uniforms, sea.uniforms, mist.uniforms);
      patch(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nuniform sampler2D uDrawing, uBaked, uGloom; uniform vec4 uWide;\nvarying vec2 vFire; varying vec3 vSea;\n${TONES_GLSL}${SWELL_GLSL}${RING_SHADE}${PULSE}`)
        .replace(
          'vPieceSun = breakUp(transformed);',
          /* glsl */ `// O que mal sai do mar afunda de vez: nenhuma ponta de pedra fica boiando na frente da névoa. Longe da faixa de voo, as mais altas também.
          float aside = smoothstep(13.5, 17.5, abs(transformed.x));
          vec3 here = (batchingMatrix * vec4(transformed, 1.0)).xyz;
          vec2 spot = here.xz;
          float top = swell(spot), sink = (0.9 + 2.3 * aside) * smoothstep(1.1 + 2.9 * aside, 0.0, here.y - top);
          transformed.y -= sink;
          // Da onda de verdade, e não da rampa que o portal supõe: é na linha em que ela corta a rocha que o pé tem que acabar.
          vRockY = here.y - sink - top;
          // A cor do mar neste ponto, pela mesma conta de src/worlds/kit/clouds.ts, só que borrada.
          vec2 map = spot * ${vec(sea.options.size.map((s) => 1 / s))} + 0.5;
          float gloom = textureLod(uGloom, vec2(spot.x / 256.0 + 0.5, -spot.y / ${ROUND.toFixed(1)}), 0.0).r;
          vSea = cloud(
            clamp(textureLod(uDrawing, map, 4.0).r + mix(uWide.z, uWide.w, smoothstep(-45.0, 45.0, spot.x)), 0.0, 1.0),
            textureLod(uBaked, map, 3.0).r * (0.22 + 0.78 * gloom * seaShade(spot, 1.5))
          );
          vPieceSun = breakUp(transformed);
          // Calor que ainda resta e brilho: solto da pedra, o cristal esfria enquanto cai.
          float id = getIndirectIndex(gl_DrawID);
          vFire = vec2(1.0, pulse(id));
          for (int i = 0; i < ${RUINS}; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - id) < 0.5) {
            vFire.x = exp(-uBreak[i].y * (0.45 + 0.5 * fract(piece.w * 7.0)));
            // No nível 0 a ruína sai logo da conta: os últimos pedaços caem mais depressa, e nenhum some no ar.
            ${tier ? '' : 'float late = max(0.0, uBreak[i].y - 0.45); transformed.y -= 75.0 * late * late;'}
          }`,
        );
    },
  });
}
