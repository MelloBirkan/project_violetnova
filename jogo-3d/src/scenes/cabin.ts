import { Color, CustomBlending, LinearMipmapLinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector2, Vector4, type BufferGeometry, type Texture } from 'three';
import { SCREEN } from '../render/screen';
import type { Assets } from '../worlds/kit/assets';
import type { Kit } from './kit';
import type { Box } from './room';
import { UNFILM } from './violet';

type Rect = readonly [left: number, top: number, right: number, bottom: number];
/** A arte da cabine e onde está cada coisa nela, em pontos da própria arte. */
interface Art {
  readonly file: string;
  readonly width: number;
  readonly height: number;
  /** O que fica à vista quando a tela é mais larga que a arte: 0 mostra o topo, 1 mostra a base. */
  readonly keep: number;
  /** A tela central, onde a interface escreve. Acaba antes das patas. */
  readonly visor: Rect;
  /** Barra amarela, que enche, e a roxa. */
  readonly bars: readonly [Rect, Rect];
  readonly screens: readonly [Rect, Rect, Rect];
  /** Centro e raios do radar. */
  readonly radar: Rect;
  /** As duas patas da Violet. */
  readonly paws: Rect;
  /** O vão da janela da frente na coluna do planeta: de onde o arco acaba até onde o painel começa. */
  readonly open: readonly [top: number, bottom: number];
  /** O planeta na chegada: a coluna na arte, no meio do vão, e o raio, em frações da altura do vão. */
  readonly planet: readonly [x: number, radius: number];
}

const WIDE: Art = {
  file: 'cabine', width: 3840, height: 2160, keep: 0.8,
  visor: [1121, 1096, 2671, 1752],
  bars: [[757, 1523, 859, 1786], [909, 1523, 1008, 1786]],
  screens: [[2762, 1103, 3075, 1404], [3138, 1112, 3461, 1374], [2785, 1488, 3059, 1753]],
  radar: [2917, 1621, 112, 112],
  paws: [1467, 1830, 2338, 1830],
  open: [391, 886],
  planet: [2010, 0.45],
};
const TALL: Art = {
  file: 'cabine-pe', width: 2160, height: 3840, keep: 0.72,
  visor: [283, 2030, 1886, 2608],
  bars: [[484, 3034, 578, 3265], [629, 3034, 724, 3265]],
  screens: [[1614, 2747, 2030, 2959], [1029, 2747, 1404, 2967], [1018, 3034, 1409, 3280]],
  radar: [1206, 3158, 176, 119],
  paws: [608, 3390, 1370, 3390],
  open: [0, 1720],
  planet: [1085, 0.44],
};

const artOf = (width: number, height: number) => (width > height ? WIDE : TALL);
/** Sobra em volta, para o tremor não mostrar a beirada da arte. */
const MARGIN = 1.012;

/** Onde a arte fica na tela. Ela cobre tudo sem deformar, e o que sobra sai da tela. */
interface Fit {
  readonly scale: number;
  readonly left: number;
  readonly top: number;
}

function cover(art: Art, width: number, height: number): Fit {
  const scale = Math.max(width / art.width, height / art.height) * MARGIN;
  return { scale, left: (width - art.width * scale) / 2, top: (height - art.height * scale) * art.keep };
}

function place(art: Art, [l, t, r, b]: Rect, width: number, height: number): Box {
  const { scale, left, top } = cover(art, width, height);
  return { left: left + l * scale, top: top + t * scale, right: left + r * scale, bottom: top + b * scale };
}

/** A tela central do painel, em pontos da tela. */
export function visorAt(width: number, height: number): Box {
  const art = artOf(width, height);
  return place(art, art.visor, width, height);
}

/** O pedaço do vão da janela que aparece: em telas compridas, o alto da arte fica de fora. */
export function openAt(width: number, height: number, art = artOf(width, height)): Box {
  const [top, bottom] = art.open;
  const box = place(art, [0, top, art.width, bottom], width, height);
  return { left: Math.max(0, box.left), top: Math.max(0, box.top), right: Math.min(width, box.right), bottom: box.bottom };
}

