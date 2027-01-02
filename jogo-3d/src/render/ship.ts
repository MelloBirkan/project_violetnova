import {
  BackSide,
  BufferGeometry,
  Color,
  DepthTexture,
  DoubleSide,
  Group,
  LessEqualCompare,
  LinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Quaternion,
  RedFormat,
  Scene,
  ShaderChunk,
  UnsignedShortType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Flames, JET } from './flames';
import type { Look } from '../worlds/types';
import type { Frame, Part, Tier } from './types';
import { Shield } from './shield';
import { Spring } from './spring';
import { SUN_DIR } from './stage';

const { clamp, damp } = MathUtils;

/** Raio da bola que contém a nave, em metros. */
const REACH = 2.8;

/** Lado do mapa de sombra da nave nela mesma, por nível. */
const SHADE_SIZE = [512, 512, 1024];

/** Ponta do bico, de onde saem os tiros, em metros no espaço da nave. */
const NOSE = new Vector3(0, -0.345, -2.1);
/** Segundos que o clarão de uma peça leva do bico à cauda. */
export const SWEEP = 0.34;

/** Força do motor um quadro depois. O jato é a resposta ao dedo: no primeiro quadro já está quase todo lá, e ao soltar encolhe em uns dois décimos. */
export const throttle = (burst: number, thrust: boolean, dt: number) => (thrust ? damp(Math.max(burst, 0.7), 1, 14, dt) : damp(burst, 0, 10, dt));

export const modelUrl = (name: string, tier: Tier) => `${import.meta.env.BASE_URL}models/${name}${['-leve', '-media', ''][tier]}.glb`;

/** NOVA-22. A raiz fica no centro da caixa de colisão. */
export class Ship implements Part {
  readonly root = new Group();
  /** Luz da arma ligada, de 0 a 1: pisca devagar nos últimos 2 segundos. */
  armed = 0;
  /** Inclinação de voo: a raiz é do jogo, que gira a nave na batida. */
  private readonly body = new Group();
  private readonly flames = new Flames();
  private readonly shield = new Shield();
  private readonly shade: SelfShade;
  private readonly glow = { value: 0 };
  /** Clarão que corre pela fuselagem: cor, e em que ponto do comprimento ele está. */
  private readonly flash = { value: new Vector4(0, 0, 0, 9) };
  /** Arma ligada e fogo no bico. */
  private readonly gun = { value: new Vector2() };
  private readonly kick = new Spring(24, 0.6);
  private readonly tip = new Vector3();
  /** O que a pintura reflete, mundo a mundo. */
  private readonly mirror: Mirror = { uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uGround: { value: new Color() }, uFill: { value: new Color() } };
  /** Giro dos estabilizadores, em radianos: o bordo de trás sobe quando a nave quer subir. */
  private readonly tail = { value: 0 };
  private readonly pitch = new Spring(8, 0.55);
  private readonly stick = new Spring(16, 0.6);
  /** Força do motor, de 0 a 1, e o estouro do primeiro instante de cada aperto. */
  private burst = 0;
  private flare = 0;

  constructor(private readonly tier: Tier) {
    this.shade = new SelfShade(tier);
    this.body.add(this.flames, this.shield);
    this.root.add(this.body);
  }

