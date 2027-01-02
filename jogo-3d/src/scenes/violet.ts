import { CustomBlending, LinearFilter, MathUtils, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, VideoTexture, type Quaternion, type Texture } from 'three';
import type { Assets } from '../worlds/kit/assets';
import { Clip } from './clip';
import type { Kit } from './kit';
import { WIDE } from './room';

/**
 * A Violet flutuando. É um vídeo que guarda a cor em cima e a cobertura embaixo: o pelo e o vidro do capacete se
 * misturam com o que estiver atrás. Antes de o vídeo tocar, ou se o aparelho não deixar, fica o primeiro quadro.
 */
export class Violet extends Mesh<PlaneGeometry, ShaderMaterial> {
  private readonly clip = new Clip(['violet.mp4'], true);
  private film?: VideoTexture;
  private playing = false;
  private time = 0;

  constructor(private readonly assets: Assets) {
    super(
      new PlaneGeometry(WIDE, 1),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: { uStill: { value: null }, uFilm: { value: null }, uMix: { value: 0 }, uLight: { value: 1 } },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = vec2(uv.x, 1.0 - uv.y);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: FRAGMENT,
      }),
    );
    this.frustumCulled = false;
    this.renderOrder = 5;
  }

  /** Espera só a imagem; o vídeo entra quando chegar. */
  async load(kit: Kit): Promise<void> {
    const still = this.assets.texture('violet.webp').then(smooth);
    this.material.uniforms.uStill.value = this.material.uniforms.uFilm.value = await kit.upload(still);
    void this.clip.load().then(() => this.clip.open(), () => {});
  }

  play(): void {
    this.clip.play();
    if (this.film) return;
    this.clip.onFrame(() => {
      this.film = smooth(new VideoTexture(this.clip.video));
      this.film.flipY = false;
      // O quadro já chegou: sem isto a textura ficaria vazia até o próximo, e ela piscaria ao começar a se mexer.
      this.film.needsUpdate = true;
      this.material.uniforms.uFilm.value = this.film;
      this.playing = true;
    });
  }

  pause(): void {
    this.clip.pause();
  }

  /** Virada para a câmera, com um balanço lento por cima do movimento do vídeo. */
  face(eye: Quaternion, dt: number, calm: boolean): void {
    this.time += dt;
    const u = this.material.uniforms;
    u.uMix.value = MathUtils.damp(u.uMix.value, this.playing ? 1 : 0, 8, dt);
    this.quaternion.copy(eye);
    if (!calm) this.rotateZ(0.035 * Math.sin(this.time * 0.31) + 0.015 * Math.sin(this.time * 0.73));
  }

  dispose(): void {
    this.clip.dispose();
    this.film?.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** Sem mipmaps: fazê-los a cada quadro do vídeo custaria mais do que as quatro leituras do shader. */
function smooth<T extends Texture>(map: T): T {
  map.minFilter = map.magFilter = LinearFilter;
  map.generateMipmaps = false;
  return map;
}

/** ACES ao contrário: a imagem já vem com a cor final, e a cena passa tudo pela curva do filme. */
export const UNFILM = /* glsl */ `
vec3 unfilm(vec3 c) {
  const mat3 OUT = mat3(0.643038, 0.059269, 0.005962, 0.311187, 0.931436, 0.063929, 0.045775, 0.009295, 0.930118);
  const mat3 IN = mat3(1.764741, -0.147028, -0.036337, -0.675778, 1.160252, -0.162436, -0.088963, -0.013224, 1.198773);
  vec3 y = clamp(OUT * c, 0.0, 0.985);
  vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y;
  vec3 v = (sqrt(b * b + 4.0 * a * (0.000090537 + 0.238081 * y)) - b) / (2.0 * a);
  return clamp(IN * v * 0.6, 0.0, 7.0);
}
vec3 linear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uStill, uFilm;
uniform float uMix, uLight;
varying vec2 vUv;
${UNFILM}
// Quatro leituras espalhadas pelo pixel: em tela pequena o pelo não tremula.
vec3 read(sampler2D map, vec2 uv, vec2 a, vec2 b) {
  return 0.25 * (texture2D(map, uv + a).rgb + texture2D(map, uv - a).rgb + texture2D(map, uv + b).rgb + texture2D(map, uv - b).rgb);
}
void main() {
  vec2 uv = vec2(vUv.x, vUv.y * 0.5), x = dFdx(uv), y = dFdy(uv);
  vec2 a = 0.375 * x + 0.125 * y, b = -0.125 * x + 0.375 * y;
  // As duas metades não se encostam.
  uv.y = clamp(uv.y, 0.002, 0.498);
  vec2 low = uv + vec2(0.0, 0.5);
  vec3 color = mix(read(uStill, uv, a, b), read(uFilm, uv, a, b), uMix);
  float cover = mix(read(uStill, low, a, b).g, read(uFilm, low, a, b).g, uMix);
  // O preto do vídeo oscila um ou dois tons: sem este corte o quadrado dele apareceria no céu.
  color = max(color - 0.012, 0.0) / 0.988;
  cover = max(cover - 0.012, 0.0) / 0.988;
  gl_FragColor = vec4((unfilm(linear(color)) - unfilm(vec3(0.0))) * uLight, cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
