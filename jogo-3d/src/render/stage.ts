import {
  ACESFilmicToneMapping,
  DepthTexture,
  DirectionalLight,
  HemisphereLight,
  LessEqualCompare,
  LinearFilter,
  MathUtils,
  Matrix4,
  PCFShadowMap,
  PerspectiveCamera,
  RedFormat,
  Scene,
  ShaderChunk,
  ShaderLib,
  Sphere,
  UnsignedShortType,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type BatchedMesh,
  type Mesh,
  type Object3D,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { CFG } from '../config';
import { breath } from '../pace';
import type { Look } from '../worlds/types';
import { BEND } from './bend';
import { EXPOSURE, FRONT, Lens, makeVeil, markAddedLight } from './post';
import type { Tier } from './types';

interface Quality {
  dpr: number;
  /** Mapa de sombra: pontos ao longo do voo e de través. */
  shadow: [number, number];
  antialias: boolean;
}

const QUALITY: Record<Tier, Quality> = {
  0: { dpr: 1, shadow: [1024, 768], antialias: false },
  1: { dpr: 1.5, shadow: [2048, 1536], antialias: true },
  2: { dpr: 2, shadow: [4096, 2048], antialias: true },
};
/**
 * Teto de pontos de cada nível. Uma tela de 4K não precisa de todos, e um iPad pediria quatro vezes o que um iPhone pede:
 * 1,3 milhão no iPhone 15 e 5,6 no iPad Pro, com a mesma nitidez.
 */
const MAX_PIXELS: Record<Tier, number> = { 0: 1.5e6, 1: 2.6e6, 2: 6e6 };

/** Pontos da imagem por ponto da página: o que a tela tem, até o limite pedido e até o teto do nível. */
export const sharpness = (tier: Tier, limit: number, screen: number, width: number, height: number) =>
  Math.min(screen, limit, Math.sqrt(MAX_PIXELS[tier] / (width * height)));

/** Direção de onde vem o sol. Azimute 0 = à frente da nave, positivo para a esquerda. */
export const SUN_DIR = (() => {
  const a = MathUtils.degToRad(CFG.sun.azimuth);
  const e = MathUtils.degToRad(CFG.sun.elevation);
  return new Vector3(-Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
})();

/**
 * O que o mapa de sombra cobre, em metros, visto do sol: `ahead` ao longo do voo, `side` de través.
 * `heart` é onde o mapa é mais fino, na nave, e `knee` até onde continua fino: dali para fora cada ponto
 * cobre cada vez mais chão.
 */
const SHADOW = { ahead: [-34, 290], side: [-46, 30], depth: [-90, 110], heart: [0, -5], knee: [8, 5] } as const;
/** Pontas de cada eixo, contadas do centro em joelhos. */
const ENDS = [SHADOW.ahead, SHADOW.side].map((ends, i) => ends.map((v) => (v - SHADOW.heart[i]) / SHADOW.knee[i]));
/** De -1 a 1 para joelhos: metade e meio de cada eixo. */
const HALF = ENDS.map(([a, b]) => (b - a) / 2);
const MIDDLE = ENDS.map(([a, b]) => (a + b) / 2);

/**
 * Mapa de sombra torto. O sol vem de trás, então a cena vista dele é uma tira comprida: perto da nave
 * cada ponto do mapa cobre 1 cm, no horizonte 45 cm, tudo num mapa só e sem nada entrar de repente.
 * Troca a leitura de sombra do three.js por uma que desfaz a mesma curva, com a borda lisa e sem chuvisco.
 */
const SPAN = ENDS.map(([a, b]) => Math.asinh(b) - Math.asinh(a));
const vec2 = ([x, y]: number[]) => `vec2(${x.toFixed(6)}, ${y.toFixed(6)})`;
const SHADOW_BEND = `vec2 bendShadow(vec2 p) { return asinh(p) * ${vec2(SPAN.map((s) => 1 / s))} - ${vec2(ENDS.map(([a], i) => Math.asinh(a) / SPAN[i]))}; }`;

ShaderLib.depth.vertexShader = ShaderLib.depth.vertexShader
  .replace('void main()', `${SHADOW_BEND}\nvoid main()`)
  .replace('vHighPrecisionZW = gl_Position.zw;', `vHighPrecisionZW = gl_Position.zw;\ngl_Position.xy = bendShadow(gl_Position.xy * ${vec2(HALF)} + ${vec2(MIDDLE)}) * 2.0 - 1.0;`);
// A cor do mapa repete a profundidade: é o que a penumbra lê para saber a que distância está a rocha.
ShaderLib.depth.fragmentShader = ShaderLib.depth.fragmentShader.replace(/\}\s*$/, 'gl_FragColor = vec4(fragCoordZ);\n}');

const DEEP = SHADOW.depth[1] - SHADOW.depth[0];
const taps = (n: number, line: (x: string, y: string) => string) =>
  Array.from({ length: n }, (_, i) => {
    const [r, a] = [Math.sqrt((i + 0.5) / n), i * 2.39996];
    return line((r * Math.cos(a)).toFixed(4), (r * Math.sin(a)).toFixed(4));
  }).join(' + ');

ShaderChunk.shadowmap_pars_fragment = /* glsl */ `
#ifdef USE_SHADOWMAP
  uniform highp sampler2DShadow directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
  varying vec4 vDirectionalShadowCoord[NUM_DIR_LIGHT_SHADOWS];
  struct DirectionalLightShadow { float shadowIntensity; float shadowBias; float shadowNormalBias; float shadowRadius; vec2 shadowMapSize; };
  uniform DirectionalLightShadow directionalLightShadows[NUM_DIR_LIGHT_SHADOWS];
  ${SHADOW_BEND}
  #ifdef SOFT_SUN
    uniform sampler2D uBlocker; uniform float uSun;
    float blocker(vec2 uv) { return textureLod(uBlocker, uv, 0.0).r; }
  #endif
  float lit(highp sampler2DShadow map, vec2 uv, float z) { return textureLod(map, vec3(uv, z), 0.0); }
  // Curva cúbica em quatro leituras: a beirada sai lisa, sem os degraus dos pontos do mapa.
  float smoothLit(highp sampler2DShadow map, vec2 size, vec2 uv, float z) {
    vec2 at = uv * size - 0.5;
    vec2 f = fract(at), g = 1.0 - f;
    vec2 w = (g * g * g + 4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
    vec2 a = (floor(at) + 0.5 - g * g * g / (6.0 * w)) / size;
    vec2 b = (floor(at) + 1.5 + f * f * f / (6.0 * (1.0 - w))) / size;
    return mix(
      mix(lit(map, b, z), lit(map, vec2(a.x, b.y), z), w.x),
      mix(lit(map, vec2(b.x, a.y), z), lit(map, a, z), w.x), w.y);
  }
  float getShadow(highp sampler2DShadow map, vec2 size, float intensity, float bias, float radius, vec4 c) {
    vec2 uv = bendShadow(c.xy);
    if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0 || c.z > 1.0) return 1.0;
    // Longe, cada ponto do mapa cobre mais chão, e a folga cresce junto.
    vec2 grow = sqrt(1.0 + c.xy * c.xy);
    float z = c.z + bias * grow.x;
    #ifdef SOFT_SUN
      // Visto da Terra o sol tem meio grau: a beirada da sombra amolece 1 cm a cada metro de distância da rocha.
      vec2 metre = ${vec2(SPAN.map((v, i) => 1 / (v * SHADOW.knee[i])))} / grow;
      vec2 wide = metre * 0.16 * uSun;
      vec4 near = vec4(blocker(uv + wide * vec2(0.7, 0.3)), blocker(uv + wide * vec2(-0.3, 0.7)), blocker(uv + wide * vec2(-0.7, -0.3)), blocker(uv + wide * vec2(0.3, -0.7)));
      vec4 hit = step(near, vec4(z - ${(1 / DEEP).toFixed(5)}));
      float n = dot(hit, vec4(1.0));
      if (n > 0.0) {
        vec2 r = max(metre * (z - dot(near, hit) / n) * ${(DEEP * 0.0038).toFixed(4)} * uSun, 1.0 / size);
        return (${taps(16, (x, y) => `lit(map, uv + r * vec2(${x}, ${y}), z)`)}) / 16.0;
      }
    #endif
    return smoothLit(map, size, uv, z);
  }
#endif
`;

const BLOCKER = { value: null as Texture | null };
/** Largura do sol no céu do mundo atual; 1 é a que se vê da Terra. */
const SUN_SIZE = { value: 1 };
/** Liga a penumbra num material que recebe sombra, se o aparelho der conta. */
export function softSun(shader: WebGLProgramParametersWithUniforms): void {
  if (!BLOCKER.value) return;
  Object.assign(shader.uniforms, { uBlocker: BLOCKER, uSun: SUN_SIZE });
  shader.fragmentShader = `#define SOFT_SUN\n${shader.fragmentShader}`;
}

const BALL = new Sphere();
const asBatch = (mesh: Object3D) => ((mesh as BatchedMesh).isBatchedMesh ? (mesh as BatchedMesh) : undefined);

/** Tela, luz e câmera. */
export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(50, 1, 0.3, 2400);
  private readonly sun = new DirectionalLight();
  /** Luz espalhada: desce do céu e volta do chão. */
  private readonly around = new HemisphereLight();
  width = 1;
  height = 1;
  /** Ligado quando tudo já foi compilado. */
  ready = false;
  /** Último recurso em aparelho fraco: a sombra anda em quadros alternados. */
  slowShadows = false;
  /**
   * Mundos sendo ensaiados (`rehearse`). O ensaio desenha na tela de verdade, e entre um quadro e outro o navegador a
   * apaga: enquanto durar, um quadro que o jogo não desenhasse apareceria preto.
   */
  rehearsing = 0;
  private evenFrame = false;
  private dpr = 1;
  /** A nitidez pedida; a da tela pode ser menor. */
  limit = 1;
  private shipZ = 0;
  /** Sorteio do grão do filme. */
  private seed = 0;
  /** Lente completa, só no nível 2; desligada, a cena vai direto para a tela, com o véu por cima. */
  private full?: Lens;
  private readonly veil = makeVeil();
  onResize?: (aspect: number) => void;

  constructor(canvas: HTMLCanvasElement, readonly tier: Tier) {
    const q = QUALITY[tier];
    this.renderer = new WebGLRenderer({ canvas, antialias: q.antialias, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.setClearColor(0x000000);
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    // Um quadro tem várias passagens: a contagem só zera no começo dele.
    this.renderer.info.autoReset = false;

    this.setSun(q.shadow);
    this.scene.add(this.sun, this.sun.target, this.around);
    // As luzes contam também na passagem da mira: sem isso o three.js compilaria tudo outra vez.
    for (const light of [this.sun, this.around]) light.layers.enable(FRONT);
    if (tier > 0) this.scene.add(this.veil);
    this.lens = tier === 2 && this.renderer.extensions.has('EXT_color_buffer_float');

    // Um iPhone atual aguenta mais nitidez que um celular comum; se não aguentar, a qualidade automática desce.
    this.setDpr(tier === 1 && /Apple/.test(navigator.vendor) ? 2 : q.dpr);
    new ResizeObserver(() => {
      this.resize();
      // Mudar o tamanho apaga a tela: desenha de novo antes de ela aparecer preta.
      if (this.ready) this.render();
    }).observe(canvas);
    this.resize();
  }

  /** Lente completa ligada. Com ela ou sem ela o brilho é o mesmo; só o clarão some. */
  get lens(): boolean {
    return !!this.full;
  }

  set lens(on: boolean) {
    this.full?.dispose();
    this.full = on ? new Lens(this.renderer) : undefined;
    this.veil.visible = !on;
    // O véu só sabe escurecer: o pouco de luz que o grão dele tira volta aqui.
    this.renderer.toneMappingExposure = on ? EXPOSURE : this.tier > 0 ? EXPOSURE * 1.01 : 1;
    // A mira fica fora da lente.
    this.camera.layers.set(0);
    if (!on) this.camera.layers.enable(FRONT);
    this.fitLens();
  }

  /** Nitidez atual; a qualidade automática baixa este número antes de mexer no resto. */
  setDpr(limit: number): void {
    this.limit = limit;
    this.dpr = sharpness(this.tier, limit, window.devicePixelRatio || 1, this.width, this.height);
    this.renderer.setPixelRatio(this.dpr);
    this.fitLens();
  }

  get pixelRatio(): number {
    return this.dpr;
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    this.width = Math.max(1, canvas.clientWidth);
    this.height = Math.max(1, canvas.clientHeight);
    this.renderer.setSize(this.width, this.height, false);
    // A janela pode ter ido para uma tela mais nítida.
    this.setDpr(this.limit);
    this.camera.aspect = this.width / this.height;
    this.onResize?.(this.camera.aspect);
    this.camera.updateProjectionMatrix();
  }

  private fitLens(): void {
    const { width, height } = this.renderer.domElement;
    this.full?.setSize(width, height);
  }

  /** O sol e o mapa de sombra dele, que acompanha a nave. */
  private setSun([width, height]: [number, number]): void {
    const { sun } = this;
    const { shadow } = sun;
    sun.position.copy(SUN_DIR);
    sun.castShadow = true;
    shadow.mapSize.set(width, height);
    // A folga acompanha o tamanho do ponto do mapa: menos que isso risca a rocha, mais que isso solta a sombra do pé.
    const texel = (SHADOW.knee[0] * SPAN[0]) / width;
    shadow.normalBias = 1.4 * texel;
    shadow.bias = -(0.02 + 1.6 * texel) / DEEP;
    // 16 bits de profundidade e 8 de cor: menos da metade da memória do mapa do three.js.
    const depthTexture = new DepthTexture(width, height, UnsignedShortType);
    depthTexture.compareFunction = LessEqualCompare;
    depthTexture.minFilter = depthTexture.magFilter = LinearFilter;
    shadow.map = new WebGLRenderTarget(width, height, { format: RedFormat, depthTexture });
    if (this.tier === 2) BLOCKER.value = shadow.map.texture;

    // Eixos do mapa: ao longo do voo, de través e na direção do sol. Os dois últimos são inclinados
    // para não mudarem com o avanço da nave: a grade fica presa ao chão e a sombra não treme.
    const along = new Vector3(-SUN_DIR.z, 0, SUN_DIR.x).normalize();
    const side = new Vector3().crossVectors(SUN_DIR, along);
    side.addScaledVector(along, -side.z / along.z);
    const deep = SUN_DIR.clone().addScaledVector(along, -SUN_DIR.z / along.z);
    const row = (axis: Vector3, [a, b]: readonly [number, number]) => [axis.x, axis.y, axis.z, -(a + b) / 2].map((v) => (v * 2) / (b - a));
    const [x, y, z] = [row(along, SHADOW.ahead), row(side, SHADOW.side), row(deep.negate(), SHADOW.depth)];
    const { camera } = shadow;
    camera.projectionMatrix.set(x[0], x[1], x[2], x[3], y[0], y[1], y[2], y[3], z[0], z[1], z[2], z[3], 0, 0, 0, 1);
    const toMap = new Matrix4().set(HALF[0], 0, 0, MIDDLE[0], 0, HALF[1], 0, MIDDLE[1], 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    const all = new Matrix4();
    shadow.updateMatrices = () => {
      camera.matrixWorldInverse.makeTranslation(0, 0, -this.shipZ);
      all.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      shadow.getFrustum().setFromProjectionMatrix(all);
      shadow.matrix.multiplyMatrices(toMap, all);
    };
  }

  /** A luz do mundo em que a nave está. São sempre as mesmas duas luzes: trocar de mundo não recompila nada. */
  setLook({ sun, sunSize = 1, sky, ground, curved }: Look): void {
    this.sun.color.copy(sun);
    SUN_SIZE.value = sunSize;
    this.around.color.copy(sky);
    this.around.groundColor.copy(ground);
    BEND.value = curved ? 1 : 0;
  }

  /**
   * Prepara um mundo que ainda não está em cena, sem travar o que está na tela: os programas em paralelo, com as luzes
   * daqui, e uma textura e uma malha de cada vez.
   */
  async warm(roots: Object3D[], textures: Iterable<Texture>): Promise<void> {
    const meshes: Mesh[] = [];
    for (const root of roots) root.traverse((o) => 'geometry' in o && meshes.push(o as Mesh));
    const compiled: Promise<void>[] = [];
    for (const mesh of meshes) {
      await breath();
      compiled.push(this.compile(mesh));
    }
    for (const texture of textures) {
      await breath();
      this.renderer.initTexture(texture);
    }
    await Promise.all(compiled);
    this.rehearsing++;
    try {
      for (const mesh of meshes) {
        await breath();
        // A medida de cada malha, que o three.js faria no primeiro quadro em que ela aparece.
        for (let i = 0; asBatch(mesh)?.getBoundingSphereAt(i, BALL); i++) await breath();
        this.rehearse(mesh);
      }
      // O último pode ter caído depois do desenho deste quadro: o seguinte ainda conta.
      await new Promise(requestAnimationFrame);
    } finally {
      this.rehearsing--;
    }
  }

  /**
   * Desenha uma peça sozinha num canto de um ponto só. É o que faz a placa de vídeo receber a malha e montar o que
   * `compile` não alcança, como os programas do mapa de sombra: sem isto, tudo cairia no primeiro quadro do voo. Tem que
   * ser na tela do voo, e não numa de mentira: a placa termina cada programa para o formato da tela em que ele desenha.
   */
  private rehearse(mesh: Mesh): void {
    const { renderer, scene, camera, full } = this;
    const { children } = scene;
    const { visible, frustumCulled } = mesh;
    const batch = asBatch(mesh);
    const target = full?.scene ?? null;
    scene.children = [this.sun, this.sun.target, this.around, mesh];
    mesh.visible = true;
    mesh.frustumCulled = false;
    const shown = batch?.getVisibleAt(0);
    batch?.setVisibleAt(0, true);
    target?.scissor.set(0, 0, 1, 1);
    if (target) target.scissorTest = true;
    renderer.setScissor(0, 0, 1 / this.dpr, 1 / this.dpr);
    renderer.setScissorTest(true);
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    if (target) target.scissorTest = false;
    batch?.setVisibleAt(0, shown!);
    Object.assign(mesh, { visible, frustumCulled });
    scene.children = children;
  }

  /** O mapa de sombra acompanha a nave. */
  followSun(shipZ: number): void {
    this.shipZ = shipZ;
  }

  /** Compila tudo antes do primeiro quadro. O caminho sem lente fica pronto em segundo plano, para a troca não travar. */
  async compile(what: Object3D = this.scene): Promise<void> {
    const { renderer, scene, camera, full } = this;
    markAddedLight(what);
    renderer.setRenderTarget(full?.scene ?? null);
    const done = renderer.compileAsync(what, camera, scene);
    renderer.setRenderTarget(null);
    await done;
    if (full) void renderer.compileAsync(what, camera, scene);
  }

  render(): void {
    const { renderer, scene, camera, full } = this;
    const { shadowMap, info } = renderer;
    info.reset();
    if (this.slowShadows) {
      shadowMap.autoUpdate = false;
      shadowMap.needsUpdate = this.evenFrame = !this.evenFrame;
    }
    this.seed = (this.seed + 0.618) % 1;
    if (full) return full.render(scene, camera, this.seed);
    this.veil.material.uniforms.uSeed.value = this.seed;
    renderer.render(scene, camera);
  }
}