  async load(): Promise<void> {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const url = modelUrl('nave', this.tier);
    // Rede de celular falha: tenta mais uma vez antes de desistir.
    const [{ scene }] = await Promise.all([loader.loadAsync(url).catch(() => loader.loadAsync(url)), this.shield.load()]);
    const hull = scene.getObjectByName('nave') as Mesh<BufferGeometry, MeshStandardMaterial>;
    const outline = scene.getObjectByName('sombra') as Mesh<BufferGeometry>;
    hull.updateMatrix();
    hull.material = hullMaterial(hull, this.tier, { ...this.mirror, uGlow: this.glow, uFlash: this.flash, uGun: this.gun }, this.tail, this.shade);
    hull.receiveShadow = true;
    // Contorno com poucos triângulos: não aparece, só faz sombra no chão. Os dois lados contam: ele é aberto nos motores e fino
    // nas asas, e só com o lado de trás a sombra sai furada.
    outline.material = new MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: DoubleSide });
    outline.castShadow = true;
    this.body.add(hull, outline);
    this.shade.add(hull, this.tail);
    const stage = this.root.parent as Scene;
    stage.onBeforeRender = (renderer) => this.shade.render(renderer as WebGLRenderer, hull);
  }

  setLook({ mirror, fill }: Look): void {
    this.mirror.uZenith.value.copy(mirror.zenith);
    this.mirror.uHorizon.value.copy(mirror.horizon);
    this.mirror.uGround.value.copy(mirror.ground);
    this.mirror.uFill.value.copy(fill);
  }

  /** Chama dos motores e um tranco no nariz. */
  press(): void {
    this.flare = 1;
    this.pitch.v += 0.7;
  }

  hit(): void {
    this.burst = this.flare = 0;
  }

  /** Onde está a ponta do bico no mundo. Feita na hora da leitura: vale também para quem se atualiza antes da nave. */
  get nose(): Vector3 {
    return this.body.localToWorld(this.tip.copy(NOSE));
  }

  /** O disparo empurra a nave para trás, levanta um pouco o bico e o ilumina. `force` vai de 0 a 1. */
  recoil(force: number): void {
    this.kick.v += 3.2 * force;
    this.pitch.v += 0.3 * force;
    this.gun.value.y = force;
  }

  /** A rocha joga a nave para trás: os 15 pixels do original, uns 30 cm, e ela volta ao lugar. */
  knock(): void {
    this.kick.v += 16;
  }

  /** Uma peça entrou: a cor dela corre do bico à cauda. */
  sweep(color: Vector3): void {
    this.flash.value.set(color.x, color.y, color.z, NOSE.z - 0.3);
  }

  reset(): void {
    this.burst = this.flare = this.armed = 0;
    this.pitch.set(0);
    this.stick.set(0);
    this.kick.set(0);
    this.flash.value.w = 9;
    this.gun.value.set(0, 0);
  }

  update(f: Frame): void {
    this.burst = throttle(this.burst, f.thrust, f.dt);
    this.flare = damp(this.flare, 0, 8, f.dt);
    const dead = f.phase === 'dead';
    this.flames.visible = !dead;
    this.flames.set(this.burst, this.flare, f.time);
    this.glow.value = dead ? 0 : this.burst + 0.4 * this.flare;
    const pitch = this.pitch.to(dead ? 0 : clamp(f.vy * 0.03 + (f.thrust ? 0.05 : 0), -0.2, 0.22), f.dt);
    this.tail.value = this.stick.to(dead ? 0 : clamp((f.thrust ? 0.12 : -0.02) - f.vy * 0.01, -0.07, 0.11), f.dt);
    this.body.rotation.set(clamp(pitch, -0.26, 0.3), 0, Math.sin(f.time * 0.9) * 0.022);
    this.body.position.z = this.kick.to(0, f.dt);

    this.shield.set(dead ? 0 : f.shield, f.dt);
    this.armed = dead || f.weapon <= 0 ? 0 : f.weapon > 2 ? 1 : 0.5 + 0.5 * Math.cos((2 - f.weapon) * 4 * Math.PI);
    this.gun.value.set(this.armed, damp(this.gun.value.y, 0, 20, f.dt));
    this.flash.value.w = Math.min(9, this.flash.value.w + (4.4 / SWEEP) * f.dt);
  }
}

type Mirror = Record<'uZenith' | 'uHorizon' | 'uGround' | 'uFill', { value: Color }>;
/** Luzes próprias da nave. */
type Lights = { uGlow: { value: number }; uFlash: { value: Vector4 }; uGun: { value: Vector2 } };

/**
 * Sombra da nave nela mesma. O mapa do cenário tem de 1 a 5 cm por ponto, grosso demais para a cauda
 * riscar a asa; este tem 1 cm ou menos e só enxerga a nave.
 */
