import { Color, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshDepthMaterial, PlaneGeometry, ShaderMaterial, Vector3, type Material, type WebGLProgramParametersWithUniforms } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import { Arches, SLOTS } from '../kit/arches';
import type { Assets } from '../kit/assets';
import { RUINS, type RockUniforms } from '../kit/rock';
import { AIR_GLSL, type Air } from '../kit/sky';

/** Lado, em metros, do ladrilho da miudeza. O mesmo número de scripts/jupiter-portal.py. */
const TILE = 2.2;
/** Claridade máxima que a folha guarda e a curva com que ela é guardada. Os mesmos números de scripts/jupiter-portal.py. */
const BRIGHT = 3.4;
const CURVE = 2.4;
/** Fundura, em metros, do preto e do branco do relevo, e a maior curva, em 1/m, que um vértice guarda. Também de lá. */
const DEPTHS = [-0.05, 0.4];
const BEND = 3.3;
/** Metros atrás da câmera em que nem a sombra de uma torre, de uns 27 m de altura, chega à tela. */
const PAST = 45;
/** Segundos que uma torre leva para se desmanchar. */
const FADE = 1.5;
/** Tufos de névoa por torre, por nível de qualidade: ao pé dela, em volta do vão, no alto, e os que saem quando ela se desmancha. */
const TUFTS: Record<Tier, number> = { 0: 5, 1: 8, 2: 10 };
const VEIL: Record<Tier, number> = { 0: 6, 1: 12, 2: 16 };
const CREST: Record<Tier, number> = { 0: 4, 1: 7, 2: 8 };
const SPLASH = 14;

const SUN = `vec3(${SUN_DIR.toArray().map((n) => n.toFixed(5)).join(', ')})`;

/** A cor sai da claridade: a sombra puxa para o castanho e a luz cheia para o amarelo, como no quadro-alvo. */
const AMBER = /* glsl */ `
vec3 amber(float l) {
  float k = smoothstep(0.12, 0.36, l), q = smoothstep(0.6, 1.8, l);
  return l * vec3(1.0, 0.405 - 0.062 * k - 0.04 * q, 0.178 - 0.092 * k - 0.014 * q);
}`;

/** 1 na borda do vão, no caminho da nave: ali a nuvem não se desfaz nem se mexe. */
const LANE = /* glsl */ `
float lane(vec3 p) {
  return (1.0 - smoothstep(2.6, 3.8, abs(p.x))) * (1.0 - smoothstep(0.4, 1.2, abs(abs(p.y) - 2.66)));
}`;

/** `vHit`: segundos desde o golpe (negativo = torre inteira) e onde ele foi, nas medidas da torre. */
const HIT_VERTEX = /* glsl */ `
#define RUINS ${RUINS}
uniform vec4 uBreak[RUINS]; uniform vec3 uBlow[RUINS];
varying vec4 vHit;
void melt(inout vec3 p) {
  vHit = vec4(-1.0, 0.0, 0.0, 0.0);
  float id = getIndirectIndex(gl_DrawID);
  for (int i = 0; i < RUINS; i++) if (uBreak[i].y >= 0.0 && abs(uBreak[i].x - id) < 0.5) vHit = vec4(uBreak[i].y, uBlow[i]);
  if (vHit.x < 0.0) return;
  // O golpe empurra a nuvem para longe dele, e o vento leva o que sobra, cada farrapo no seu passo.
  vec3 away = p - vHit.yzw;
  float near = exp(-length(away) / 5.0), t = vHit.x;
  float luck = 0.5 + 0.5 * sin(p.x * 1.3 + 2.0 * sin(p.y * 0.9)) * sin(p.y * 1.1 + 1.7);
  p += normalize(away + 0.001) * (1.0 - exp(-7.0 * t)) * (2.6 * near + 0.5) + vec3(1.0, 0.5, -0.7) * t * t * (0.8 + 0.6 * luck);
}`;

