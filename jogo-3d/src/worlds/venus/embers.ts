import { BufferGeometry, CustomBlending, Float32BufferAttribute, Group, OneFactor, OneMinusSrcAlphaFactor, Points, ShaderMaterial, Vector2, Vector3, type IUniform } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';
import { FIRE } from './fire';

/** Metros em volta da câmera em que as cinzas existem: largura, altura e para a frente. */
const BOX = [34, 13, 64];
/** Segundos até a última gota de lava apagar. */
const LIFE = 3.2;
/** Quanto o ar freia uma gota de lava, por segundo. Ela é pesada: bem menos que o pó. */
const DRAG = 0.6;

/** Pontinho que vira risco na direção em que corre na tela, como num filme: `world` é onde está, `pace` a pressa e `r` o raio. */
const STREAK = /* glsl */ `
attribute vec4 seed;
uniform float uView; uniform float uSpeed;
varying vec4 vInk; varying vec3 vRun;
void streak(vec3 world, vec3 pace, float r, vec4 ink) {
  vec4 eye = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * eye;
  float want = r * uView * projectionMatrix[1][1] / gl_Position.w;
  float px = max(want, 1.4);
  vec4 next = projectionMatrix * (eye + viewMatrix * vec4((pace + vec3(0.0, 0.0, uSpeed)) * 0.022, 0.0));
  vec2 run = (next.xy / next.w - gl_Position.xy / gl_Position.w) * vec2(projectionMatrix[1][1] / projectionMatrix[0][0], 1.0) * uView;
  float len = max(length(run), 0.001);
  float stretch = min(1.0 + len / px, 14.0);
  vRun = vec3(run / len, stretch);
  gl_PointSize = min(px * stretch * 2.0, 0.2 * uView);
  vInk = ink * min(1.0, want * want / 1.96 + 0.2) / sqrt(stretch);
  if (gl_Position.w < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const INK = /* glsl */ `
varying vec4 vInk; varying vec3 vRun;
void main() {
  vec2 p = vec2(gl_PointCoord.x, 1.0 - gl_PointCoord.y) * 2.0 - 1.0;
  p = vec2(dot(p, vRun.xy), dot(p, vec2(-vRun.y, vRun.x)) * vRun.z);
  float spot = exp(-5.0 * dot(p, p)) - 0.007;
  if (spot <= 0.0) discard;
  gl_FragColor = vec4(vInk.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // A brasa só soma luz; a cinza também tapa o que está atrás.
  gl_FragColor = vec4(gl_FragColor.rgb, vInk.a) * spot;
}
`;

/** Cinza e brasas finas no ar, e as gotas de lava que saltam de um portal partido. */
export class Embers implements Part {
  readonly root = new Group();
  private readonly uniforms = {
    uSpeed: { value: 0 },
    uView: { value: 1 },
    uEye: { value: new Vector3() },
    uFrom: { value: new Vector3() },
    uAge: { value: LIFE },
    uPush: { value: 0 },
  };
  private readonly drops: Points;

  constructor(tier: Tier, gravity: number, private readonly time: IUniform<number>) {
    const size = BOX.map((m) => m.toFixed(1)).join(', ');
    this.root.add(
      this.points([30, 70, 120][tier], /* glsl */ `
        uniform vec3 uEye;
        void main() {
          const vec3 BOX = vec3(${size});
          vec3 corner = vec3(uEye.x - BOX.x * 0.5, 0.3, uEye.z + 3.0 - BOX.z);
          vec3 wind = vec3(1.3, 0.3, 0.6) * (0.5 + seed.w);
          vec3 at = corner + mod(seed.xyz * BOX + wind * uTime - corner, BOX);
          at += 0.35 * sin(uTime * vec3(1.1, 1.7, 0.9) * (0.6 + seed.w) + seed.zxy * 40.0);
          float near = smoothstep(1.5, 5.0, uEye.z - at.z) * (1.0 - smoothstep(0.6, 1.0, (uEye.z - at.z) / BOX.z));
          bool lit = seed.w > 0.62;
          float flick = 0.75 + 0.25 * sin(uTime * 7.0 + seed.x * 90.0);
          vec4 ink = lit ? vec4(ember(0.5 + 0.4 * seed.y) * flick, 0.0) : vec4(vec3(0.34, 0.17, 0.065) * 0.6, 0.6);
          streak(at, wind, lit ? 0.036 : 0.02 + 0.04 * seed.y * seed.y, ink * near);
        }`),
      (this.drops = this.points([40, 80, 140][tier], /* glsl */ `
        uniform vec3 uFrom; uniform float uAge; uniform float uPush;
        void main() {
          const float K = ${DRAG.toFixed(2)};
          const float G = ${gravity.toFixed(3)};
          vec3 luck = seed.xyz - 0.5;
          // A trinca corre: quem está longe do golpe salta um pouco depois.
          vec3 from = uFrom + luck.zxy * vec3(10.0, 8.0, 3.0);
          float t = max(0.0, uAge - 0.16 * seed.w);
          vec3 v = luck * vec3(19.0, 11.0, 12.0) + vec3(0.0, 4.0, 1.0 - uPush * 0.4);
          float slow = (1.0 - exp(-K * t)) / K;
          vec3 at = from + v * slow - vec3(0.0, G * (t - slow) / K, 0.0);
          vec3 pace = v * exp(-K * t) - vec3(0.0, G * slow, 0.0);
          // No chão ela fica, brilha mais um instante e apaga.
          if (at.y < 0.08) { at.y = 0.08; pace = vec3(0.0); }
          float heat = exp(-t * (0.7 + 1.5 * seed.w)) * (1.0 - smoothstep(${(LIFE * 0.6).toFixed(2)}, ${LIFE.toFixed(2)}, uAge));
          streak(at, pace, 0.035 + 0.11 * pow(fract(seed.w * 17.0), 3.0), vec4(ember(heat) * 1.6, 0.0) * smoothstep(0.02, 0.12, heat));
        }`)),
    );
    this.drops.visible = false;
  }

  /** O portal se parte em `at`: a lava das fendas espirra. */
  spill(at: Vector3): void {
    this.uniforms.uFrom.value.copy(at);
    this.uniforms.uPush.value = this.uniforms.uSpeed.value;
    this.uniforms.uAge.value = 0;
  }

  reset(): void {
    this.uniforms.uAge.value = LIFE;
  }

  update(f: Frame): void {
    const { uSpeed, uEye, uAge } = this.uniforms;
    uSpeed.value = f.phase === 'dead' ? 0 : f.speed;
    uEye.value.copy(f.camera.position);
    uAge.value = Math.min(LIFE, uAge.value + f.dt);
    this.drops.visible = uAge.value < LIFE;
  }

  private points(count: number, main: string): Points {
    const rand = rng(count);
    const geometry = new BufferGeometry();
    geometry.setAttribute('seed', new Float32BufferAttribute(Float32Array.from({ length: count * 4 }, rand), 4));
    geometry.setDrawRange(0, count);
    const material = new ShaderMaterial({
      uniforms: { ...this.uniforms, uTime: this.time },
      vertexShader: `uniform float uTime;\n${FIRE}\n${STREAK}\n${main}`,
      fragmentShader: INK,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    const points = new Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 6;
    const size = new Vector2();
    points.onBeforeRender = (renderer) => (this.uniforms.uView.value = renderer.getDrawingBufferSize(size).y / 2);
    return points;
  }
}
