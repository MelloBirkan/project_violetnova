import {
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Item } from '../sim/types';

/** Cores do jogo original, em luz linear. */
export const TINT: Record<Item['kind'], Vector3> = {
  vida: new Vector3(0.06, 0.95, 0.08),
  arma: new Vector3(1, 0.05, 0.1),
  dados: new Vector3(0.02, 0.5, 1),
};
/** Ordem das formas no shader. */
const SHAPE: Record<Item['kind'], number> = { vida: 0, arma: 1, dados: 2 };

/**
 * Contorno de luz no formato da peça, sempre de frente para a câmera. De longe é a auréola que a separa do céu;
 * na hora de pegar é o anel que abre. Mistura cobrindo e somando: a beirada escurece um pouco o céu claro e a luz
 * aparece no céu preto.
 */
export class Auras extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private used = 0;

  constructor(private readonly capacity: number) {
    const geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(2, 2);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    super(
      geometry,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    const buffer = () => new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aPlace', (this.place = buffer()));
    geometry.setAttribute('aLook', (this.look = buffer()));
    geometry.setAttribute('aTint', (this.tint = buffer()));
    this.frustumCulled = false;
  }

  begin(): void {
    this.used = 0;
  }

  /** `size` é a escala da peça; `grow`, quantas vezes o anel já é maior que ela, ou 0 para a auréola. */
  put(kind: Item['kind'], x: number, y: number, z: number, size: number, strength: number, grow: number): void {
    if (this.used === this.capacity || strength < 0.01) return;
    const i = this.used++;
    const c = TINT[kind];
    this.place.setXYZW(i, x, y, z, size);
    this.look.setXYZW(i, SHAPE[kind], strength, grow, 0);
    this.tint.setXYZW(i, c.x, c.y, c.z, 0);
  }

  end(): void {
    this.visible = this.used > 0;
    this.geometry.instanceCount = this.used;
    for (const a of [this.place, this.look, this.tint]) a.needsUpdate = true;
  }
}

const VERTEX = /* glsl */ `
attribute vec4 aPlace, aLook, aTint;
varying vec2 vP;
flat varying vec4 vLook;
flat varying vec3 vTint;
void main() {
  float reach = aLook.z > 0.0 ? aLook.z * 0.72 + 0.45 : 1.15;
  vP = position.xy * reach;
  vLook = aLook;
  vTint = aTint.rgb;
  vec4 at = viewMatrix * vec4(aPlace.xyz, 1.0);
  at.xy += vP * aPlace.w;
  gl_Position = projectionMatrix * at;
}`;

const FRAGMENT = /* glsl */ `
varying vec2 vP;
flat varying vec4 vLook;
flat varying vec3 vTint;
// Com a lente, a soma acontece antes da curva de cor e precisa de mais luz para se ver igual.
#ifdef TONE_MAPPING
  const float GLOW = 1.0;
#else
  const float GLOW = 1.8;
#endif

float heart(vec2 p) {
  p = vec2(abs(p.x), p.y + 0.55);
  if (p.x + p.y > 1.0) return length(p - vec2(0.25, 0.75)) - 0.3536;
  vec2 a = p - vec2(0.0, 1.0), b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}
float star(vec2 p) {
  const vec2 k1 = vec2(0.809017, -0.587785), k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= 0.64;
  // Da ponta à reentrância: 0,31 m do centro, a 36 graus.
  const vec2 edge = vec2(0.1822, -0.3892);
  float h = clamp(dot(p, edge) / dot(edge, edge), 0.0, 1.0);
  return length(p - edge * h) * sign(p.y * edge.x - p.x * edge.y);
}
float hexagon(vec2 p) {
  p = abs(p);
  vec2 q = p - vec2(0.52, 0.0);
  float side = p.y < 0.3 ? q.x : length(vec2(q.x, p.y - 0.3));
  float roof = dot(p - vec2(0.0, 0.6), vec2(0.5, 0.866));
  return max(p.x - 0.52, roof) > 0.0 ? max(roof, side * step(0.0, q.x)) : max(p.x - 0.52, roof);
}

void main() {
  float grow = vLook.z > 0.0 ? vLook.z : 1.0;
  vec2 p = vP / grow;
  float d = (vLook.x < 0.5 ? heart(p) : vLook.x < 1.5 ? star(p) : hexagon(p)) * grow;
  // O fio do contorno é claro por igual nas três peças: o carmesim puro tem a luminosidade da relva e da areia, e a
  // estrela sumiria para quem não distingue o vermelho.
  float bright = dot(vTint, vec3(0.2126, 0.7152, 0.0722)), white = max(0.7 - bright, 0.0) / (1.0 - bright);
  float light, cover;
  if (vLook.z > 0.0) {
    // Um fio na cor da peça, que tapa o fundo para não mudar de cor com ele, e um rastro curto do lado de dentro.
    float trail = exp(-abs(d) * (d > 0.0 ? 14.0 : 5.0)) * smoothstep(0.45, 0.2, d);
    light = (exp(-d * d * 1600.0) + trail * 0.22) * GLOW;
    cover = max(exp(-d * d * 700.0) * 0.95, trail * 0.35);
    white *= exp(-d * d * 2600.0);
  } else {
    float out_ = max(d, 0.0);
    light = exp(-out_ * 12.0) * 0.42 * smoothstep(0.4, 0.2, d) * GLOW;
    cover = exp(-out_ * out_ * 130.0) * 0.45;
    white *= exp(-d * d * 260.0);
  }
  white = max(white, min(light * light * 0.03, 0.4));
  gl_FragColor = vec4(mix(vTint, vec3(1.0), white) * light * vLook.y, cover * vLook.y);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
