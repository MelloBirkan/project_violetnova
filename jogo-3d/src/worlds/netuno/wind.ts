import { BufferGeometry, CustomBlending, Float32BufferAttribute, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Uint16BufferAttribute, Vector2, Vector3, Vector4 } from 'three';
import type { Frame, Part, Tier } from '../../render/types';
import { rng } from '../../sim/rng';

/** Metros em volta da câmera em que as agulhas existem: largura, altura e para a frente. */
const BOX = [46, 20, 64];
/** Segundos até a última lasca de um portal partido sumir, e quanto o ar as freia, por segundo. */
const LIFE = 2.6;
const DRAG = 1.6;
/** Grãos da faixa que corta o céu, em cada nível. */
const DUST = [260, 620, 1400];

/**
 * Cada grão é uma tira fina, da cabeça até onde ele estava um instante atrás, como num filme. Tira, e não ponto: um risco
 * comprido num ponto pagaria um quadrado inteiro de tela.
 */
const STREAK = /* glsl */ `
attribute vec4 seed; attribute vec2 corner;
uniform float uTime, uView, uSpeed; uniform vec3 uEye;
varying vec4 vInk; varying vec3 vAt;
void streak(vec3 at, vec3 pace, float r, vec4 ink) {
  vec4 a = projectionMatrix * viewMatrix * vec4(at, 1.0);
  vec4 b = projectionMatrix * viewMatrix * vec4(at - (pace + vec3(0.0, 0.0, uSpeed)) * 0.02, 1.0);
  if (a.w < 1.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float wide = projectionMatrix[1][1] / projectionMatrix[0][0];
  vec2 run = (a.xy / a.w - b.xy / b.w) * vec2(wide, 1.0);
  float len = length(run);
  run = len > 1e-5 ? run / len : vec2(0.0, 1.0);
  // Nunca mais fina que um ponto da tela: o que falta de largura sai do brilho. O que é mais largo que comprido é um tufo redondo.
  float want = r * uView * projectionMatrix[1][1] / a.w;
  float still = len * uView > want ? 0.0 : 1.0, px = max(want, 1.1 + 0.8 * still);
  vec4 end = corner.y > 0.5 ? a : b;
  vec2 off = (vec2(-run.y, run.x) * corner.x + run * (corner.y * 2.0 - 1.0)) * px / uView;
  gl_Position = end + vec4(off / vec2(wide, 1.0) * end.w, 0.0, 0.0);
  vAt = vec3(corner, still);
  vInk = ink * min(1.0, want / px);
}
`;

const INK = /* glsl */ `
varying vec4 vInk; varying vec3 vAt;
void main() {
  float y = 2.0 * vAt.y - 1.0, round_ = max(0.0, 1.0 - vAt.x * vAt.x - y * y);
  float spot = vAt.z > 0.5 ? round_ * round_ : (1.0 - vAt.x * vAt.x) * vAt.y * sqrt(max(0.0, 1.0 - vAt.y * vAt.y * vAt.y));
  gl_FragColor = vec4(vInk.rgb, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb, vInk.a) * spot;
}
`;