/** Onde o planeta acaba de chegar, em pontos da tela. `size`: o raio dele comparado ao dos outros, deitado e em pé. */
export function planetAt(width: number, height: number, [wide, tall]: readonly [number, number] = [1, 1], art = artOf(width, height)) {
  const open = openAt(width, height, art);
  const { scale, left } = cover(art, width, height);
  const [x, radius] = art.planet;
  return { x: left + x * scale, y: (open.top + open.bottom) / 2, radius: radius * (open.bottom - open.top) * (art === WIDE ? wide : tall) };
}

/** A cabine da NOVA-22 vista pelos olhos da Violet, com as patas dela no painel e o espaço do lado de fora das janelas. */
export class Cabin extends Mesh<BufferGeometry, ShaderMaterial> {
  /** Onde o planeta para, em pontos da tela. */
  readonly planet = { x: 0, y: 0, radius: 0 };
  private readonly maps = new Map<Art, Texture | null>();
  private art?: Art;

  constructor(private readonly kit: Kit, private readonly assets: Assets, private readonly size?: readonly [number, number]) {
    super(
      SCREEN,
      new ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: {
          uArt: { value: null },
          uFrom: { value: new Vector2() },
          uTo: { value: new Vector2() },
          uSize: { value: new Vector2() },
          uRects: { value: Array.from({ length: 6 }, () => new Vector4()) },
          uRadar: { value: new Vector4() },
          uPaws: { value: new Vector4() },
          uGlow: { value: new Color(0) },
          uShake: { value: new Vector2() },
          uTime: { value: 0 },
          uFill: { value: 0 },
        },
        vertexShader: /* glsl */ `
          uniform vec2 uFrom, uTo;
          varying vec2 vUv;
          void main() {
            vUv = mix(uFrom, uTo, vec2(position.x, -position.y) * 0.5 + 0.5);
            gl_Position = vec4(position.xy, 0.0, 1.0);
          }`,
        fragmentShader: FRAGMENT,
      }),
    );
    this.frustumCulled = false;
    this.renderOrder = 6;
  }

  get glow(): Color {
    return this.material.uniforms.uGlow.value;
  }

  /** Traz a arte para a tela como ela está agora. Se a pessoa virar o aparelho, a outra vem quando for preciso. */
  async load(): Promise<void> {
    const { kit, maps } = this;
    const art = artOf(kit.stage.width, kit.stage.height);
    if (maps.has(art)) return;
    maps.set(art, null);
    const map = this.assets.texture(`${art.file}${kit.tier === 2 ? '' : '-leve'}.webp`).then((m) => {
      m.minFilter = LinearMipmapLinearFilter;
      return m;
    });
    maps.set(art, await kit.upload(map));
  }

  /** Ajusta tudo ao tamanho da tela. */
  fit(width: number, height: number): void {
    void this.load().then(() => this.place(width, height), () => {});
    this.place(width, height);
  }

  /** `fill`: quanto da viagem já foi, de 0 a 1. `shake`: o tremor, em alturas da arte. */
  live(time: number, fill: number, shake: number): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uFill.value = fill;
    // Duas ondas que não combinam: treme sem repetir.
    u.uShake.value.set(Math.sin(time * 31) + 0.6 * Math.sin(time * 47.3), Math.sin(time * 37.7 + 1) + 0.6 * Math.sin(time * 53.1)).multiplyScalar(shake);
  }

  private place(width: number, height: number): void {
    const want = artOf(width, height);
    const art = this.maps.get(want) ? want : this.art;
    if (!art) return;
    this.art = art;
    const u = this.material.uniforms;
    const { scale, left, top } = cover(art, width, height);
    const [w, h] = [art.width * scale, art.height * scale];
    u.uArt.value = this.maps.get(art);
    u.uFrom.value.set(-left / w, -top / h);
    u.uTo.value.set((width - left) / w, (height - top) / h);
    u.uSize.value.set(art.width / art.height, 1);
    const set = (to: Vector4, [a, b, c, d]: Rect) => to.set(a / art.width, b / art.height, c / art.width, d / art.height);
    [art.visor, ...art.bars, ...art.screens].forEach((r, i) => set(u.uRects.value[i], r));
    set(u.uRadar.value, art.radar);
    set(u.uPaws.value, art.paws);
    Object.assign(this.planet, planetAt(width, height, this.size, art));
  }
}