/** Quanto ainda há de nuvem num ponto, de 1 a 0: o rombo que se abre no caminho da nave e os farrapos que somem. */
const HIT_FRAGMENT = /* glsl */ `
varying vec4 vHit;
float left(vec3 p) {
  if (vHit.x < 0.0) return 1.0;
  float shred = clamp(1.8 * textureLod(uFlake, (p.xy + p.z * vec2(0.7, 0.45)) * 0.11 + 0.3, 1.0).r - 0.4, 0.0, 1.0);
  float hole = length((p.xy - vHit.yz) * vec2(0.85, 1.0)) - 3.6 * (1.0 - exp(-14.0 * vHit.x)) - 2.0 * vHit.x + 1.6 * (shred - 0.5);
  return min(hole * 0.9, 1.3 * (shred + 0.7 - 1.9 * vHit.x / ${FADE.toFixed(1)}));
}`;

export interface TowersOptions {
  tier: Tier;
  assets: Assets;
  air: Air;
  /** Altura do mar de nuvens num ponto do mundo. */
  ground: (x: number, z: number) => number;
  /** Cor da névoa do mar em plena luz. */
  mist: Color;
}

type Clock = { value: number };

/**
 * As torres de nuvem de Júpiter: cúmulos com uma janela. O corpo é uma casca com a luz de dentro da nuvem já pintada; a
 * beirada se desfaz e ferve no shader, e tufos de névoa a ligam ao mar.
 */
export class Towers extends Arches {
  private readonly time: Clock = { value: 0 };
  private readonly mist: Mist;

  constructor(private readonly site: TowersOptions) {
    const time = { value: 0 };
    const { x: clear, y: pace } = site.air.uniforms.uAir.value;
    super({ ...site, gone: clear + 1 / pace, past: PAST, farShade: true, body: (ruins) => cloud(site, { ...ruins, uTime: time }) });
    this.time = time;
    this.mist = new Mist(site, time);
  }

  override async load(): Promise<void> {
    await Promise.all([super.load(), this.mist.load()]);
    this.root.add(this.mist.mesh);
  }

  override update(f: Frame): void {
    this.time.value = f.time;
    super.update(f);
  }

  override shatter(gate: Gate, at: Vector3): void {
    super.shatter(gate, at);
    this.mist.splash(gate, at);
  }

  override reset(): void {
    super.reset();
    this.mist.reset();
  }

  protected override place(slot: Parameters<Arches['place']>[0], g: Gate): void {
    super.place(slot, g);
    this.mist.settle(g, this.site.ground, slot.arch.shape!.top);
  }
}

