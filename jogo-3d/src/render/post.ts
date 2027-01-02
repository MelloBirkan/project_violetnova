import {
  AdditiveBlending,
  BufferGeometry,
  Camera,
  CustomBlending,
  Float32BufferAttribute,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  RGBFormat,
  ShaderChunk,
  ShaderMaterial,
  SrcAlphaFactor,
  UnsignedInt101111Type,
  Vector2,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Object3D,
  type Scene,
  type ShaderMaterialParameters,
  type WebGLRenderer,
} from 'three';

/** Camada do que fica na frente da lente, como a mira: sem clarão, sem grão e com a cor exata. */
export const FRONT = 1;

/**
 * A lente escurece um pouco os cantos. `EXPOSURE` devolve essa luz na imagem inteira:
 * o brilho médio é o mesmo com e sem lente.
 */
const VIGNETTE_GLSL = /* glsl */ `
float vignette(vec2 uv) { vec2 p = uv * 2.0 - 1.0; float r = dot(p, p) * 0.5; return 1.0 - 0.26 * r * (1.25 - 0.25 * r); }
`;
export const EXPOSURE = 1.1;

/** Grão de filme, de -0,5 a 0,5: um sorteio por pixel, outro a cada quadro. */
const GRAIN_GLSL = /* glsl */ `
uniform float uSeed;
float grain(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031 + uSeed);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z) - 0.5;
}
`;

/** Um triângulo que cobre a tela. */
const screen = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

