import {
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
} from 'three';

/**
 * Risco de luz: dardo de plasma, faísca, clarão ou lâmpada. Números de cada um: posição e nascimento; velocidade e duração;
 * raio, rastro em segundos, forma e sorte.
 */
const STRIDE = 12;
export const enum Shape { Dart, Spark, Flash, Lamp }

/** Gravidade das faíscas, em m/s²: leve, para o arco se ver. */
const FALL = 7;

/**
 * Tudo o que brilha nos tiros, em uma chamada só. Cada risco é um quadrado esticado entre a cabeça e a cauda, virado
 * para a câmera. Cobre e soma ao mesmo tempo: o miolo é luz, e a beirada âmbar tapa o céu claro, que engoliria só luz somada.
 * As primeiras vagas são reescritas a cada quadro, para o que o jogo move; as outras são uma fila circular, escrita só no
 * nascimento: a placa de vídeo calcula o voo.
 */
export class Streaks extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  private readonly data: InstancedInterleavedBuffer;
  private readonly uTime = { value: 0 };
  private readonly uView = { value: 1 };
  private live = 0;
  private head = 0;
  private last = 0;

  constructor(private readonly moving: number, private readonly pool: number) {
    const geometry = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(2, 2);
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.attributes.position);
    const data = new InstancedInterleavedBuffer(new Float32Array((moving + pool) * STRIDE), STRIDE);
    data.setUsage(DynamicDrawUsage);
    for (const [i, name] of ['aBorn', 'aFly', 'aLook'].entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(data, 4, i * 4));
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
    this.data = data;
    Object.assign(this.material.uniforms, { uTime: this.uTime, uView: this.uView });
    this.frustumCulled = false;
    const size = new Vector2();
    this.onBeforeRender = (renderer) => (this.uView.value = renderer.getDrawingBufferSize(size).y / 2);
    this.wipe();
  }

  /** Começo do quadro: o que se move é posto de novo. */
  begin(time: number): void {
    this.uTime.value = time;
    this.live = 0;
  }

  /** Um risco que o jogo move, só para este quadro. */
  move(shape: Shape, x: number, y: number, z: number, vx: number, vy: number, vz: number, radius: number, trail: number, luck: number): void {
    if (this.live < this.moving) this.write(this.live++, shape, x, y, z, vx, vy, vz, 1, radius, trail, luck);
  }

  /** Um risco que nasce agora e segue sozinho por `life` segundos. */
  spawn(shape: Shape, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, radius: number, trail: number): void {
    this.write(this.moving + this.head, shape, x, y, z, vx, vy, vz, life, radius, trail, Math.random());
    this.head = (this.head + 1) % this.pool;
    this.last = Math.max(this.last, this.uTime.value + life);
  }

  end(): void {
    for (let i = this.live; i < this.moving; i++) this.data.array[i * STRIDE + 7] = 0;
    this.data.needsUpdate = true;
    const flying = this.uTime.value < this.last;
    this.visible = flying || this.live > 0;
    this.geometry.instanceCount = flying ? this.moving + this.pool : this.live;
  }

  wipe(): void {
    this.data.array.fill(0);
    this.data.needsUpdate = true;
    this.live = this.last = 0;
    this.visible = false;
  }

  private write(i: number, shape: Shape, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, radius: number, trail: number, luck: number): void {
    const { array } = this.data;
    const k = i * STRIDE;
    array[k] = x; array[k + 1] = y; array[k + 2] = z; array[k + 3] = this.uTime.value;
    array[k + 4] = vx; array[k + 5] = vy; array[k + 6] = vz; array[k + 7] = life;
    array[k + 8] = radius; array[k + 9] = trail; array[k + 10] = shape; array[k + 11] = luck;
  }
}

