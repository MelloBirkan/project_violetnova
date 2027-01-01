import {
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Matrix3,
  Mesh,
  PlaneGeometry,
  Points,
  SRGBColorSpace,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
} from 'three';
import { rng } from '../sim/rng';
import { SUN_DIR } from './stage';
import type { Frame, Part, Tier } from './types';

const { clamp, degToRad, lerp, smoothstep } = MathUtils;

/** Ponto da Terra virado para a Lua e inclinação do eixo na tela, em graus. */
const FACE = { lat: -4, tilt: -20 };
/** Raio na tela, como tangente do ângulo: 5,7° de largura, três vezes a Terra real. */
const RADIUS = 0.05;
/** Halo fora do disco, em raios. */
const MARGIN = 1.1;
/** A Terra gira na velocidade real: 15° por hora. */
const SPIN = degToRad(15) / 3600;

/** Céu preto, estrelas paradas e a Terra. Desenhado por último e só onde não há nada na frente. */
export class Sky implements Part {
  readonly root = new Group();
  private readonly earth: Mesh<PlaneGeometry, ShaderMaterial>;
  private aspect = 0;

  constructor(tier: Tier) {
    this.earth = makeEarth(tier);
    const stars = makeStars([600, 750, 900][tier]);
    stars.renderOrder = 10;
    this.earth.renderOrder = 11;
    this.root.add(stars, this.earth);
  }

  update(f: Frame): void {
    this.root.position.copy(f.camera.position);
    this.earth.material.uniforms.uSpin.value = f.time * SPIN;
    const { aspect } = f.camera as PerspectiveCamera;
    if (aspect === this.aspect) return;
    this.aspect = aspect;
    // À direita do portal e abaixo do título, com a tela em pé ou deitada.
    const wide = clamp((aspect - 0.5) / 1.1, 0, 1);
    this.earth.position.set(lerp(0.215, 0.5, wide), lerp(0.265, 0.235, wide), -1).multiplyScalar(1000);
  }
}