/** O corpo: o material da tela e o do mapa de sombra. */
async function cloud({ tier, assets, air }: TowersOptions, uniforms: RockUniforms & { uTime: Clock }): Promise<[Material, Material]> {
  const [sheet, relief, flake] = await Promise.all([
    assets.texture(`portal-luz-${tier}.webp`, { gray: true, anisotropy: [2, 4, 8][tier] }),
    assets.texture(`portal-relevo-${tier}.webp`, { gray: true }),
    assets.texture('portal-floco.webp', { gray: true, repeat: true, anisotropy: 2 }),
  ]);
  const maps = { uSheet: { value: sheet }, uRelief: { value: relief }, uFlake: { value: flake } };
  const material = air.material({
    vertexColors: true,
    alphaToCoverage: tier > 0,
    // A casca é aberta atrás: a sombra sai dos dois lados dela.
    shadowSide: DoubleSide,
    key: `torre|${tier}`,
    patch: (shader) => {
      Object.assign(shader.uniforms, uniforms, maps);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\nattribute vec2 sheetUv; uniform float uTime;\nvarying vec3 vP; varying vec3 vN; varying vec4 vSheet;\n${LANE}`)
        .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${HIT_VERTEX}`)
        .replace('#include <color_vertex>', 'vColor = color; vec4 place = getBatchingColor(getIndirectIndex(gl_DrawID));')
        .replace(
          '#include <begin_vertex>',
          /* glsl */ `#include <begin_vertex>
          float flip = step(1.5, sheetUv.x);
          // A metade de baixo da folha é a torre espelhada, com o sol do outro lado. Depois: metros acima do mar e o tom da torre.
          vSheet = vec4(sheetUv.x - 2.0 * flip, (sheetUv.y + flip) * 0.5, position.y + place.y, place.x);
          vP = position; vN = normal;
          // A nuvem ferve devagar.
          float boil = sin(uTime * 0.8 + dot(position, vec3(1.7, 1.1, 0.9))) + sin(uTime * 0.55 + dot(position, vec3(-0.9, 1.6, 1.3)));
          transformed += normal * 0.05 * boil * (1.0 - lane(position));
          // A luz lisa, sem os recortes da folha: a da torre ou a da espelhada.
          vColor.r = mix(color.r, color.g, flip);
          melt(transformed);`,
        )
        // A sombra da própria torre já está na folha: procura a dos outros mais perto do sol, fora dela.
        .replace('#include <shadowmap_vertex>', `worldPosition.xyz += ${SUN} * max(0.0, (9.0 - position.z) / ${SUN_DIR.z.toFixed(5)});\n#include <shadowmap_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          /* glsl */ `#include <common>
          varying vec3 vP; varying vec3 vN; varying vec4 vSheet;
          uniform sampler2D uSheet; uniform sampler2D uRelief; uniform sampler2D uFlake; uniform float uTime;
          ${AMBER}
          ${LANE}
          ${HIT_FRAGMENT}`,
        )
        .replace('#include <color_fragment>', '')
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
          vec3 facing = normalize(vN);
          float face = dot(facing, normalize(vViewPosition) * mat3(viewMatrix));
          // A miudeza que a folha não alcança, de frente, de cima ou de lado. O ladrilho tem o sol no canto de cima, à
          // esquerda; na torre espelhada ele vem do outro lado.
          float mirror = step(0.5, vSheet.y);
          vec3 at = vec3(vP.x * (1.0 - 2.0 * mirror), vP.y - uTime * 0.018, vP.z) / ${TILE}, turn = abs(facing);
          // Rente à câmera a miudeza embaça.
          float blur = 2.5 - 1.5 * smoothstep(4.0, 12.0, vViewPosition.z);
          vec3 px = dFdx(at) * blur, py = dFdy(at) * blur;
          float flake = turn.x > max(turn.y, turn.z) ? textureGrad(uFlake, vec2(-at.z, at.y), vec2(-px.z, px.y), vec2(-py.z, py.y)).r
            : turn.y > turn.z ? textureGrad(uFlake, at.xz, px.xz, py.xz).r
            : textureGrad(uFlake, at.xy, px.xy, py.xy).r;
          // A casca passa um palmo acima da nuvem. Perto da beirada de uma bolota, o olhar passa por cima do que está mais
          // fundo do que a distância até essa beirada, e o contorno que sobra é o das bolotas miúdas.
          float deep = ${DEPTHS[0]} + ${DEPTHS[1] - DEPTHS[0]} * texture2D(uRelief, vec2(vSheet.x, vSheet.y * 2.0 - mirror)).r;
          // A malha corta a curva da bolota reto: o que sobra de lado entre um vértice e outro não conta como de frente.
          float bend = max(${BEND} * vColor.b, 0.01), past = face - min(0.5, ${[0.6, 0.4, 0.28][tier]} * bend);
          float edge = sign(past) * (1.0 - sqrt(max(0.0, 1.0 - past * past))) / bend;
          // Ao longe o contorno é nítido. De perto a nuvem fica rala até sumir, em vez de acabar num recorte.
          float thin = 1.0 - smoothstep(12.0, 30.0, vViewPosition.z);
          float rim = max(edge, (1.0 + thin) * smoothstep(0.35, 0.8, past)) - deep - 0.3 * (0.8 - flake) * (1.0 - lane(vP));
          // Na malha de longe, o relevo só diz onde há nuvem e onde não há.
          if (abs(vColor.b * 255.0 - 1.0) < 0.5) rim = ${((DEPTHS[0] + DEPTHS[1]) / 2).toFixed(3)} - deep;
          float cover = rim / mix(clamp(2.0 * fwidth(rim), 0.17, 0.35), 0.7, thin) + 0.5 * (1.0 - thin);
          // O pé se desfaz no mar, e a casca, onde ela acaba e, de perto, também onde faz contorno.
          float whole = mix(min(1.0, 1.5 * vColor.a), max(0.0, 2.0 * vColor.a - 1.0), thin);
          cover = min(cover, min((vSheet.z + 1.2 - 2.4 * flake) * 1.2, mix(4.0, 1.4, thin) * (2.0 * whole - flake)));
          cover = min(cover, left(vP));
          // A que se desmancha some primeiro na cara da câmera, onde mostraria os triângulos.
          if (vHit.x >= 0.0) {
            thin = 1.0;
            cover = min(cover, 0.1 * vViewPosition.z - 0.8);
          }
          // Um pontilhado fino, que o olho junta, faz os meios-tons que faltam entre uma amostra e outra.
          cover += ${tier > 0 ? '0.25' : '1.0'} * thin * (fract(52.983 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5);
          ${tier > 0 ? 'if (cover < 0.05) discard;' : 'if (cover < 0.5) discard;'}
          diffuseColor.a = min(cover, 1.0);
          // Só para o three.js calcular a sombra que vem de fora: de frente para o sol e branco.
          diffuseColor.rgb = vec3(1.0);
          normal = mat3(viewMatrix) * ${SUN};`,
        )
        .replace(
          '#include <lights_fragment_end>',
          /* glsl */ `#include <lights_fragment_end>
          float shade = reflectedLight.directDiffuse.g / (directionalLights[0].color.g * RECIPROCAL_PI);
          // De perto, o que a folha tem a mais ou a menos que a luz lisa é contido: ali os recortes dela apareceriam.
          float detail = texture2D(uSheet, vSheet.xy).r - vColor.r, most = clamp(0.012 * vViewPosition.z - 0.06, 0.05, 0.4);
          float light = ${BRIGHT.toFixed(1)} * pow(vColor.r + detail / sqrt(1.0 + detail * detail / (most * most)), ${CURVE.toFixed(1)}) * vSheet.w;
          // A sombra que vem de fora é rala: dentro da nuvem a luz se espalha por baixo dela.
          light *= 0.55 + 0.45 * shade;
          // O lado da torre que dá as costas ao sol é mais fundo. Numa que se desmancha a luz atravessa tudo.
          light *= clamp(1.0 + 0.03 * dot(vP.xy, ${SUN}.xy * vec2(1.0 - 2.0 * mirror, 1.0)), 0.6, 1.15);
          light = mix(light, 0.5 * light + 0.45, smoothstep(0.0, 0.25, vHit.x));
          // Na beirada que se desfaz há menos nuvem: ao longe ela fica mais escura e mais quente antes de sumir; de perto é
          // névoa com a luz atravessando. Rente à câmera o ar todo já é essa névoa, e as frestas perdem o fundo.
          float bare = 1.0 - min(cover, 1.0);
          light *= (0.65 + 0.7 * flake) * (1.0 - 0.5 * bare * (1.0 - thin));
          reflectedLight.directDiffuse = mix(amber(light), vec3(1.1, 0.5, 0.17) * vSheet.w, max(0.42 * (1.0 - smoothstep(3.0, 21.0, vViewPosition.z)), 0.7 * bare * thin));
          reflectedLight.indirectDiffuse = vec3(0.0);`,
        );
    },
  });

  const shadow = new MeshDepthMaterial();
  shadow.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms, maps);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP;')
      .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${HIT_VERTEX}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;\nmelt(transformed);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vP; uniform sampler2D uFlake;\n${HIT_FRAGMENT}`)
      .replace('#include <map_fragment>', 'if (left(vP) < 0.5) discard;');
  };
  shadow.customProgramCacheKey = () => 'torre-sombra';
  return [material, shadow];
}

/** Tufos de névoa: ao pé de cada torre, em volta do vão quando a câmera passa, e voando de uma que se desmancha. Um desenho só. */
class Mist {
  readonly mesh: InstancedMesh<PlaneGeometry, ShaderMaterial>;
  private readonly foot: number;
  private readonly veil: number;
  private readonly crest: number;
  /** Por tufo: desenho (0 a 3), quando nasceu (0 = não some, -1 = só de perto), claridade, e a altura do mar ali. */
  private readonly card: InstancedBufferAttribute;
  private readonly matrix = new Matrix4();
  private readonly free: number;
  private turn = 0;

  constructor({ tier, assets, air, mist }: TowersOptions, private readonly time: Clock) {
    this.foot = TUFTS[tier];
    this.veil = VEIL[tier];
    this.crest = CREST[tier];
    this.free = SLOTS * (this.foot + this.veil + this.crest);
    const count = this.free + RUINS * SPLASH;
    this.card = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const geometry = new PlaneGeometry();
    geometry.setAttribute('card', this.card);
    this.load = async () => {
      this.mesh.material.uniforms.uTuft.value = await assets.texture('portal-nevoa.webp');
    };
    this.mesh = new InstancedMesh(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...air.uniforms, uTuft: { value: null }, uTime: time, uColor: { value: mist } },
        vertexShader: /* glsl */ `
        attribute vec4 card;
        uniform float uTime;
        varying vec2 vUv; varying vec3 vRay; varying vec4 vCard;
        void main() {
          vUv = (vec2(mod(card.x, 2.0), floor(card.x * 0.5)) + vec2(uv.x, 1.0 - uv.y)) * 0.5;
          float born = step(0.001, card.y), veil = step(card.y, -0.5);
          float age = born * (uTime - card.y) / ${FADE.toFixed(1)};
          float sway = sin(uTime * 0.35 + instanceMatrix[3].x + instanceMatrix[3].z);
          float size = mix(1.0 + 0.05 * sway, (0.35 + 1.1 * (1.0 - exp(-5.0 * age))) * step(age, 1.0), born);
          vec4 at = modelMatrix * instanceMatrix * vec4(position.xy * size, 0.0, 1.0);
          // A terceira coluna, que um cartão não usa, diz para onde o tufo é soprado.
          at.xyz += instanceMatrix[2].xyz * (1.0 - exp(-3.0 * age)) * born + vec3(0.25 * sway * (1.0 - born), 0.0, 0.0);
          vRay = at.xyz - cameraPosition;
          float far = length(vRay);
          float solid = mix(0.85, 0.9 * (1.0 - age) * smoothstep(0.0, 0.06, age), born) * smoothstep(3.0, 9.0, far);
          // Os do vão só aparecem depois que a nave passou: são a maciez da nuvem vista de dentro.
          vCard = vec4(card.z, mix(solid, smoothstep(1.5, 4.0, far) * (1.0 - smoothstep(14.0, 24.0, far)), veil), at.y - card.w, max(born, veil));
          vec4 eye = viewMatrix * at;
          gl_Position = projectionMatrix * eye;
          // Para o teste de profundidade ele está um pouco mais perto: nenhuma bolota da torre corta o tufo ao meio.
          vec4 front = projectionMatrix * vec4(eye.xy, min(eye.z + 4.0, -0.5), 1.0);
          gl_Position.z = front.z / front.w * gl_Position.w;
        }`,
        fragmentShader: /* glsl */ `
        uniform sampler2D uTuft; uniform vec3 uColor;
        varying vec2 vUv; varying vec3 vRay; varying vec4 vCard;
        ${AIR_GLSL}
        ${AMBER}
        void main() {
          vec4 tuft = texture2D(uTuft, vUv);
          float cover = tuft.a * vCard.y * smoothstep(-0.2, 1.0, vCard.z);
          if (cover < 0.004) discard;
          // Ao pé da torre, meio a meio com a névoa do mar; os outros são da cor dela.
          vec3 color = mix(uColor * tuft.r, amber(vCard.x * tuft.r), 0.45 + 0.55 * vCard.w);
          gl_FragColor = vec4(throughAir(color, vRay, 4.0), cover);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      }),
      count,
    );
    this.mesh.frustumCulled = false;
    this.reset();
  }

  load: () => Promise<void>;

  /** Assenta os tufos ao pé da torre, os do meio mais perto da parede, em volta do vão e no alto, a `top` metros dele. */
  settle(g: Gate, ground: (x: number, z: number) => number, top: number): void {
    const rand = rng(g.look * 2 ** 31);
    let i = this.base(g);
    for (let k = 0; k < this.foot; k++, i++) {
      const x = ((k + rand()) / this.foot - 0.5) * 36;
      const z = 3 + 4.5 * Math.min(1, Math.abs(x) / 9) + 1.5 * rand();
      const sea = ground(x, z - g.z);
      const wide = 6 + 4 * rand();
      this.put(i, x, sea + 0.3 + 0.9 * rand(), z - g.z, wide, wide * 0.7, [0, 0, 0]);
      this.card.setXYZW(i, Math.floor(rand() * 4), 0, 1.2 + 1.2 * rand(), sea);
    }
    for (let k = 0; k < this.veil; k++, i++) {
      const a = ((k + rand()) / this.veil) * 2 * Math.PI;
      const size = 4 + 2.5 * rand();
      const out = size * 0.14;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      this.put(i, x * (6 + out), g.y + Math.sign(y) * Math.min(1, 1.4 * Math.abs(y)) * (2.7 + out), 3.5 * rand() - 2.3 - g.z, size, size * 0.8, [0, 0, 0]);
      // O lado do vão que olha para o sol é claro, e o outro fica em sombra.
      this.card.setXYZW(i, Math.floor(rand() * 4), -1, 1.4 - 0.8 * (x * SUN_DIR.x + y * SUN_DIR.y), -99);
    }
    for (let k = 0; k < this.crest; k++, i++) {
      // De perto e de baixo, quem faz o contorno do alto é a frente da torre, que é mais baixa que o topo.
      const size = 6 + 2 * rand();
      const z = 3.5 * rand();
      this.put(i, ((k + rand()) / this.crest - 0.5) * 17, g.y + top - 2.2 - 0.43 * z + rand(), z - g.z, size, size * 0.8, [0, 0, 0]);
      this.card.setXYZW(i, Math.floor(rand() * 4), -1, 1.7, -99);
    }
    this.sync();
  }

  /** A névoa em volta da torre vai embora com ela, e do ponto do golpe saem tufos para todo lado. */
  splash(g: Gate, at: Vector3): void {
    for (let k = 0; k < this.veil + this.crest; k++) this.mesh.setMatrixAt(this.base(g) + this.foot + k, this.matrix.makeScale(0, 0, 0));
    const rand = rng(this.time.value * 1000);
    const first = this.free + this.turn * SPLASH;
    this.turn = (this.turn + 1) % RUINS;
    for (let i = 0; i < SPLASH; i++) {
      const a = (i + rand()) * 2.4;
      const r = 1.2 + 2.2 * rand();
      const size = 3.5 + 3.5 * rand();
      this.put(first + i, at.x + Math.cos(a) * r, at.y + Math.sin(a) * r, at.z + 2 * rand() - 1, size, size, [Math.cos(a) * 5 + 1.5, Math.sin(a) * 4 + 0.8, -3 * rand()]);
      this.card.setXYZW(first + i, Math.floor(rand() * 4), this.time.value + 0.001, 1.8, -99);
    }
    this.sync();
  }

  reset(): void {
    for (let i = this.free; i < this.mesh.count; i++) this.mesh.setMatrixAt(i, this.matrix.makeScale(0, 0, 0));
    this.sync();
  }

  /** O primeiro tufo de um portal. */
  private base(g: Gate): number {
    return (g.index % SLOTS) * (this.foot + this.veil + this.crest);
  }

  private put(i: number, x: number, y: number, z: number, wide: number, tall: number, [u, v, w]: [number, number, number]): void {
    this.mesh.setMatrixAt(i, this.matrix.set(wide, 0, u, x, 0, tall, v, y, 0, 0, w, z, 0, 0, 0, 1));
  }

  private sync(): void {
    this.mesh.instanceMatrix.needsUpdate = this.card.needsUpdate = true;
  }
}