class SelfShade {
  /** Da nave para o mapa. */
  readonly matrix = { value: new Matrix4() };
  readonly map: { value: DepthTexture };
  private readonly target: WebGLRenderTarget;
  private readonly scene = new Scene();
  private readonly eye = new OrthographicCamera(-REACH, REACH, REACH, -REACH, 0.1, REACH * 2 + 0.2);
  private readonly turn = new Quaternion();
  private readonly last = new Vector3();
  private readonly sun = new Vector3();
  private tail = { value: 0 };
  private lastTail = 0;

  constructor(tier: Tier) {
    const size = SHADE_SIZE[tier];
    const depth = new DepthTexture(size, size, UnsignedShortType);
    depth.compareFunction = LessEqualCompare;
    depth.minFilter = depth.magFilter = LinearFilter;
    this.map = { value: depth };
    this.target = new WebGLRenderTarget(size, size, { depthTexture: depth, format: RedFormat, generateMipmaps: false });
    this.scene.matrixWorldAutoUpdate = false;
  }

  add({ geometry, matrix }: Mesh, tail: { value: number }): void {
    this.tail = tail;
    // Só o lado de trás: a chapa virada para o sol fica sempre à frente do que o mapa guarda e não se risca sozinha.
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ colorWrite: false, side: BackSide }));
    mesh.matrixWorld.copy(matrix);
    mesh.material.onBeforeCompile = (shader) => turnTail(shader, matrix, tail);
    this.scene.add(mesh);
  }

  /** A nave fica parada e o sol gira em volta: basta redesenhar quando ela inclina ou mexe a cauda. */
  render(renderer: WebGLRenderer, hull: Mesh): void {
    this.sun.copy(SUN_DIR).applyQuaternion(hull.getWorldQuaternion(this.turn).invert());
    if (this.sun.distanceToSquared(this.last) < 4e-6 && Math.abs(this.tail.value - this.lastTail) < 0.004) return;
    this.last.copy(this.sun);
    this.lastTail = this.tail.value;
    this.eye.position.copy(this.sun).multiplyScalar(REACH + 0.1);
    this.eye.lookAt(0, 0, 0);
    this.eye.updateMatrixWorld();
    this.matrix.value.multiplyMatrices(this.eye.projectionMatrix, this.eye.matrixWorldInverse).multiply(hull.matrix);
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.eye);
    renderer.setRenderTarget(before);
  }
}

