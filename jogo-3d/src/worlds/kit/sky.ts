import {
  BufferGeometry,
  ClampToEdgeWrapping,
  Float32BufferAttribute,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshLambertMaterial,
  MirroredRepeatWrapping,
  ShaderMaterial,
  Vector4,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { softSun } from '../../render/stage';
import type { Part, Tier } from '../../render/types';
import type { PaintOptions } from '../types';
import type { Assets } from './assets';

/** Largura do céu pintado e tangente do ângulo nas beiradas de cima e de baixo. Os mesmos números de scripts/ceus.py. */
const WIDE = MathUtils.degToRad(120);
const TOP = 0.8472;
const BOTTOM = -0.2;
/** Luz máxima tirada da pintura: o branco do papel vira um clarão, não um sol. */
const BRIGHT = 7;

/**
 * Lê o céu pintado numa direção. A pintura já está pronta para a tela, e tudo o que o jogo desenha ainda passa pela
 * curva do filme (ACES): `unfilm` desfaz essa curva, e o céu aparece com as cores exatas em que foi pintado.
 */
const SKY_GLSL = /* glsl */ `
uniform sampler2D uPlate;
vec3 unfilm(vec3 c) {
  const mat3 OUT = mat3(0.643038, 0.059269, 0.005962, 0.311187, 0.931436, 0.063929, 0.045775, 0.009295, 0.930118);
  const mat3 IN = mat3(1.764741, -0.147028, -0.036337, -0.675778, 1.160252, -0.162436, -0.088963, -0.013224, 1.198773);
  vec3 y = clamp(OUT * c, 0.0, 0.985);
  vec3 a = 1.0 - 0.983729 * y;
  vec3 b = 0.0245786 - 0.432951 * y;
  vec3 v = (sqrt(b * b + 4.0 * a * (0.000090537 + 0.238081 * y)) - b) / (2.0 * a);
  return clamp(IN * v * 0.6, 0.0, ${BRIGHT.toFixed(1)});
}
vec2 plateAt(vec3 d) {
  return vec2(atan(d.x, -d.z) * ${(1 / WIDE).toFixed(6)} + 0.5, (${TOP} - d.y / max(length(d.xz), 0.001)) * ${(1 / (TOP - BOTTOM)).toFixed(6)});
}
vec3 skyAt(vec3 d, float blur) { return unfilm(textureLod(uPlate, plateAt(d), blur).rgb); }
`;

export interface AirOptions {
  /** Metros até onde o ar é limpo e onde tudo já virou céu. */
  clear: number;
  gone: number;
  /** Curva entre os dois: acima de 1, o ar só engrossa perto do fim. */
  curve?: number;
  /** Névoa rasteira: altura em que ela acaba e quanto cobre a cada 100 m. */
  mist?: { top: number; amount: number };
}

/**
 * O ar entre a câmera e as coisas. Em vez de uma cor de névoa, o que está longe se dissolve no próprio céu pintado atrás
 * dele: o chão 3D continua no chão da pintura, e nada aparece de repente.
 */
export class Air {
  readonly uniforms: { uPlate: { value: Texture | null }; uAir: { value: Vector4 }; uMist: { value: Vector4 } };

  constructor({ clear, gone, curve = 1.5, mist }: AirOptions) {
    this.uniforms = {
      uPlate: { value: null },
      uAir: { value: new Vector4(clear, 1 / (gone - clear), curve, 0) },
      uMist: { value: new Vector4(mist?.top ?? 0, (mist?.amount ?? 0) / 100, 0, 0) },
    };
  }

  /** O material de quase tudo num mundo com ar: o sol com a sombra macia do jogo e, por cima, o ar. */
  material({ blur = 4, patch, key = '', ...params }: PaintOptions & { blur?: number } = {}): MeshLambertMaterial {
    const material = new MeshLambertMaterial(params);
    material.onBeforeCompile = (shader) => {
      if (!params.transparent) softSun(shader);
      patch?.(shader);
      this.apply(shader, blur);
    };
    material.customProgramCacheKey = () => `ar|${blur}|${key}`;
    return material;
  }

  /**
   * Põe o ar num material do three.js que tenha `vViewPosition` (Lambert, Standard e os do jogo).
   * `blur` é quanto o céu é borrado por trás: 0 no chão, que continua na pintura; 4 ou mais no que está de pé,
   * senão o morro pintado apareceria através da pedra.
   */
  apply(shader: WebGLProgramParametersWithUniforms, blur: number): void {
    Object.assign(shader.uniforms, this.uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${AIR_GLSL}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\ngl_FragColor.rgb = throughAir(gl_FragColor.rgb, -vViewPosition * mat3(viewMatrix), ${blur.toFixed(1)});`);
  }
}

/**
 * Para shaders próprios, com o vetor da câmera ao ponto nos eixos do mundo, em metros: `throughAir(cor, vetor, borrado)`,
 * ou só `hazeAt(vetor)`, quanto o ar já cobriu.
 */
export const AIR_GLSL = /* glsl */ `
${SKY_GLSL}
uniform vec4 uAir; uniform vec4 uMist;
float hazeAt(vec3 ray) {
  float far = length(ray);
  float haze = pow(clamp((far - uAir.x) * uAir.y, 0.0, 1.0), uAir.z);
  // Névoa rasteira: só conta o pedaço do caminho que passa abaixo do topo dela.
  float low = uMist.x - cameraPosition.y - ray.y;
  float dip = low > 0.0 ? far * clamp(low / max(-ray.y, 0.5), 0.0, 1.0) : 0.0;
  return 1.0 - (1.0 - haze) * exp(-dip * uMist.y);
}
vec3 throughAir(vec3 color, vec3 ray, float blur) {
  float haze = hazeAt(ray);
  // Abaixo do horizonte a pintura é outro chão: o que está de pé pega a cor do ar logo acima dele.
  if (blur > 0.0) ray.y = max(ray.y, 0.035 * length(ray.xz));
  return haze > 0.003 ? mix(color, skyAt(ray, blur), haze) : color;
}
`;

const screen = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));

export interface PlateOptions {
  air: Air;
  /** GLSL de `vec2 drift(vec2 uv)`: para onde e com que pressa as nuvens andam, em larguras do céu por segundo. */
  drift?: string;
}

/** Céu pintado em volta da câmera: `ceu-<nível>.webp`, na pasta do mundo. É desenhado por último e só onde não há nada na frente. */
export class PlateSky implements Part {
  readonly root: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly time = { value: 0 };

  constructor(private readonly tier: Tier, private readonly assets: Assets, private readonly options: PlateOptions) {
    const drift = tier > 0 ? options.drift : undefined;
    const material = new ShaderMaterial({
      depthWrite: false,
      uniforms: { ...options.air.uniforms, uTime: this.time },
      vertexShader: /* glsl */ `
        varying vec3 vRay;
        void main() {
          gl_Position = vec4(position.xy, 1.0, 1.0);
          vRay = vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0) * mat3(viewMatrix);
        }`,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        varying vec3 vRay;
        ${drift ? `uniform float uTime;\n${drift}` : ''}
        void main() {
          vec2 uv = plateAt(vRay);
          ${drift ? DRIFT : 'vec3 c = textureLod(uPlate, uv, 0.0).rgb;'}
          gl_FragColor = vec4(unfilm(c), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.root = new Mesh(screen, material);
    this.root.frustumCulled = false;
    this.root.renderOrder = 5;
  }

  async load(): Promise<void> {
    const map = await this.assets.texture(`ceu-${this.tier}.webp`, { color: true });
    map.wrapS = MirroredRepeatWrapping;
    map.wrapT = ClampToEdgeWrapping;
    map.minFilter = LinearMipmapLinearFilter;
    this.options.air.uniforms.uPlate.value = map;
  }

  update({ dt }: { dt: number }): void {
    this.time.value = (this.time.value + dt) % 3600;
  }
}

/** As nuvens escorregam em duas cópias defasadas que se revezam: o movimento não para e a pintura nunca se estica demais. */
const DRIFT = /* glsl */ `
  vec2 run = drift(uv) * 16.0;
  float a = fract(uTime / 16.0), b = fract(a + 0.5);
  vec3 c = mix(textureLod(uPlate, uv - run * (a - 0.5), 0.0).rgb, textureLod(uPlate, uv - run * (b - 0.5), 0.0).rgb, abs(a * 2.0 - 1.0));
`;