const FRAGMENT = /* glsl */ `
uniform sampler2D uArt;
uniform vec4 uRects[6];
uniform vec4 uRadar, uPaws;
uniform vec3 uGlow;
uniform vec2 uSize, uShake;
uniform float uTime, uFill;
varying vec2 vUv;
${UNFILM}
// 1 dentro do retângulo, caindo devagar para fora: a luz de uma tela também pinta o painel em volta.
float near(vec2 p, vec4 r) {
  vec2 d = max(max(r.xy - p, p - r.zw), 0.0) * uSize;
  return exp(-dot(d, d) * 1100.0);
}
// Uma coluna de dez luzes, acesas de baixo para cima.
float bar(vec2 p, vec4 r, float fill) {
  float at = (r.w - p.y) / (r.w - r.y) * 10.0;
  float inside = step(r.x, p.x) * step(p.x, r.z) * step(0.0, at) * step(at, 10.0);
  float lit = mix(0.1, 1.0, clamp(fill * 10.0 - floor(at), 0.0, 1.0));
  return mix(1.0, mix(mix(0.3, 1.0, fill), lit, inside), near(p, r));
}
// As patas apertam o painel de leve, uma de cada vez.
float press(vec2 p, vec2 paw, float beat) {
  vec2 d = (p - paw) * uSize;
  return 0.0026 * beat * exp(-dot(d, d) * 260.0);
}
void main() {
  vec2 p = vUv + uShake * vec2(1.0 / uSize.x, 1.0);
  p.y += press(p, uPaws.xy, sin(uTime * 0.9) + 0.5 * sin(uTime * 2.3)) + press(p, uPaws.zw, sin(uTime * 0.77 + 2.0) + 0.5 * sin(uTime * 2.1 + 1.0));
  vec4 art = texture2D(uArt, p);
  vec3 color = unfilm(linear(art.rgb));

  float life = bar(p, uRects[1], uFill) * bar(p, uRects[2], 0.6 + 0.28 * sin(uTime * 0.83) * sin(uTime * 0.41 + 1.0));
  life *= 1.0 + near(p, uRects[3]) * (0.1 * sin(uTime * 1.3) - 0.06);
  life *= 1.0 + near(p, uRects[4]) * (0.1 * sin(uTime * 0.9 + 2.0) - 0.06);
  color *= life;
  // O radar varre, e o rastro apaga atrás.
  vec2 q = (p - uRadar.xy) / uRadar.zw;
  float sweep = fract((atan(q.y, q.x) - uTime * 1.5) / 6.2831853);
  color *= 1.0 + near(p, uRects[5]) * 0.25 * (smoothstep(1.04, 0.98, length(q)) * (4.0 * pow(sweep, 5.0) - 0.9));
  // A tela central está ligada: um fundo azulado muito escuro, que não atrapalha o texto.
  vec2 v = (p - uRects[0].xy) / (uRects[0].zw - uRects[0].xy);
  vec2 edge = smoothstep(0.0, 0.02, v) * smoothstep(1.08, 1.0, v);
  color += vec3(0.0022, 0.0042, 0.0085) * edge.x * edge.y;

  // O planeta pinta o que está perto da janela; o fundo da cabine quase não o vê.
  color *= 1.0 + uGlow * (0.12 + 1.1 * smoothstep(0.62, 0.3, p.y));
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // A cobertura vem pela raiz: dá degraus mais finos no vidro. O par está em scripts/cenas.py.
  gl_FragColor *= art.a * art.a;
}`;
