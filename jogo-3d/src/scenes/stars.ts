import {
  AdditiveBlending,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MathUtils,
  Mesh,
  NoBlending,
  ShaderMaterial,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Color,
} from 'three';
import { SCREEN } from '../render/screen';
import { T } from './framing';

/** Uma estrela: onde está, a cor, o raio na tela em pontos de CSS e, se tiver, o tamanho do brilho em cruz. */
export interface Star {
  /** No céu, em frações da tela a partir do canto de cima; no túnel da viagem, em metros. */
  readonly at: readonly [number, number, number];
  readonly color: readonly [number, number, number];
  readonly size: number;
  readonly cross?: number;
}

const CORNERS = new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3);

/**
 * Estrelas num desenho só. Cada uma é um traço com a ponta redonda: parada, ele não tem comprimento e vira um ponto;
 * na viagem ele estica para trás, e quando a nave freia cada risco encolhe na própria estrela.
 */
export class Stars extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  constructor(stars: readonly Star[], depth = 0) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', CORNERS);
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(stars.flatMap((s) => [...s.at])), 3));
    geometry.setAttribute('aColor', new InstancedBufferAttribute(new Float32Array(stars.flatMap((s) => [...s.color])), 3));
    geometry.setAttribute('aSize', new InstancedBufferAttribute(new Float32Array(stars.flatMap((s, i) => [s.size, s.cross ?? 0, (i * 0.618) % 1])), 3));
    super(
      geometry,
      new ShaderMaterial({
        // Com os opacos: os planetas vêm depois e as cobrem.
        blending: AdditiveBlending,
        depthTest: false,
        depthWrite: false,
        defines: depth ? { DEPTH: depth.toFixed(1) } : { SPREAD: T.toFixed(5) },
        uniforms: { uView: { value: new Vector2() }, uDot: { value: 1 }, uGrow: { value: 1 }, uGone: { value: 0 }, uTrail: { value: 0 }, uTime: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    this.frustumCulled = false;
  }

  /** Tamanho da tela em pontos de CSS e quantos pontos de verdade cabem em cada um. */
  fit(width: number, height: number, dot: number): void {
    const u = this.material.uniforms;
    u.uView.value.set(width, height);
    u.uDot.value = dot;
    // Numa tela grande as estrelas crescem um pouco, para o céu não ficar mais vazio que no celular.
    u.uGrow.value = MathUtils.clamp(Math.sqrt(width * height) / 1100, 0.85, 1.6);
  }

  /** `gone`: quanto a nave já andou; `trail`: comprimento dos riscos. */
  set(time: number, gone = 0, trail = 0): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uGone.value = gone;
    u.uTrail.value = trail;
  }
}

/** Sorteia um tom de estrela: quase todas brancas e azuladas, um bom tanto vermelhas, como na arte do jogo. */
export function tint(random: () => number): [number, number, number] {
  const kind = random();
  if (kind < 0.36) return [1, 0.13, 0.17];
  if (kind < 0.62) return [0.4, 0.62, 1];
  if (kind < 0.72) return [1, 0.72, 0.5];
  return [0.86, 0.92, 1];
}

/** Céu espalhado um pouco além da tela, porque a câmera vira: poucas estrelas fortes e muitas fracas. */
export function field(random: () => number, count: number): Star[] {
  return Array.from({ length: count }, () => {
    const big = random() ** 7;
    const force = 0.13 + 0.3 * random() ** 3 + 0.9 * big;
    const [r, g, b] = tint(random);
    return { at: [random() * 2 - 0.5, random() * 1.6 - 0.3, 0], color: [r * force, g * force, b * force], size: 0.62 + 0.9 * big };
  });
}

const VERTEX = /* glsl */ `
attribute vec3 aAt, aColor, aSize;
uniform vec2 uView;
uniform float uDot, uGrow, uGone, uTrail, uTime;
varying vec2 vAt;
varying vec3 vColor;
varying vec3 vShape;
void main() {
  float fade = 1.0;
  #ifdef DEPTH
    vec3 head = aAt;
    head.z = mod(head.z + uGone, DEPTH) - DEPTH;
    // Nasce apagada no fundo e some antes de passar pela câmera.
    fade = smoothstep(0.0, 0.18, 1.0 + head.z / DEPTH) * smoothstep(0.3, 4.0, -head.z);
  #else
    // Tão longe que não anda com a câmera. O céu em pé e o deitado têm as mesmas estrelas, na forma de cada tela.
    vec3 head = vec3(vec2(uView.x / uView.y, -1.0) * (aAt.xy * 2.0 - 1.0) * SPREAD, -1.0) * 900.0;
  #endif
  vec3 tail = head - vec3(0.0, 0.0, uTrail);
  vec4 a = projectionMatrix * modelViewMatrix * vec4(head, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(tail, 1.0);
  vec2 from = b.xy / b.w * uView * 0.5, to = a.xy / max(a.w, 0.01) * uView * 0.5;
  vec2 line = to - from;
  float len = length(line);
  vec2 along = len > 0.01 ? line / len : vec2(1.0, 0.0);
  // Menor que um ponto da tela, a estrela piscaria ao andar: ela nunca encolhe abaixo dele, só perde força.
  float full = aSize.x * uGrow, cross = aSize.y * uGrow;
  float size = max(full, 0.62 / uDot);
  float wide = max(size * 3.0, cross);
  vAt = vec2(position.x * (len * 0.5 + wide), position.y * wide);
  vec2 p = (from + to) * 0.5 + along * vAt.x + vec2(-along.y, along.x) * vAt.y;
  // O risco espalha a mesma luz por um caminho maior.
  float twinkle = 1.0 + 0.22 * sin(uTime * (0.7 + aSize.z * 1.9) + aSize.z * 40.0) * step(0.9, aSize.x);
  vColor = aColor * fade * twinkle * (full * full) / (size * size) * (0.16 + 0.84 * size / (size + len * 0.25));
  vShape = vec3(size, len * 0.5, cross);
  gl_Position = vec4(p / (uView * 0.5), 0.0, a.w > 0.0 ? 1.0 : -1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec3 vColor;
varying vec3 vShape;
void main() {
  vec2 d = vec2(max(abs(vAt.x) - vShape.y, 0.0), vAt.y);
  // O risco é cheio na estrela e se apaga para trás, como numa foto; parada, ela não tem rastro.
  float drawn = vShape.y / (vShape.y + vShape.x);
  float ago = clamp(0.5 - 0.5 * vAt.x / (vShape.y + vShape.x), 0.0, 1.0) * drawn;
  d.y *= 1.0 + 0.7 * ago;
  float glow = exp(-dot(d, d) / (vShape.x * vShape.x)) * (1.0 + 0.9 * drawn) * (1.0 - ago) * (1.0 - ago);
  vec3 color = vColor * glow;
  if (vShape.z > 0.0) {
    vec2 q = abs(vAt);
    float cross = exp(-q.y * 2.4 - q.x * 6.5 / vShape.z) + exp(-q.x * 2.4 - q.y * 6.5 / vShape.z);
    vec2 edge = smoothstep(1.0, 0.6, q / vShape.z);
    color = color * 2.0 + vec3(glow * 0.3) + vColor * (cross + 0.16 * exp(-length(q) * 11.0 / vShape.z)) * edge.x * edge.y;
  }
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** O fundo: quase preto, com um sopro de névoa. `haze` é a cor da névoa e `from` é de que lado ela vem. */
export class Backdrop extends Mesh<BufferGeometry, ShaderMaterial> {
  constructor(base: Color, haze: Color, from: Vector3, cloud: Color) {
    super(
      SCREEN,
      new ShaderMaterial({
        blending: NoBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: { uBase: { value: base }, uHaze: { value: haze }, uFrom: { value: from.clone().normalize() }, uCloud: { value: cloud } },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            mat4 back = inverse(projectionMatrix * modelViewMatrix);
            vec4 a = back * vec4(position.xy, 0.5, 1.0), b = back * vec4(position.xy, 1.0, 1.0);
            vDir = b.xyz / b.w - a.xyz / a.w;
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uBase, uHaze, uFrom, uCloud;
          varying vec3 vDir;
          float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
          float noise(vec3 p) {
            vec3 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            vec4 near = vec4(hash(i), hash(i + vec3(1, 0, 0)), hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)));
            vec4 far = vec4(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)));
            vec4 m = mix(near, far, f.z);
            return mix(mix(m.x, m.y, f.x), mix(m.z, m.w, f.x), f.y);
          }
          void main() {
            vec3 d = normalize(vDir);
            float n = noise(d * 3.1 + 7.0) * 0.55 + noise(d * 6.7 + 3.0) * 0.3 + noise(d * 15.0) * 0.15;
            float side = exp(-23.0 * (1.0 - dot(d, uFrom)));
            vec3 color = uBase + uHaze * side * (0.75 + 0.5 * n) + uCloud * smoothstep(0.3, 0.8, n) * smoothstep(-0.3, 0.1, d.y);
            gl_FragColor = vec4(color, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            // Num escuro liso assim os 256 tons da tela apareceriam como degraus. Com a lente completa, quem cuida disso é o grão dela.
            #ifdef TONE_MAPPING
              gl_FragColor.rgb += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0;
            #endif
          }`,
      }),
    );
    this.frustumCulled = false;
    this.renderOrder = -20;
  }
}