/** Um quadrado virado para a tela: o shader desenha a esfera, a sombra e o ar. */
function makeEarth(tier: Tier): Mesh<PlaneGeometry, ShaderMaterial> {
  const lat = degToRad(FACE.lat);
  const tilt = degToRad(FACE.tilt);
  const y = new Vector3(-Math.sin(tilt), Math.cos(tilt), 0);
  const north = y.clone().multiplyScalar(Math.cos(lat)).add(new Vector3(0, 0, Math.sin(lat)));
  const east = new Vector3(Math.cos(tilt), Math.sin(tilt), 0);
  const out = new Vector3().crossVectors(east, north);
  const material = new ShaderMaterial({
    depthWrite: false,
    uniforms: {
      uMap: { value: earthTexture(tier === 0 ? 160 : 256) },
      uSun: { value: SUN_DIR },
      uAxes: { value: new Matrix3().set(east.x, east.y, east.z, north.x, north.y, north.z, out.x, out.y, out.z) },
      uSpin: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy * ${MARGIN.toFixed(2)};
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uSun; uniform mat3 uAxes; uniform float uSpin;
      varying vec2 vP;
      void main() {
        float r = length(vP);
        float edge = fwidth(r);
        vec3 n = vec3(vP / max(r, 1.0), sqrt(max(0.0, 1.0 - r * r)));
        float mu = dot(n, uSun);
        float day = smoothstep(-0.06, 0.75, mu);
        vec3 e = uAxes * n;
        vec2 uv = vec2((atan(e.x, e.z) - uSpin) / ${degToRad(SPAN).toFixed(5)} + 0.5, asin(clamp(e.y, -1.0, 1.0)) * 0.3183099 + 0.5);
        vec4 map = texture2D(uMap, uv);
        float glint = pow(max(dot(n, normalize(uSun + vec3(0.0, 0.0, 1.0))), 0.0), 24.0) * map.a;
        float air = pow(1.0 - n.z, 2.2);
        vec3 disc = map.rgb * (1.0 - 0.45 * air) + vec3(0.10, 0.11, 0.10) * glint + vec3(0.07, 0.17, 0.42) * air + vec3(0.002, 0.007, 0.018);
        vec3 halo = vec3(0.07, 0.19, 0.5) * exp(-max(r - 1.0, 0.0) * 42.0) * (1.0 - smoothstep(1.03, ${MARGIN.toFixed(2)}, r));
        gl_FragColor = vec4(mix(disc, halo, smoothstep(1.0 - edge, 1.0 + edge, r)) * day * 1.55, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.scale.setScalar(RADIUS * 1000 * MARGIN);
  mesh.frustumCulled = false;
  return mesh;
}

/** Muitas estrelas fracas e poucas fortes, só no pedaço do céu que a câmera vê. */
function makeStars(count: number): Points<BufferGeometry, ShaderMaterial> {
  const rand = rng(1969);
  const position: number[] = [];
  const color: number[] = [];
  const c = new Color();
  const [warm, white, blue] = [new Color(1, 0.78, 0.55), new Color(1, 0.97, 0.93), new Color(0.68, 0.8, 1)];
  const [low, high] = [Math.sin(degToRad(-6)), Math.sin(degToRad(46))];
  for (let i = 0; i < count; i++) {
    const a = degToRad((rand() - 0.5) * 110);
    const y = lerp(low, high, rand());
    const flat = Math.sqrt(1 - y * y) * 1000;
    position.push(Math.sin(a) * flat, y * 1000, -Math.cos(a) * flat);
    const light = Math.min(0.85, 0.035 * rand() ** -0.62);
    const t = rand();
    c.lerpColors(white, t < 0.5 ? warm : blue, Math.abs(t - 0.5) * 2).multiplyScalar(light);
    color.push(c.r, c.g, c.b);
  }
  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(position, 3))
    .setAttribute('color', new Float32BufferAttribute(color, 3));
  const material = new ShaderMaterial({
    depthWrite: false,
    vertexColors: true,
    uniforms: { uDpr: { value: 1 } },
    vertexShader: /* glsl */ `
      uniform float uDpr; varying vec3 vC;
      void main() {
        float l = max(color.r, color.b);
        // Nunca menor que 2 pixels do aparelho: abaixo disso a estrela some ou pisca.
        float want = (1.3 + 1.3 * l) * uDpr;
        gl_PointSize = max(want, 2.0);
        vC = color * min(1.0, 0.45 + 0.55 * want / 2.0);
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vC * exp(-1.8 * dot(p, p)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const stars = new Points(geometry, material);
  stars.frustumCulled = false;
  stars.onBeforeRender = (renderer) => (material.uniforms.uDpr.value = renderer.getPixelRatio());
  return stars;
}

// --- Pintura da Terra ---

/** Meio da face que se vê (o Atlântico, com o Brasil à esquerda e a África à direita) e largura pintada. */
const LON0 = -36;
const SPAN = 190;

/** Contornos simplificados: longitude e latitude, em graus. */
const LAND = [
  // América do Sul
  [-77, 8, -72, 12, -68, 11, -62, 10, -57, 6, -51, 4, -50, 0, -44, -3, -40, -3, -35, -6, -35, -9, -39, -13, -39, -18, -41, -22, -45, -24, -48, -26, -49, -29, -53, -34, -58, -35, -57, -38, -62, -39, -65, -42, -67, -46, -68, -50, -66, -55, -72, -54, -75, -50, -74, -44, -73, -38, -71, -30, -70, -19, -76, -14, -81, -5, -80, 0, -77, 4],
  // África
  [-6, 36, -10, 31, -15, 27, -17, 21, -17, 15, -13, 9, -8, 4, -2, 5, 4, 6, 9, 4, 9, -1, 13, -7, 13, -12, 12, -17, 15, -27, 18, -34, 22, -34, 27, -34, 32, -29, 35, -24, 35, -20, 40, -16, 40, -10, 39, -5, 43, 1, 48, 5, 51, 12, 44, 11, 39, 16, 36, 22, 33, 29, 31, 31, 20, 31, 11, 34, 11, 37, 3, 37],
  // Arábia
  [34, 28, 39, 21, 43, 13, 52, 17, 59, 22, 51, 25, 48, 30, 40, 37, 36, 36],
  // Europa
  [-9, 37, -5, 36, 0, 39, 3, 42, 8, 44, 12, 42, 16, 38, 18, 40, 13, 45, 19, 42, 23, 37, 26, 40, 40, 41, 64, 45, 64, 70, 25, 71, 12, 65, 5, 61, 8, 57, 10, 54, 4, 52, -2, 48, -1, 44, -9, 43],
  // Grã-Bretanha
  [-5, 50, 1, 51, 0, 54, -3, 58, -6, 57, -3, 54],
  // América do Norte e Central
  [-136, 69, -115, 69, -95, 69, -83, 68, -94, 60, -88, 56, -80, 52, -78, 55, -78, 62, -65, 59, -56, 52, -65, 48, -61, 46, -70, 43, -74, 40, -76, 35, -81, 31, -80, 26, -82, 29, -89, 30, -97, 27, -97, 21, -91, 18, -87, 21, -88, 16, -83, 14, -83, 9, -78, 8, -81, 7, -86, 11, -95, 16, -105, 20, -112, 29, -117, 33, -124, 42, -124, 49, -136, 58],
  // Cuba e Hispaniola
  [-84, 22, -77, 20, -69, 18, -70, 20, -79, 23],
];
const GREENLAND = [-45, 60, -54, 68, -68, 76, -60, 82, -30, 83, -20, 76, -22, 70, -38, 66];

/** Regiões secas: longitude, latitude, meia largura e meia altura. */
const DRY = [
  [8, 23, 32, 9],
  [45, 24, 14, 9],
  [20, -25, 9, 8],
  [-69, -36, 6, 16],
  [-71, -20, 4, 10],
  [-41, -9, 4, 4],
  [-108, 35, 12, 11],
];

/** Ciclones: longitude, latitude e tamanho. O lado do giro vem do hemisfério. */
const CYCLONES = [
  [-36, 47, 0.28],
  [-6, 55, 0.2],
  [-64, 37, 0.15],
  [-27, -47, 0.27],
  [-70, -60, 0.24],
  [10, -52, 0.25],
  [-100, -42, 0.24],
  [-50, 20, 0.09],
].map(([lon, lat, size]) => {
  const a = degToRad(lon - LON0);
  const b = degToRad(lat);
  // Norte em +Y; o meio da face pintada em +Z.
  return { x: Math.sin(a) * Math.cos(b), y: Math.sin(b), z: Math.cos(a) * Math.cos(b), size, turn: Math.sign(lat) };
});

type Rgb = readonly [number, number, number];
const DEEP: Rgb = [0.004, 0.016, 0.062];
const SHALLOW: Rgb = [0.008, 0.04, 0.1];
const FOREST: Rgb = [0.03, 0.062, 0.018];
const GRASS: Rgb = [0.1, 0.095, 0.034];
const SAND: Rgb = [0.36, 0.235, 0.115];
const TUNDRA: Rgb = [0.13, 0.115, 0.075];
const ICE: Rgb = [0.62, 0.66, 0.7];
const CLOUD: Rgb = [0.74, 0.76, 0.78];

/**
 * Pinta a face visível da Terra uma vez, ao abrir o jogo: continentes, desertos, gelo e nuvens.
 * RGB = cor com as nuvens por cima, A = mar descoberto (onde o sol brilha).
 */
function earthTexture(n: number): DataTexture {
  const mask = landMask(n);
  const data = new Uint8Array(n * n * 4);
  const rgb: [number, number, number] = [0, 0, 0];
  for (let j = 0; j < n; j++) {
    const lat = ((j + 0.5) / n - 0.5) * 180;
    const y = Math.sin(degToRad(lat));
    const flat = Math.cos(degToRad(lat));
    for (let i = 0; i < n; i++) {
      const turn = ((i + 0.5) / n - 0.5) * SPAN;
      const x = Math.sin(degToRad(turn)) * flat;
      const z = Math.cos(degToRad(turn)) * flat;
      const fine = noise(x * 17, y * 17, z * 17) - 0.5;
      const coarse = noise(x * 7 + 9, y * 7, z * 7) - 0.5;
      // A costa é entortada pelo ruído, para não parecer recortada com régua.
      const u = clampIndex(Math.round(i + ((coarse + fine) * 3 * n) / SPAN), n);
      const v = clampIndex(Math.round(j + ((fine - coarse) * 3 * n) / 180), n);
      const land = mask[(v * n + u) * 4] / 255;
      const ice = Math.max(mask[(v * n + u) * 4 + 1] / 255, smoothstep(-lat + coarse * 9, 68, 72), smoothstep(lat + coarse * 8, 74, 79));
      const cloud = clouds(x, y, z, lat);
      const haze = smoothstep(cloud, -0.14, 0.12) * 0.16;
      const thick = smoothstep(cloud, 0.03, 0.36);
      ground(rgb, LON0 + turn, lat, land, fine, coarse);
      over(rgb, ICE, ice * (0.9 + fine * 0.4));
      over(rgb, CLOUD, Math.min(0.97, haze + thick * 0.9));
      const at = (j * n + i) * 4;
      for (let k = 0; k < 3; k++) data[at + k] = Math.round(255 * Math.min(1, rgb[k]) ** (1 / 2.2));
      data[at + 3] = Math.round(255 * (1 - land) * (1 - ice) * (1 - Math.min(1, haze * 2 + thick)));
    }
  }

  const t = new DataTexture(data, n, n);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const clampIndex = (i: number, n: number) => Math.min(n - 1, Math.max(0, i));

/** Mistura `to` por cima da cor, na proporção `k`. */
function over(rgb: [number, number, number], to: Rgb, k: number): void {
  rgb[0] += (to[0] - rgb[0]) * k;
  rgb[1] += (to[1] - rgb[1]) * k;
  rgb[2] += (to[2] - rgb[2]) * k;
}

/** Mar e terra sem nuvens. */
function ground(rgb: [number, number, number], lon: number, lat: number, land: number, fine: number, coarse: number): void {
  const a = Math.abs(lat);
  if (land > 0) {
    let dry = 0;
    for (const d of DRY) dry += Math.exp(-(((lon - d[0]) / d[2]) ** 2) - ((lat - d[1]) / d[3]) ** 2);
    over(rgb, FOREST, 1);
    over(rgb, GRASS, smoothstep(a + coarse * 16, 7, 20) * (0.75 + fine));
    over(rgb, TUNDRA, smoothstep(a + coarse * 10, 48, 62));
    over(rgb, SAND, Math.min(1, 1.25 * dry * (1 + coarse * 0.8)) * (0.85 + fine * 0.7));
  }
  over(rgb, DEEP, 1 - land);
  over(rgb, SHALLOW, (1 - land) * (0.35 + coarse * 0.7));
}

/** Cobertura de nuvens: ruído esticado em faixas, torcido em volta de cada ciclone. */
function clouds(x: number, y: number, z: number, lat: number): number {
  const a = Math.abs(lat);
  // Chuva no equador, céu limpo nos trópicos, frentes frias perto dos polos.
  let wet = 0.07 * Math.exp(-(((lat - 5) / 5) ** 2)) - 0.13 * Math.exp(-(((a - 22) / 10) ** 2));
  wet += 0.1 * smoothstep(a, 36, 58) - 0.06 * smoothstep(a, 66, 84);
  for (const s of CYCLONES) {
    const d = x * s.x + y * s.y + z * s.z;
    const dist = Math.sqrt(Math.max(0, 2 - 2 * d)) / s.size;
    if (dist > 2.2) continue;
    const near = Math.exp(-dist * dist);
    // Ângulo em volta do centro, para os braços em espiral.
    const flat = Math.hypot(s.x, s.z);
    const angle = Math.atan2(y * flat - (s.y * (x * s.x + z * s.z)) / flat, (x * s.z - z * s.x) / flat);
    wet += near * (0.02 + 0.15 * Math.cos(angle - s.turn * 2.6 * Math.log(dist + 0.06 / s.size)));
    // Gira o ponto em volta do centro, mais perto do meio.
    const co = Math.cos(1.7 * near);
    const si = -s.turn * Math.sin(1.7 * near);
    const k = d * (1 - co);
    const nx = x * co + (s.y * z - s.z * y) * si + s.x * k;
    const ny = y * co + (s.z * x - s.x * z) * si + s.y * k;
    z = z * co + (s.x * y - s.y * x) * si + s.z * k;
    x = nx;
    y = ny;
  }
  const wx = noise(x * 3.1, y * 4.5, z * 3.1 + 5) - 0.5;
  const wy = noise(x * 3.1 + 7, y * 4.5, z * 3.1) - 0.5;
  const px = x * 3.6 + wx * 2;
  const py = y * 6.5 + wy * 2;
  const pz = z * 3.6 + wx * 1.2;
  for (let o = 0, amp = 0.5, f = 1; o < 4; o++, amp *= 0.66, f *= 2.15) wet += (noise(px * f + o * 3, py * f, pz * f) - 0.5) * amp;
  return wet;
}

/** Vermelho = terra, verde = gelo. Linha 0 no sul, como a textura. */
function landMask(n: number): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const fill = (shape: number[], color: string) => {
    g.beginPath();
    for (let i = 0; i < shape.length; i += 2) g.lineTo(((shape[i] - LON0) / SPAN + 0.5) * n, (shape[i + 1] / 180 + 0.5) * n);
    g.fillStyle = color;
    g.fill();
  };
  g.fillRect(0, 0, n, n);
  for (const shape of LAND) fill(shape, '#f00');
  fill(GREENLAND, '#ff0');
  return g.getImageData(0, 0, n, n).data;
}

const grid = Float32Array.from({ length: 32768 }, rng(1972));

/** Ruído de valor em 3D, de 0 a 1. É a parte mais chamada: sem listas nem funções internas. */
function noise(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const a = x - xi;
  const b = y - yi;
  const c = z - zi;
  const fx = a * a * (3 - 2 * a);
  const fy = b * b * (3 - 2 * b);
  const fz = c * c * (3 - 2 * c);
  const x0 = (xi & 31) << 10;
  const x1 = ((xi + 1) & 31) << 10;
  const y0 = (yi & 31) << 5;
  const y1 = ((yi + 1) & 31) << 5;
  const z0 = zi & 31;
  const z1 = (zi + 1) & 31;
  const p = grid[x0 | y0 | z0] * (1 - fx) + grid[x1 | y0 | z0] * fx;
  const q = grid[x0 | y1 | z0] * (1 - fx) + grid[x1 | y1 | z0] * fx;
  const r = grid[x0 | y0 | z1] * (1 - fx) + grid[x1 | y0 | z1] * fx;
  const s = grid[x0 | y1 | z1] * (1 - fx) + grid[x1 | y1 | z1] * fx;
  return (p * (1 - fy) + q * fy) * (1 - fz) + (r * (1 - fy) + s * fy) * fz;
}