function pass(params: ShaderMaterialParameters): Mesh<BufferGeometry, ShaderMaterial> {
  const mesh = new Mesh(screen, new ShaderMaterial({ depthTest: false, depthWrite: false, blending: NoBlending, vertexShader: VERTEX, ...params }));
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Lente barata, para quem desenha direto na tela: um triângulo que só escurece os cantos e põe o grão.
 * Uma chamada, nenhuma textura. Fica igual à lente completa, menos o clarão.
 */
export function makeVeil(): Mesh<BufferGeometry, ShaderMaterial> {
  const veil = pass({
    transparent: true,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: SrcAlphaFactor,
    uniforms: { uSeed: { value: 0 } },
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      ${VIGNETTE_GLSL}${GRAIN_GLSL}
      void main() {
        // A tela guarda a luz já comprimida: o mesmo escurecimento aqui é mais fraco.
        float g = grain(gl_FragCoord.xy);
        gl_FragColor = vec4(vec3(0.007 * max(g, 0.0)), pow(vignette(vUv), 0.46) * (0.985 + 0.03 * g));
      }`,
  });
  // Depois de tudo, menos da mira.
  veil.renderOrder = 9;
  return veil;
}

/**
 * Luz somada (os jatos) é acertada a olho direto na tela, já comprimida. Somada antes do ACES ela apareceria
 * bem menos: o ganho devolve a força, e é o que passa do branco e vira clarão.
 */
ShaderChunk.tonemapping_fragment = `${ShaderChunk.tonemapping_fragment}
#if defined(ADDED_LIGHT) && !defined(TONE_MAPPING)
  gl_FragColor.rgb *= 3.5;
#endif`;

/** Marca quem soma luz na cena. Chamar antes de compilar. */
export function markAddedLight(root: Object3D): void {
  root.traverse((o) => {
    const material = (o as Mesh).material as ShaderMaterial | undefined;
    if (material?.isShaderMaterial && material.blending === AdditiveBlending) material.defines.ADDED_LIGHT = '';
  });
}

const LEVELS = 5;

/**
 * Lente completa. A cena é desenhada com números maiores que o branco e quatro amostras por pixel;
 * o que passa do branco vaza em volta, como numa lente de verdade; o ACES vem no fim.
 * Custo por pixel da tela: 2 leituras no fim e 1 no clarão, que começa em um quarto do tamanho.
 */
export class Lens {
  readonly scene: WebGLRenderTarget;
  private readonly blur: WebGLRenderTarget[] = [];
  private readonly eye = new Camera();
  private readonly down = pass({
    uniforms: { uMap: { value: null }, uTexel: { value: new Vector2() }, uBright: { value: 0 } },
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec2 uTexel; uniform float uBright;
      varying vec2 vUv;
      vec3 tap(float x, float y) {
        vec3 c = min(texture2D(uMap, vUv + vec2(x, y) * uTexel).rgb, 12.0);
        // Só vaza o que é mais forte que o branco, sem degrau no limite.
        float l = max(c.r, max(c.g, c.b));
        return uBright > 0.0 ? c * (max(0.0, l - uBright) / (l + 1.5)) : c;
      }
      void main() { gl_FragColor = vec4((tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0)) * 0.25, 1.0); }`,
  });
  private readonly up = pass({
    transparent: true,
    blending: AdditiveBlending,
    uniforms: { uMap: { value: null }, uTexel: { value: new Vector2() } },
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec2 uTexel;
      varying vec2 vUv;
      vec3 tap(float x, float y) { return texture2D(uMap, vUv + vec2(x, y) * uTexel).rgb; }
      void main() {
        vec3 c = (tap(-0.5, -0.5) + tap(0.5, -0.5) + tap(-0.5, 0.5) + tap(0.5, 0.5)) * 2.0 + tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0);
        gl_FragColor = vec4(c / 12.0 * 0.8, 1.0);
      }`,
  });
  private readonly end = pass({
    uniforms: { uMap: { value: null }, uGlow: { value: null }, uSeed: { value: 0 } },
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap, uGlow;
      varying vec2 vUv;
      ${VIGNETTE_GLSL}${GRAIN_GLSL}
      void main() {
        gl_FragColor = vec4((texture2D(uMap, vUv).rgb + texture2D(uGlow, vUv).rgb * 0.22) * vignette(vUv), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Mais grão no meio-tom, quase nada no preto e no branco.
        float l = dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11));
        gl_FragColor.rgb += grain(gl_FragCoord.xy) * (0.007 + 0.1 * l * (1.0 - l));
      }`,
  });

  constructor(private readonly renderer: WebGLRenderer) {
    // 32 bits por pixel, como a tela comum, só que sem teto: metade da memória do formato de 64.
    const format = { format: RGBFormat, type: UnsignedInt101111Type, minFilter: LinearFilter, magFilter: LinearFilter, stencilBuffer: false } as const;
    this.scene = new WebGLRenderTarget(1, 1, { ...format, samples: 4, resolveDepthBuffer: false });
    for (let i = 0; i < LEVELS; i++) this.blur.push(new WebGLRenderTarget(1, 1, { ...format, depthBuffer: false }));
  }

  setSize(width: number, height: number): void {
    this.scene.setSize(width, height);
    this.blur.forEach((t, i) => t.setSize(Math.max(1, width >> (i + 2)), Math.max(1, height >> (i + 2))));
  }

  /** Devolve a memória: só volta a ocupar se a lente for ligada de novo. */
  dispose(): void {
    for (const t of [this.scene, ...this.blur]) t.dispose();
  }

  render(scene: Scene, camera: PerspectiveCamera, seed: number): void {
    const { renderer, down, up, end, blur } = this;
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);

    let from = this.scene;
    for (const to of blur) {
      const u = down.material.uniforms;
      u.uBright.value = from === this.scene ? 1.1 : 0;
      this.draw(down, from, to);
      from = to;
    }
    renderer.autoClear = false;
    for (let i = LEVELS - 1; i > 0; i--) this.draw(up, blur[i], blur[i - 1]);

    end.material.uniforms.uGlow.value = blur[0].texture;
    end.material.uniforms.uSeed.value = seed;
    this.draw(end, this.scene, null);
    // A mira entra por cima, sem passar pela lente nem refazer a sombra.
    const { shadowMap } = renderer;
    const { autoUpdate } = shadowMap;
    shadowMap.autoUpdate = false;
    camera.layers.set(FRONT);
    renderer.render(scene, camera);
    camera.layers.set(0);
    shadowMap.autoUpdate = autoUpdate;
    renderer.autoClear = true;
  }

  private draw(mesh: Mesh<BufferGeometry, ShaderMaterial>, from: WebGLRenderTarget, to: WebGLRenderTarget | null): void {
    const { uMap, uTexel } = mesh.material.uniforms;
    uMap.value = from.texture;
    uTexel?.value.set(1 / from.width, 1 / from.height);
    this.renderer.setRenderTarget(to);
    this.renderer.render(mesh, this.eye);
  }
}
