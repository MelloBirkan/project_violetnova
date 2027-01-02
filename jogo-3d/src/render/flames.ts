import { BoxGeometry, Mesh, ShaderMaterial, Vector2 } from 'three';
import { GLOW, GLOW_OUT } from './glow';

/** Bocais retangulares em metros, no espaço da nave: centro em ±x, y; meia largura e meia altura; z da saída. */
export const JET = { x: 0.188, y: -0.325, hw: 0.126, hh: 0.075, z: 1.58 };

/** Comprimento do jato com o motor no máximo, e quanto ele abre a cada metro. */
const L = 3.2;
const OPEN = 0.5;
/** Até quantas larguras do jato vale a pena desenhar: daí para fora ele não aparece. */
const EDGE = 1.5;
/** Número como o GLSL pede, com ponto. */
const f = (x: number) => x.toFixed(3);

/** Tronco de pirâmide justo em volta do jato: quanto menor na tela, menos pontos para calcular. */
function hull(): BoxGeometry {
  const box = new BoxGeometry(2, 2, L);
  const p = box.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) + L / 2;
    const wide = EDGE * (1 + z * OPEN);
    p.setXYZ(i, p.getX(i) * (JET.x + wide * JET.hw), p.getY(i) * wide * JET.hh * 1.25 + JET.y, z + JET.z);
  }
  return box;
}

/**
 * Jatos dos dois motores. Um volume só, e o brilho é somado ao longo do olhar dentro dele por fórmula, sem amostras:
 * assim a chama tem volume de qualquer ângulo, inclusive quase de frente, que é como a câmera a vê.
 * Um miolo branco, os nós de choque que se formam em todo jato mais rápido que o som, e um véu azul em volta.
 * Ele cobre e soma ao mesmo tempo (`GLOW`): aparece no céu claro e no preto.
 */
export class Flames extends Mesh<BoxGeometry, ShaderMaterial> {
  constructor() {
    super(
      hull(),
      new ShaderMaterial({
        ...GLOW,
        uniforms: { uFire: { value: new Vector2() }, uTime: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
  }

  /** `burst` vai de 0 (motor em marcha lenta) a 1 (motor no máximo); `flare` é o estouro do primeiro instante. */
  set(burst: number, flare: number, time: number): void {
    const u = this.material.uniforms;
    // Comprimento e força.
    u.uFire.value.set(0.2 + 0.66 * burst + 0.14 * flare, 0.03 + 0.97 * burst + 0.5 * flare);
    // O shader só usa frequências inteiras: uma volta completa emenda na outra sem salto.
    u.uTime.value = time % (2 * Math.PI);
  }
}

const VERTEX = /* glsl */ `
uniform vec2 uFire;
varying vec3 vP;
varying vec3 vEye;
void main() {
  // O jato curto ocupa pouca tela: o volume encolhe junto com ele.
  vP = position;
  vec2 middle = vec2(sign(position.x) * ${JET.x}, ${JET.y});
  float z = position.z - ${JET.z}, near = (1.0 + z * uFire.x * ${f(OPEN)}) / (1.0 + z * ${f(OPEN)});
  vP = vec3(middle + (position.xy - middle) * near, ${JET.z} + z * uFire.x);
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec2 uFire;
uniform float uTime;
varying vec3 vP, vEye;

float erf(float x) {
  return sign(x) * sqrt(1.0 - exp(-1.273 * x * x));
}

// Facho que nasce no bocal e some para trás. wide: meia largura e meia altura na saída; open: quanto abre por metro.
// A largura é a do ponto mais claro do olhar entre o olho e o bocal: dali em diante a soma sai por fórmula.
float beam(vec3 o, vec3 dir, vec2 wide, float open, float fade) {
  vec2 c = o.xy / wide, d = dir.xy / wide;
  float edge = -o.z / dir.z, brightest = -(3.0 * dot(c, d) + 0.5 * fade * dir.z) / max(3.0 * dot(d, d), 0.003);
  float grow = 1.0 + open * clamp(o.z + max(brightest, 0.0) * dir.z, 0.0, ${f(L)});
  c /= grow;
  d /= grow;
  // Olhar quase no eixo do jato: o piso só evita dividir por zero.
  float a = max(3.0 * dot(d, d), 0.003), b = (3.0 * dot(c, d) + 0.5 * fade * dir.z) / a;
  vec2 t = dir.z < 0.0 ? vec2(0.0, max(edge, 0.0)) : vec2(max(edge, 0.0), 1e3);
  float peak = a * b * b - 3.0 * dot(c, c) - fade * o.z;
  vec2 u = sqrt(a) * (t + b);
  float sum;
  if (u.x * u.y < 0.0) sum = exp(peak) * (erf(u.y) - erf(u.x));
  else {
    // O ponto mais claro da reta fica fora do trecho: a conta de cima daria infinito vezes zero, um borrão preto.
    vec2 tail = exp(peak - u * u) * 1.128 / (abs(u) + sqrt(u * u + 1.273));
    sum = abs(tail.x - tail.y);
  }
  return sum * 0.886 / (sqrt(a) * grow);
}

// Nós de choque: o jato se aperta e se abre, e acende em cada aperto, cada vez mais fraco.
float knots(vec3 o, vec3 dir, float gap) {
  const vec3 size = 1.0 / vec2(0.062, 0.105).xxy;
  vec3 d = dir * size;
  float sum = 0.0, dd = dot(d, d), force = 1.0;
  for (int i = 0; i < 5; i++) {
    vec3 c = (o - vec3(0.0, 0.0, gap * (float(i) + 0.75))) * size;
    float q = dot(c, d);
    sum += force * exp(q * q / dd - dot(c, c));
    force *= 0.66;
  }
  return sum / sqrt(dd);
}

void main() {
  vec3 dir = normalize(vP - vEye);
  float reach = uFire.x * (1.0 + 0.03 * sin(uTime * 41.0) + 0.02 * sin(uTime * 67.0)), fade = 1.15 / reach;
  vec3 o = vEye - vec3(0.0, ${JET.y}, ${JET.z});
  float inner = 0.0, outer = 0.0, knot = 0.0;
  for (float side = -1.0; side < 2.0; side += 2.0) {
    vec3 from = o - vec3(side * ${JET.x}, 0.0, 0.0);
    inner += beam(from, dir, vec2(${f(JET.hw)}, ${f(JET.hh)}) * 0.8, 0.12, fade * 1.1);
    outer += beam(from, dir, vec2(${f(JET.hw)}, ${f(JET.hh)}) * 1.15, ${f(OPEN)}, fade);
    knot += knots(from, dir, 0.42 * reach + 0.06);
  }
  vec3 light = (vec3(0.50, 0.72, 1.0) * inner * 7.5 + vec3(0.18, 0.36, 1.0) * outer * 3.0 + vec3(0.60, 0.80, 1.0) * knot * 5.0) * uFire.y;
  light *= 1.0 + 0.05 * sin(uTime * 71.0) + 0.04 * sin(uTime * 113.0);
  float cover = (1.0 - exp(-(inner * 4.0 + outer * 2.0))) * min(uFire.y, 1.0);
  ${GLOW_OUT}
}`;