/** Gira os estabilizadores no shader: uma malha só, sem mais chamadas de desenho. `toShip` leva a malha à medida da nave. */
function turnTail(shader: WebGLProgramParametersWithUniforms, toShip: Matrix4, tail: { value: number }): void {
  const axle = new Vector3(0, -0.3, 1.5).applyMatrix4(toShip.clone().invert());
  shader.uniforms.uTail = tail;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 color; uniform float uTail;')
    .replace('void main() {', `void main() {
  float turn = abs(color.a - 0.25) < 0.05 ? uTail : 0.0;
  mat2 fin = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));`)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal.yz = fin * objectNormal.yz;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
  const vec2 axle = vec2(${axle.y.toFixed(5)}, ${axle.z.toFixed(5)});
  transformed.yz = axle + fin * (transformed.yz - axle);`);
}

/**
 * Tinta com pó de metal, metal queimado e vidro em um material só. O que muda de um para o outro vem nos vértices:
 * céu visível (r), metal (g), calor do motor (b) e vidro (a; 0,25 marca o estabilizador). A textura de relevo guarda a inclinação em rg e a aspereza em b.
 */
function hullMaterial(hull: Mesh<BufferGeometry, MeshStandardMaterial>, tier: Tier, uniforms: Mirror & Lights, tail: { value: number }, shade: SelfShade): MeshStandardMaterial {
  const { map, normalMap } = hull.material;
  const material = new MeshStandardMaterial({ map, normalMap });
  for (const t of [map, normalMap]) if (t) t.anisotropy = tier > 1 ? 4 : 2;
  material.defines!.SPREAD = (1.2 / SHADE_SIZE[tier]).toFixed(5);
  // Um ponto e meio do mapa, na medida da malha: é quanto uma leitura dele pode errar.
  const drift = ((1.5 / SHADE_SIZE[tier]) * REACH * 2) / hull.scale.x;
  // O arquivo guarda as posições em números inteiros: o jato precisa estar na mesma medida.
  const jet = new Vector3(0, JET.y, JET.z + 0.45).applyMatrix4(hull.matrix.clone().invert());
  const v = (a: Vector3) => `vec3(${a.toArray().map((x) => x.toFixed(4))})`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uShade: shade.map, uShadeMatrix: shade.matrix });
    turnTail(shader, hull.matrix, tail);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uShadeMatrix; varying vec4 vKind; varying vec3 vShade, vJet, vShip, vLook; varying vec2 vTilt;')
      // Chapa quase de lado para o sol se riscaria sozinha no mapa: quanto mais de lado, mais o ponto medido se afasta dela.
      .replace('#include <project_vertex>', `#include <project_vertex>
  vKind = color;
  vShip = transformed * ${hull.scale.x.toFixed(5)} + ${v(hull.position)};
  vLook = mvPosition.xyz * mat3(modelViewMatrix);
  vec3 lit = normalize(mat3(uShadeMatrix) * objectNormal);
  vTilt = lit.xy / max(-lit.z, 0.2);
  vShade = (uShadeMatrix * vec4(transformed + objectNormal * length(lit.xy) * ${drift.toFixed(5)}, 1.0)).xyz * 0.5 + 0.5;
  vJet = (modelViewMatrix * vec4(${v(jet)}, 1.0)).xyz - mvPosition.xyz;`)
      // Da sombra do cenário só interessam as rochas: o ponto medido sai da nave na direção do sol.
      .replace('#include <shadowmap_vertex>', ShaderChunk.shadowmap_vertex.replace('shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias', v(SUN_DIR.clone().multiplyScalar(3.1))));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PARS.replace('SUN', v(SUN_DIR))}`)
      .replace('#include <roughnessmap_fragment>', ROUGHNESS)
      // A tinta de um caça furtivo tem pó de metal: metade da luz volta como brilho largo, e é ele que mostra as curvas.
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(max(vKind.g, vKind.a * 0.94), 0.5);')
      .replace('#include <normal_fragment_maps>', NORMAL)
      .replace('#include <emissivemap_fragment>', GLOW)
      // Poeira lunar é escura como asfalto, e a tinta devolve mais do dobro: sem essa diferença a nave some no chão da Lua e de Mercúrio.
      .replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', '$&\n directLight.color *= selfShade() * saturate(vKind.r * 3.0) * (1.0 + 0.5 * night());'))
      .replace('#include <lights_fragment_maps>', AROUND);
  };
  return material;
}

