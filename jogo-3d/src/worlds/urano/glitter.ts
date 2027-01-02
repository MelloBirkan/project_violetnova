import { AdditiveBlending, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';

/** Cristaizinhos em volta da câmera, por nível de qualidade. */
const COUNT: Record<Tier, number> = { 0: 70, 1: 130, 2: 190 };
/** Lados da caixa que eles enchem, em metros: ela anda com a câmera, e quem sai por trás volta pela frente. */
const BOX = [34, 17, 64];
/** Segundos entre dois brilhos do mesmo cristal. */
const CYCLE = 2.6;

/**
 * Poeira de diamante: placas de gelo soltas no ar. Cada uma só se vê no instante em que a face dela manda o sol para a câmera.
 * Perto, a pressa da nave estica o brilho num risco.
 */
export class Glitter implements Part {
  readonly root: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly uniforms = { uTime: { value: 0 }, uSpeed: { value: 0 } };

  constructor(tier: Tier) {
    const rand = rng(41);
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-1, 1, 0, -1, -1, 0, 1, 1, 0, 1, -1, 0], 3));
    g.setIndex([0, 1, 2, 2, 1, 3]);
    g.setAttribute('speck', new InstancedBufferAttribute(Float32Array.from({ length: COUNT[tier] * 4 }, rand), 4));
    g.instanceCount = COUNT[tier];
    this.root = new Mesh(g, new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.root.frustumCulled = false;
  }

  update(f: Frame): void {
    this.uniforms.uTime.value = f.time;
    this.uniforms.uSpeed.value = f.phase === 'dead' ? 0 : f.speed;
  }
}

const VERTEX = /* glsl */ `
attribute vec4 speck;
uniform float uTime, uSpeed;
varying vec3 vSpark;
void main() {
  const vec3 BOX = vec3(${BOX.map((v) => v.toFixed(1)).join(', ')});
  vec3 drift = vec3(0.35 * sin(uTime * 0.4 + speck.w * 6.3), -0.25 * uTime, 0.0);
  vec3 p = mod(speck.xyz * BOX + drift - cameraPosition, BOX) - BOX * vec3(0.5, 0.5, 1.0) + cameraPosition;
  // Um brilho por volta, curto: a placa gira, pega o sol e apaga.
  float turn = fract(uTime / ${CYCLE.toFixed(1)} * (0.7 + 0.6 * speck.y) + speck.w);
  float flash = exp(-pow((turn - 0.5) * (22.0 + 26.0 * speck.x), 2.0));
  vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.0), b = projectionMatrix * viewMatrix * vec4(p - vec3(0.0, 0.0, 0.018 * uSpeed), 1.0);
  float far = -(viewMatrix * vec4(p, 1.0)).z;
  flash *= smoothstep(4.0, 9.0, far) * smoothstep(64.0, 36.0, far) * step(0.35, p.y);
  float size = (0.011 + 0.016 * speck.z * speck.z) * (1.0 + 0.02 * far);
  // O risco vai de onde ele está a onde estava: perto, comprido; longe, um ponto.
  vec2 run = b.xy / b.w - a.xy / a.w;
  float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
  run.x *= aspect;
  run *= min(1.0, 0.05 / max(length(run), 1e-4));
  vec2 along = normalize(run + vec2(1e-5, 0.0)), wide = vec2(-along.y, along.x) * size * projectionMatrix[1][1] / far;
  vec2 off = position.y * wide + (position.x < 0.0 ? -along * length(wide) : run + along * length(wide));
  off.x /= aspect;
  gl_Position = flash < 0.02 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(a.xy / a.w + off, a.z / a.w, 1.0);
  vSpark = vec3(position.xy, flash);
}`;

const FRAGMENT = /* glsl */ `
varying vec3 vSpark;
void main() {
  float d = length(vSpark.xy);
  float glow = exp(-4.0 * d * d) * vSpark.z * smoothstep(1.0, 0.7, d);
  gl_FragColor = vec4(vec3(2.4, 2.9, 3.0) * glow, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
