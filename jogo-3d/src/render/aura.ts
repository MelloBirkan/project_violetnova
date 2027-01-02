import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, PlaneGeometry, ShaderMaterial, Vector3, type Matrix4 } from 'three';
import type { Item } from '../sim/types';
import { GLOW, GLOW_OUT } from './glow';

/** Cores do jogo original, em luz linear. */
export const TINT: Record<Item['kind'], Vector3> = {
  vida: new Vector3(0.06, 0.95, 0.08),
  arma: new Vector3(1, 0.05, 0.1),
  dados: new Vector3(0.02, 0.5, 1),
};
/** Ordem das formas no shader. */
const SHAPE: Record<Item['kind'], number> = { vida: 0, arma: 1, dados: 2 };

/** Luz em volta das peças: de longe, uma contraluz no formato e no plano de cada uma; na hora de pegar, um anel que corre pela nave. */
export class Auras extends InstancedMesh<PlaneGeometry, ShaderMaterial> {
  private readonly look: InstancedBufferAttribute;

  constructor(private readonly capacity: number) {
    super(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        ...GLOW,
        uniforms: { uTint: { value: [TINT.vida, TINT.arma, TINT.dados] } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
      capacity,
    );
    this.look = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('aLook', this.look);
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    this.frustumCulled = false;
    // Depois das nuvens do chão e antes do pó solto, que encobre a peça e a luz dela por igual.
    this.renderOrder = -0.1;
  }

  begin(): void {
    this.count = 0;
  }

  /** `at`: lugar, giro e tamanho da peça ou do anel. `ring`: raio do anel, em metros, ou 0 para a contraluz. */
  put(kind: Item['kind'], at: Matrix4, strength: number, ring: number): void {
    if (this.count === this.capacity) return;
    this.look.setXYZ(this.count, SHAPE[kind], strength, ring);
    this.setMatrixAt(this.count++, at);
  }

  end(): void {
    this.visible = this.count > 0;
    this.instanceMatrix.needsUpdate = this.look.needsUpdate = true;
  }
}

const VERTEX = /* glsl */ `
attribute vec3 aLook;
varying vec2 vP;
flat varying vec3 vLook;
void main() {
  vLook = aLook;
  vP = position.xy * (aLook.z > 0.0 ? aLook.z + 0.3 : 1.2);
  gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(vP, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uTint[3];
varying vec2 vP;
flat varying vec3 vLook;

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
  p.y -= 0.65;
  // Da ponta à reentrância: 0,3 m do centro, a 36 graus.
  const vec2 edge = vec2(0.1763, -0.4073);
  float h = clamp(dot(p, edge) / dot(edge, edge), 0.0, 1.0);
  return length(p - edge * h) * sign(p.y * edge.x - p.x * edge.y);
}
float hexagon(vec2 p) {
  const vec2 k = vec2(0.5, -0.866025);
  p = abs(p);
  p -= 2.0 * min(dot(k, p), 0.0) * k;
  p -= vec2(0.5, clamp(p.y, -0.2887, 0.2887));
  return length(p) * sign(p.x);
}

void main() {
  vec3 light = uTint[int(vLook.x + 0.5)];
  float cover;
  if (vLook.z > 0.0) {
    // Duas labaredas giram no anel, quase brancas; o resto dele é só um fio da cor da peça.
    float d = length(vP) - vLook.z, flare = pow(0.5 + 0.5 * sin(atan(vP.y, vP.x) * 2.0 - vLook.z * 9.0), 3.0);
    float line = exp(-d * d * 1400.0) * (0.25 + flare), haze = exp(-abs(d) * 11.0) * smoothstep(0.3, 0.1, abs(d)) * (0.3 + flare);
    light = light * (line + haze * 0.6) + line * flare;
    cover = min(line + haze * 0.7, 0.9);
  } else {
    float d = vLook.x < 0.5 ? heart(vP) : vLook.x < 1.5 ? star(vP) : hexagon(vP);
    // Contraluz: um fio de luz rente à peça a recorta de qualquer fundo, mais forte do lado do sol, e se desfaz na cor dela.
    // Carmesim em cinza é igual a pedra e a hera: na estrela o fio é quase branco e a cor em volta, funda. É por esse par de
    // claro e escuro que a acha quem não distingue as cores.
    float steel = vLook.x == 1.0 ? 1.0 : 0.0;
    float away = max(d, 0.0), thin = fwidth(d), sun = 0.85 + 0.15 * dot(normalize(vP), vec2(-0.6, 0.8));
    float edge = smoothstep((2.6 + 0.6 * steel) * thin, (0.6 + 0.6 * steel) * thin, d) * sun;
    cover = max(0.9 * edge, (0.5 * exp(-away * 16.0) + 0.3 * exp(-away * 5.0)) * smoothstep(0.55, 0.0, d));
    light = mix(light * (0.45 - 0.15 * steel), light * 0.4 + 0.45 + 0.35 * steel, edge) * cover;
  }
  light *= vLook.y;
  cover *= vLook.y;
  ${GLOW_OUT}
}`;