const PARS = /* glsl */ `
uniform float uGlow;
uniform vec4 uFlash;
uniform vec2 uGun;
uniform vec3 uZenith, uHorizon, uGround, uFill;
uniform highp sampler2DShadow uShade;
varying vec4 vKind;
varying vec3 vShade, vJet, vShip, vLook;
varying vec2 vTilt;

// Cada leitura se compara com a altura que a própria chapa tem ali.
float shadeAt(vec2 d) {
  return texture(uShade, vec3(vShade.xy + d, vShade.z - 0.001 + dot(d, vTilt)));
}

// Luz que vaza em volta de uma porta fechada, vista de cima: meio e metade do tamanho, em metros. As portas vêm aos pares.
float seam(vec2 middle, vec2 size) {
  vec2 d = abs(vec2(abs(vShip.x), vShip.z) - middle) - size;
  float far = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  return exp(-abs(far) * 120.0) + 0.22 * exp(-max(far, 0.0) * 16.0);
}

float selfShade() {
  const vec2 a = vec2(1.0, 0.4) * SPREAD, b = vec2(-0.4, 1.0) * SPREAD;
  return 0.25 * (shadeAt(a) + shadeAt(b) + shadeAt(-a) + shadeAt(-b));
}

// O que se vê em volta: o céu, do horizonte ao alto, e o chão iluminado, mais claro do lado oposto ao sol.
// Quanto mais áspera a chapa, mais larga a passagem de um para o outro.
vec3 around(vec3 dir, float rough) {
  vec3 d = transformNormalByInverseViewMatrix(dir, viewMatrix);
  float ridge = 0.05 + 0.03 * sin(atan(d.x, d.z) * 7.0) + 0.02 * sin(atan(d.x, d.z) * 17.0);
  float wide = 0.02 + rough * 0.9;
  // A barriga faz sombra no chão que ela mesma vê: é por isso que, de baixo, todo avião é escuro contra o céu.
  vec3 light = uGround * 0.6;
  // No que é liso como o vidro aparecem também as manchas do chão.
  if (rough < 0.5) {
    vec2 p = d.xz / (0.15 + abs(d.y)) * 3.0;
    light *= 1.0 + (0.5 - rough) * sin(p.x * 1.7 + 2.0 * sin(p.y)) * sin(p.y * 2.3 + sin(p.x * 1.3));
  }
  vec3 sky = mix(uHorizon, uZenith, smoothstep(-0.3 * rough, 0.6 + 0.3 * rough, d.y));
  return mix(sky, light * (1.0 - 0.45 * dot(d.xz, SUN.xz)), smoothstep(wide, -wide, d.y - ridge));
}

// Metal cinza continua cinza num mundo colorido: com a cor inteira da luz a nave vira areia em Vênus e nuvem em Júpiter.
// E, por claro que seja o céu, o sol ganha dele: sem isso não há lado de sombra na Terra nem em Marte.
vec3 calm(vec3 light) {
  float bright = dot(light, vec3(0.25, 0.65, 0.1));
  return mix(vec3(bright), light, 0.6) / (1.0 + 0.3 * bright);
}

// Quão escuro é o céu no horizonte, de 0 a 1: 1 na Lua e em Mercúrio, 0,6 em Netuno e quase nada nos outros.
float night() {
  return 1.0 / (1.0 + pow4(3.0 * dot(uHorizon, vec3(0.25, 0.65, 0.1))));
}
`;

const ROUGHNESS = /* glsl */ `
#ifdef USE_NORMALMAP
  vec3 relief = texture2D(normalMap, vNormalMapUv).xyz;
  float roughnessFactor = relief.b;
#else
  float roughnessFactor = mix(0.5, 0.1, smoothstep(0.3, 1.0, vKind.a));
#endif
`;

const NORMAL = /* glsl */ `
#ifdef USE_NORMALMAP
  vec2 slope = relief.xy * 2.0 - 1.0;
  normal = normalize(tbn * vec3(slope, sqrt(1.0 - min(dot(slope, slope), 0.9))));
#endif
`;