const VERTEX = /* glsl */ `
attribute vec4 aBorn, aFly, aLook;
uniform float uTime, uView;
// Ponto do risco em metros na profundidade da cabeça: ao longo, da cabeça para a cauda, e de través.
varying vec2 vP;
flat varying vec4 vSize; // comprimento, raio da cabeça, raio da cauda, força
flat varying vec3 vKind; // forma, idade de 0 a 1, sorte
void main() {
  float age = uTime - aBorn.w, life = aFly.w, shape = aLook.z;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vP = vec2(0.0); vSize = vec4(0.0); vKind = vec3(0.0);
  if (age >= life) return;
  bool falls = shape > 0.5 && shape < 1.5;
  float g = falls ? ${FALL.toFixed(1)} : 0.0;
  vec3 at = aBorn.xyz + aFly.xyz * age - vec3(0.0, 0.5 * g * age * age, 0.0);
  vec3 pace = aFly.xyz - vec3(0.0, g * age, 0.0);
  vec3 a = (viewMatrix * vec4(at, 1.0)).xyz, b = (viewMatrix * vec4(at - pace * aLook.y, 1.0)).xyz;
  if (a.z > -0.5) return;
  // A cauda nunca passa para trás da lente.
  if (b.z > -0.5) b = mix(a, b, (a.z + 0.5) / (a.z - b.z));
  // Rente à câmera a faísca continua um fio: o que se vê dela é o brilho, não o tamanho.
  float radius = falls ? min(aLook.x, -a.z * 0.002) : aLook.x, thin = radius * (falls ? 0.3 : shape < 0.5 ? 0.4 : 1.0);
  // Mais fino que um ponto da tela, fica de um ponto, só que mais fraco.
  float metre = -a.z / (projectionMatrix[1][1] * uView), least = (shape < 0.5 ? 2.2 : falls ? 0.7 : 1.0) * metre, force = min(1.0, radius / least);
  radius = max(radius, least);
  thin = max(min(thin * a.z / b.z, radius), least * 0.7);
  vec2 back = b.xy * (a.z / b.z) - a.xy;
  float len = length(back);
  vec2 along = len > 1e-4 ? back / len : vec2(1.0, 0.0);
  // O brilho em volta passa do corpo: três raios para cada lado.
  float reach = 3.0 * max(radius, thin);
  vP = vec2(position.x > 0.0 ? len + reach : -reach, position.y * reach);
  a.xy += along * vP.x + vec2(-along.y, along.x) * vP.y;
  vSize = vec4(len, radius, thin, force);
  vKind = vec3(shape, age / life, aLook.w);
  gl_Position = projectionMatrix * vec4(a, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec2 vP;
flat varying vec4 vSize;
flat varying vec3 vKind;
const vec3 WHITE = vec3(1.0, 0.93, 0.78), GOLD = vec3(1.0, 0.46, 0.04), AMBER = vec3(0.6, 0.14, 0.005);
// Com a lente, a soma acontece antes da curva de cor e precisa de mais luz para se ver igual.
#ifdef TONE_MAPPING
  const float GLOW = 0.6;
#else
  const float GLOW = 2.0;
#endif

void main() {
  float age = vKind.y, far = clamp(vP.x / max(vSize.x, 1e-4), 0.0, 1.0);
  // Distância ao fio do meio, contada em raios.
  float r = length(vP - vec2(far * vSize.x, 0.0)) / mix(vSize.y, vSize.z, far);
  vec3 light = vec3(0.0);
  float cover = 0.0;
  if (vKind.x < 0.5) {
    // Dardo: miolo branco, corpo dourado, e uma beirada âmbar que o recorta do céu claro.
    float left = 1.0 - far, boil = 0.9 + 0.1 * sin(vP.x * 9.0 + uTime * 60.0);
    float core = exp(-r * r * 9.0) * left * left, body = smoothstep(1.7, 0.5, r) * sqrt(left);
    light = (WHITE * 7.0 * core + mix(AMBER, GOLD, body) * body) * boil + GOLD * GLOW * 0.25 * exp(-r * 1.7) * left;
    cover = smoothstep(1.9, 1.0, r) * sqrt(left) * 0.95;
  } else if (vKind.x < 1.5) {
    // Faísca: nasce branca, esfria para o dourado e para o vermelho. Com mais luz que isto, a lente a deixa cor de limão.
    float heat = 1.0 - age, body = exp(-r * r * 1.6) * (1.0 - far * 0.85);
    vec3 hot = mix(AMBER * 2.0, mix(vec3(2.6, 1.0, 0.08), WHITE * 4.0, pow(heat, 6.0)), smoothstep(0.0, 0.6, heat));
    light = hot * body * smoothstep(0.0, 0.2, heat) * min(GLOW, 0.8);
    cover = smoothstep(1.5, 0.8, r) * smoothstep(0.0, 0.3, heat) * (1.0 - far) * 0.7;
  } else if (vKind.x < 2.5) {
    // Clarão: um miolo que murcha e pontas de tamanhos sorteados, que somem em poucos centésimos.
    float k = atan(vP.y, vP.x) * 2.387 + vKind.z * 15.0, id = mod(floor(k), 15.0);
    float luck = fract(sin(id * 12.99 + vKind.z * 78.2) * 43758.5), side = abs(fract(k) - 0.5) * 2.0;
    float fade = (1.0 - age) * (1.0 - age);
    float spike = pow(1.0 - side, 2.0 + 4.0 * r) * exp(-r * (5.5 - 3.6 * luck)) * 4.0;
    float glow = exp(-r * r * (7.0 + 20.0 * age)) * 7.0 + spike, halo = exp(-r * r * 1.5);
    light = (WHITE * glow + GOLD * halo * 0.9) * fade * smoothstep(3.0, 1.6, r) * GLOW;
    // O halo dourado também tapa: só somado, ele fica verde em cima do mar de Urano.
    cover = min(0.9, glow * 0.4 + halo * 0.95) * fade;
  } else {
    // Lâmpada: a luz da arma ligada, no bico.
    light = vec3(1.0, 0.035, 0.07) * (exp(-r * 2.4) * 0.7 + exp(-r * r * 30.0) * 3.0) * vKind.z * smoothstep(3.0, 1.5, r) * GLOW;
    cover = exp(-r * r * 3.0) * 0.25 * vKind.z;
  }
  gl_FragColor = vec4(light, cover) * vSize.w;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