/** O vento mais forte do Sistema Solar: agulhas de gelo em rajadas, a faixa de gelo miúdo que corta o céu, a neve que corre dos portais e as lascas de um portal partido. */
export class Wind implements Part {
  readonly root = new Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uView: { value: 1 },
    uSpeed: { value: 0 },
    uEye: { value: new Vector3() },
    uFrom: { value: new Vector3() },
    uAge: { value: LIFE },
    uPush: { value: 0 },
    /** Os dois próximos portais: altura do vão, z no mundo, nada e quanto já apareceu. */
    uGates: { value: [new Vector4(), new Vector4()] },
  };
  private readonly chips: Mesh;

  constructor(tier: Tier) {
    const box = BOX.map((m) => m.toFixed(1)).join(', ');
    this.root.add(
      this.streaks([90, 190, 320][tier], /* glsl */ `
        void main() {
          const vec3 BOX = vec3(${box});
          vec3 low = vec3(uEye.x - BOX.x * 0.5, max(0.1, uEye.y - BOX.y * 0.55), uEye.z - BOX.z);
          vec3 pace = vec3(1.5 * sin(seed.x * 40.0), -0.8, 34.0 + 16.0 * seed.w);
          vec3 at = low + mod(seed.xyz * BOX + pace * uTime - low, BOX);
          // A rajada chega em ondas: entre uma e outra sobram poucas agulhas.
          float gust = 0.5 + 0.5 * sin(at.z * 0.045 - uTime * 2.1 + 1.6 * sin(uTime * 0.37));
          float lit = smoothstep(seed.w - 0.1, seed.w + 0.1, 0.12 + 0.8 * gust * gust);
          // No meio da tela, onde o vão aparece, o ar fica limpo.
          vec4 c = projectionMatrix * viewMatrix * vec4(at, 1.0);
          vec2 s = c.xy / max(c.w, 0.1);
          lit *= 0.08 + 0.92 * smoothstep(0.35, 0.95, length(s * vec2(0.9, 1.0)));
          // Contra o céu escuro todo risco salta aos olhos: ali só passam uns poucos.
          lit *= 1.0 - 0.8 * smoothstep(-0.1, 0.3, s.y);
          float deep = uEye.z - at.z;
          lit *= smoothstep(4.0, 9.0, deep) * (1.0 - smoothstep(0.5, 1.0, deep / BOX.z));
          streak(at, pace, 0.006 + 0.012 * seed.y * seed.y, vec4(vec3(0.5, 0.74, 1.1) * (0.5 + 1.1 * seed.y), 0.15) * lit);
        }`),
      this.streaks(DUST[tier], /* glsl */ `
        void main() {
          // A faixa corre do alto, à direita, até o horizonte. Ela anda com a câmera: está longe demais para se ver passar.
          // Um em cada dezesseis é poeira fina demais para se ver grão a grão: só o clarão dela, por igual ao longo da faixa.
          float haze = step(mod(floor(seed.x * ${DUST[tier].toFixed(1)}), 16.0), 0.5);
          float t = fract(seed.x + uTime * (0.006 + 0.01 * mix(seed.y, 0.5, haze)));
          vec2 luck = vec2(fract(seed.y * 37.0) + fract(seed.z * 91.0) + fract(seed.w * 53.0), fract(seed.z * 29.0) + fract(seed.w * 71.0) + fract(seed.y * 83.0)) - 1.5;
          float loose = mix(0.03, 0.09, t * t) * (haze > 0.5 ? 0.45 : seed.w > 0.85 ? 3.0 : 1.0);
          vec3 way = normalize(mix(vec3(0.16, 0.0, -1.0), vec3(0.98, 0.72, -1.0), t) + vec3(luck.x, -luck.x * 1.2 + luck.y * 0.5, 0.0) * loose);
          float far = mix(330.0, 150.0, t);
          float big = pow(fract(seed.w * 17.0), 14.0);
          float twinkle = 0.65 + 0.35 * sin(uTime * (1.5 + 4.0 * seed.z) + seed.x * 90.0);
          float lit = smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.85, 1.0, t));
          vec3 ink = mix(vec3(0.12, 0.4, 1.1), vec3(0.6, 0.85, 1.2), big) * (0.9 + 1.6 * big) * twinkle;
          streak(uEye + way * far, vec3(0.0, 0.0, -uSpeed), far * mix(0.001 + 0.0017 * big, 0.035 + 0.03 * seed.y, haze), vec4(mix(ink, vec3(0.09, 0.31, 0.85) * ${[0.04, 0.02, 0.014][tier]}, haze), 0.0) * lit);
        }`),
      this.streaks([60, 130, 220][tier], /* glsl */ `
        uniform vec4 uGates[2];
        void main() {
          vec4 gate = uGates[seed.w < 0.5 ? 0 : 1];
          float luck = fract(seed.w * 2.0), kind = fract(seed.w * 64.0);
          // A neve sai das bancadas, em cima e dos lados da janela, nunca de dentro dela.
          float x = seed.x * 2.0 - 1.0;
          vec3 from = luck < 0.6 ? vec3(x * 11.0, 4.0 + 10.0 * seed.y, 2.2) : vec3(sign(x) * (8.0 + 6.0 * abs(x)), 13.0 * seed.y - 9.0, 4.5);
          float t = fract(uTime * (0.5 + 0.35 * kind) + seed.z), s = 1.5 * t;
          bool mist = kind > 0.72;
          // Ela se solta devagar e logo o vento a leva para trás.
          vec3 pace = vec3(1.2 * sin(seed.x * 50.0), 1.4 - 2.2 * t, 2.0 + 20.0 * t);
          vec3 at = vec3(from.x, gate.x + from.y, gate.y + from.z) + vec3(pace.x * s, 1.2 * t - 1.4 * t * t, 2.0 * s + 6.5 * s * s);
          float gust = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(uTime * 1.3 + gate.y * 0.7 + from.x * 0.3), 2.0);
          float lit = gate.w * gust * smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.45, 1.0, t)) * smoothstep(4.0, 11.0, uEye.z - at.z);
          streak(at, pace, mist ? 0.25 + 0.9 * t : 0.012 + 0.03 * seed.y * seed.y, mist ? vec4(0.009, 0.016, 0.03, 0.07) * lit : vec4(vec3(0.42, 0.6, 0.9), 0.6) * lit);
        }`),
      (this.chips = this.streaks([60, 130, 240][tier], /* glsl */ `
        uniform vec3 uFrom; uniform float uAge, uPush;
        void main() {
          const float K = ${DRAG.toFixed(2)};
          vec3 luck = seed.xyz - 0.5;
          vec3 from = uFrom + luck.zxy * vec3(9.0, 7.0, 3.0);
          float t = max(0.0, uAge - 0.14 * seed.w);
          vec3 v = luck * vec3(26.0, 20.0, 16.0) + vec3(0.0, 3.0, 2.0 - uPush * 0.5);
          // O vento toma conta: a lasca perde o impulso do golpe e vai embora para trás.
          float eased = (1.0 - exp(-K * t)) / K;
          vec3 wind = vec3(0.0, -2.2, 16.0);
          vec3 at = from + v * eased + wind * (t - eased), pace = mix(wind, v, exp(-K * t));
          float glint = 0.35 + 0.65 * pow(abs(sin(uAge * (5.0 + 9.0 * seed.w) + seed.x * 30.0)), 3.0);
          float lit = glint * (1.0 - smoothstep(${(LIFE * 0.5).toFixed(2)}, ${LIFE.toFixed(2)}, uAge)) * step(0.001, t);
          streak(at, pace, 0.02 + 0.06 * pow(fract(seed.w * 17.0), 3.0), vec4(vec3(0.45, 0.8, 1.2), 0.5) * lit);
        }`)),
    );
    this.chips.visible = false;
  }

  /** Um portal se parte em `at`: o gelo miúdo salta e o vento o leva. */
  spill(at: Vector3): void {
    this.uniforms.uFrom.value.copy(at);
    this.uniforms.uPush.value = this.uniforms.uSpeed.value;
    this.uniforms.uAge.value = 0;
  }

  reset(): void {
    this.uniforms.uAge.value = LIFE;
  }

  update(f: Frame): void {
    const { uTime, uSpeed, uEye, uAge, uGates } = this.uniforms;
    uTime.value = f.time % 1800;
    uSpeed.value = f.phase === 'dead' ? 0 : f.speed;
    uEye.value.copy(f.camera.position);
    uAge.value = Math.min(LIFE, uAge.value + f.dt);
    this.chips.visible = uAge.value < LIFE;
    let k = 0;
    // O portal que a câmera ainda não cruzou continua soltando neve. Ao longe ela nasce aos poucos.
    for (const g of f.gates) if (k < 2 && -g.z < f.camera.position.z) uGates.value[k++].set(g.y, -g.z, 0, Math.min(1, Math.max(0, (110 - f.camera.position.z - g.z) / 40)));
    for (; k < 2; k++) uGates.value[k].w = 0;
  }

  private streaks(count: number, main: string): Mesh {
    const rand = rng(count);
    const seed = new Float32Array(count * 16);
    // Os quatro cantos da tira dividem a mesma sorte. O primeiro número anda em ordem: assim nada se amontoa.
    for (let i = 0; i < count; i++) {
      const luck = [(i + rand()) / count, rand(), rand(), rand()];
      for (let k = 0; k < 4; k++) seed.set(luck, i * 16 + k * 4);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('seed', new Float32BufferAttribute(seed, 4));
    geometry.setAttribute('corner', new Float32BufferAttribute(Array.from({ length: count }, () => [-1, 0, 1, 0, -1, 1, 1, 1]).flat(), 2));
    geometry.setIndex(new Uint16BufferAttribute(Array.from({ length: count }, (_, i) => [0, 2, 1, 1, 2, 3].map((k) => i * 4 + k)).flat(), 1));
    const material = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: `${STREAK}\n${main}`,
      fragmentShader: INK,
      transparent: true,
      depthWrite: false,
      // Premultiplicado: o brilho soma luz e o pouco de alfa tapa o que está atrás.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    const size = new Vector2();
    mesh.onBeforeRender = (renderer) => (this.uniforms.uView.value = renderer.getDrawingBufferSize(size).y / 2);
    return mesh;
  }
}