// Dentro do bocal, e o clarão azul nas chapas que olham para o jato.
const GLOW = /* glsl */ `
{
  if (vKind.b > 0.004) {
    // Do lado de fora para o fundo: a boca a 1,62 m, a garganta a 1 m.
    vec3 p = vec3(abs(vShip.x) - ${JET.x}, vShip.y - (${JET.y}), vShip.z);
    float deep = saturate((1.62 - p.z) / 0.62), wall = exp((1.0 - p.z) * 6.0), back = step(p.z, 1.004);
    // Queimador: dois anéis ovais em volta de um miolo.
    float r = length(p.xy / vec2(0.098, 0.052)), ring = exp(-pow2((r - 0.72) * 5.0)) + exp(-r * r * 9.0);
    // Ripas da chapa, riscadas pela textura.
    float slats = min(diffuseColor.g * diffuseColor.g * 60.0, 2.5);
    // Motor em marcha lenta: metal em brasa no fundo, e a chapa que a reflete.
    vec3 ember = vec3(1.0, 0.24, 0.05) * (back * (0.4 + 1.3 * ring) + wall * sqrt(slats) * 0.3);
    // Motor no máximo: o fundo estoura em branco, as paredes acendem em azul, e o gás que enche o duto clareia o que está atrás dele.
    float gas = deep * (0.4 + deep) / max(-normalize(vLook).z, 0.25) * (1.0 - 0.7 * pow4(p.x / 0.13));
    vec3 fire = vec3(0.75, 0.92, 1.15) * back * (2.5 + 3.0 * ring) + vec3(0.28, 0.55, 1.25) * wall * slats * 2.0 + vec3(0.42, 0.66, 1.2) * gas * 1.6;
    totalEmissiveRadiance += ember * saturate(1.0 - 2.5 * uGlow) + fire * uGlow;
  }
  float far = dot(vJet, vJet) + 0.12;
  float facing = saturate(dot(normal, vJet) * inversesqrt(far) * 0.8 + 0.2);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.45, 0.72, 1.0) * uGlow * 0.25 * facing * vKind.r / far;

  // Peça que entrou: uma frente de luz e o rastro dela, mais fortes nas beiradas.
  float ahead = vShip.z - uFlash.w;
  float front = ahead > 0.0 ? exp(-ahead * ahead * 60.0) : exp(ahead * 2.4);
  float edge = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
  totalEmissiveRadiance += uFlash.rgb * front * (0.25 + 1.6 * edge * edge + 4.0 * diffuseColor.g) * smoothstep(3.6, 2.0, uFlash.w);

  // Arma ligada: luz carmesim nas frestas das portas do compartimento, na barriga, e nas tampas do dorso, que é o que a câmera
  // vê na maior parte do voo. No disparo, o fogo do bico ilumina o que está à frente.
  vec3 up = transformNormalByInverseViewMatrix(normal, viewMatrix);
  if (uGun.x > 0.0) {
    float back = smoothstep(0.2, 0.7, up.y) * step(-0.36, vShip.y);
    float doors = back * (seam(vec2(0.1545, -0.495), vec2(0.0525, 0.064)) + seam(vec2(0.254, -0.791), vec2(0.025, 0.044)))
      + smoothstep(0.2, 0.7, -up.y) * seam(vec2(0.0825, 0.05), vec2(0.0825, 0.39));
    totalEmissiveRadiance += vec3(1.9, 0.05, 0.10) * uGun.x * doors;
  }
  vec3 mouth = vec3(0.0, 0.05, -3.0) - vShip;
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.30) * uGun.y * 26.0 * saturate(0.35 + dot(up, normalize(mouth))) * vKind.r / (0.5 + dot(mouth, mouth));
}
`;

const AROUND = /* glsl */ `
{
  // Contraluz: num mundo escuro, o horizonte atrás da nave, ou o chão ao sol onde o céu é preto, escorre pelas quinas e a
  // solta do fundo. Onde o dia é claro quem a recorta é o próprio metal.
  // Na sombra de um portal o fio é mais forte, mas só no que se vê acima do horizonte: ali o fundo é céu. Contra o chão ao sol
  // é o escuro da nave que a mostra, e o fio a apagaria.
  float edge = pow2(1.0 - saturate(dot(normal, geometryViewDir)));
  float dark = 1.0 - saturate(directLight.color.g / max(directionalLights[0].color.g, 1e-4));
  float sky = 1.0 - smoothstep(0.0, 0.16, transformNormalByInverseViewMatrix(geometryViewDir, viewMatrix).y);
  totalEmissiveRadiance += calm(max(uHorizon, uGround * 0.7)) * vKind.r * night() * (1.2 * pow3(edge) + 5.0 * dark * sky * pow4(edge));
}
// Os dois últimos termos não existem de verdade: sem um a nave some na sombra de um portal, sem o outro some no mar de Netuno.
irradiance = calm(irradiance + PI * (around(normal, 1.1) * 1.1 + uFill + uHorizon * 0.45 * night())) * vKind.r;
radiance = calm(radiance + around(reflect(-geometryViewDir, normal), material.roughness)) * saturate(vKind.r * 1.4 - 0.2);
`;
