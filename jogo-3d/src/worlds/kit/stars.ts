import { BufferGeometry, Color, Float32BufferAttribute, MathUtils, Points, ShaderMaterial } from 'three';
import { rng } from '../../sim/rng';

const { degToRad, lerp } = MathUtils;

/** Um astro com nome: graus para a direita e acima do horizonte, largura em pixels de tela comum e cor. */
export interface Planet {
  az: number;
  el: number;
  size: number;
  color: Color;
}

interface StarsOptions {
  seed: number;
  count: number;
  /** Quanto as estrelas brilham. */
  light?: number;
  planets?: readonly Planet[];
}

/** Ao lado do chão no sol quase toda estrela some: sobram poucas e fracas, no pedaço do céu que a câmera vê. */
export function makeStars({ seed, count, light = 1, planets = [] }: StarsOptions): Points<BufferGeometry, ShaderMaterial> {
  const rand = rng(seed);
  const position: number[] = [];
  const color: number[] = [];
  const size = [...Array<number>(count).fill(1.5), ...planets.map((p) => p.size)];
  const c = new Color();
  const [warm, white, blue] = [new Color(1, 0.84, 0.68), new Color(1, 0.98, 0.95), new Color(0.78, 0.87, 1)];
  const [low, high] = [Math.sin(degToRad(-2)), Math.sin(degToRad(46))];
  for (let i = 0; i < count; i++) {
    const a = degToRad((rand() - 0.5) * 110);
    const y = lerp(low, high, rand());
    const flat = Math.sqrt(1 - y * y) * 1000;
    position.push(Math.sin(a) * flat, y * 1000, -Math.cos(a) * flat);
    const shine = light * Math.min(0.3, 0.038 * rand() ** -0.5);
    const t = rand();
    c.lerpColors(white, t < 0.5 ? warm : blue, Math.abs(t - 0.5) * 2).multiplyScalar(shine);
    color.push(c.r, c.g, c.b);
  }
  for (const { az, el, color: own } of planets) {
    const [a, e] = [degToRad(az), degToRad(el)];
    position.push(Math.sin(a) * Math.cos(e) * 1000, Math.sin(e) * 1000, -Math.cos(a) * Math.cos(e) * 1000);
    color.push(own.r, own.g, own.b);
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(position, 3))
    .setAttribute('color', new Float32BufferAttribute(color, 3))
    .setAttribute('size', new Float32BufferAttribute(size, 1));
  const material = new ShaderMaterial({
    depthWrite: false,
    vertexColors: true,
    uniforms: { uDpr: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float size; uniform float uDpr; varying vec3 vC;
      void main() {
        // Nunca menor que 2,5 pixels do aparelho: abaixo disso a estrela some ou pisca.
        float want = size * uDpr;
        gl_PointSize = max(want, 2.5);
        vC = color * min(1.0, 0.4 + 0.6 * want / 2.5);
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vC * exp(-2.2 * dot(p, p)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const stars = new Points(geometry, material);
  stars.frustumCulled = false;
  stars.onBeforeRender = (renderer) => (material.uniforms.uDpr.value = renderer.getPixelRatio());
  return stars;
}
