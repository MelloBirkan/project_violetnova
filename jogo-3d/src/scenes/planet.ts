import { Color, CustomBlending, Matrix3, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Quaternion, ShaderMaterial, Vector2, Vector3, Vector4, type Texture } from 'three';

/** Quanto da volta cabe nos mapas de um planeta só: o lado que a câmera vê. O par está em scripts/cenas.py. */
export const ARC = 0.5625;
/** O mapa dá a volta inteira. */
export const WHOLE = new Vector4(0.5, 0, 1, 1);

/** Como um planeta se parece. Medidas em raios dele; cores em luz linear. */
export interface Skin {
  /** Mapa em latitude e longitude, com o norte em cima. */
  readonly map: Texture;
  /** Onde este planeta está no mapa: meio, topo, largura da volta inteira e altura. Sem isto, é a face que `ARC` cobre. */
  readonly cell?: Vector4;
  /** Força da luz do sol na superfície. */
  readonly light: Color;
  /** Quanto a luz da superfície depende do ângulo: 1 é giz; perto de 0,6 o disco é chapado até a beirada, como na Lua. */
  readonly limb?: number;
  /** Os gigantes giram tão depressa que são achatados: raio de polo a polo dividido pelo do equador. */
  readonly flat?: number;
  /** Cor do ar na beirada; sem ar, fica de fora. */
  readonly air?: Color;
  /** Quanto o ar cobre o disco visto de cima, e a altura em que ele fica três vezes mais ralo. */
  readonly haze?: number;
  readonly height?: number;
  /** Quanto o pôr do sol avermelha. */
  readonly dusk?: number;
  /** O pouco que se vê do lado da noite, e de que lado vem, se for a luz de um mundo vizinho. */
  readonly dark?: Color;
  readonly bounce?: Vector3;
  /** Terra: as cidades acesas. */
  readonly night?: Texture;
  /** Anéis: perfil do raio de dentro ao de fora. */
  readonly ring?: { readonly map: Texture; readonly from: number; readonly to: number };
}

const square = new PlaneGeometry(2, 2);
const [side, up, look] = Array.from({ length: 3 }, () => new Vector3());
const turn = new Quaternion();
const matrix = new Matrix4();

/**
 * Um planeta inteiro em um quadrado virado para a câmera: o raio de cada pixel encontra a bola e os anéis por conta,
 * então a beirada é perfeita em qualquer tamanho, e o ar, os anéis e as sombras de um no outro saem na mesma passagem.
 */
export class Planet extends Mesh<PlaneGeometry, ShaderMaterial> {
  /** Centro, raio, giro e de onde vem o sol, no espaço da cena. */
  readonly place = new Vector3();
  radius = 1;
  readonly turn = new Quaternion();
  readonly sun = new Vector3(0, 0, 1);
  /** Até onde há o que desenhar, em raios: o ar e os anéis. */
  private readonly glow: number;
  private readonly reach: number;
  private readonly flat: number;
  private readonly bounce: Vector3;

  constructor({ map, cell, light, limb = 1, flat = 1, air, haze = 0, height = 0.01, dusk = 0, dark = new Color(0), bounce = new Vector3(), night, ring }: Skin) {
    super(
      square,
      new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        // Fica com os objetos opacos, para a nave e a gata virem depois, mas a beirada se mistura com o céu.
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        defines: { ...(air && { AIR: '' }), ...(night && { NIGHT: '' }), ...(ring && { RING: '' }) },
        uniforms: {
          uMap: { value: map },
          uCell: { value: cell ?? new Vector4(0.5, 0, 1 / ARC, 1) },
          uNight: { value: night },
          uRing: { value: ring?.map },
          uSpan: { value: new Vector2(ring?.from, ring?.to) },
          uLight: { value: light },
          uAir: { value: air },
          uDark: { value: dark },
          uLimb: { value: limb },
          uFlat: { value: flat },
          uHaze: { value: haze },
          uHeight: { value: height },
          uDusk: { value: dusk },
          uPlace: { value: new Vector3() },
          uSide: { value: new Vector3() },
          uUp: { value: new Vector3() },
          uFrom: { value: new Vector3() },
          uTurn: { value: new Matrix3() },
          uEye: { value: new Vector3() },
          uSun: { value: new Vector3() },
          uBounce: { value: new Vector3() },
        },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    this.flat = flat;
    this.bounce = bounce;
    this.glow = air ? 1 + Math.max(9 * height, 0.12) : 1.01;
    this.reach = Math.max(this.glow, ring ? ring.to + 0.05 : 0);
    this.frustumCulled = false;
  }

  /** Ajusta o quadrado e as contas para a câmera em `from`. Chamar depois de mexer em qualquer coisa. */
  aim(from: Vector3): void {
    const u = this.material.uniforms;
    const { place, radius, reach, glow, flat } = this;
    look.copy(place).sub(from);
    const far = look.length() / radius;
    look.normalize();
    // Deitado no eixo maior dos anéis, o quadrado fica bem menor.
    up.set(0, 1, 0).applyQuaternion(this.turn);
    side.crossVectors(look, up).normalize();
    const tilt = Math.abs(up.dot(look));
    up.crossVectors(side, look);
    // De perto, a silhueta de uma bola é maior que o raio dela.
    const swell = (r: number) => (r * far) / Math.sqrt(Math.max(far * far - r * r, 0.05));
    u.uPlace.value.copy(place);
    u.uSide.value.copy(side).multiplyScalar(radius * swell(reach));
    u.uUp.value.copy(up).multiplyScalar(radius * swell(Math.max(glow, reach > glow ? reach * Math.min(1, tilt + reach / far) : 0)));
    u.uFrom.value.copy(from);
    // Daqui em diante as contas são no espaço do planeta, esticado até ele virar uma bola de raio 1.
    turn.copy(this.turn).invert();
    u.uEye.value.copy(from).sub(place).divideScalar(radius).applyQuaternion(turn);
    u.uEye.value.y /= flat;
    u.uSun.value.copy(this.sun).normalize().applyQuaternion(turn);
    u.uBounce.value.copy(this.bounce).applyQuaternion(turn);
    u.uTurn.value.setFromMatrix4(matrix.makeRotationFromQuaternion(turn));
    const m = (u.uTurn.value as Matrix3).multiplyScalar(1 / radius).elements;
    for (const i of [1, 4, 7]) m[i] /= flat;
  }
}

const VERTEX = /* glsl */ `
uniform vec3 uPlace, uSide, uUp, uFrom;
uniform mat3 uTurn;
varying vec3 vRay;
void main() {
  vec3 at = uPlace + uSide * position.x + uUp * position.y;
  vRay = uTurn * (at - uFrom);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 1.0);
  // Está mais longe do que a câmera alcança: sem isto seria cortado.
  gl_Position.z = 0.0;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap, uNight, uRing;
uniform vec4 uCell;
uniform vec3 uLight, uAir, uDark, uEye, uSun, uBounce;
uniform vec2 uSpan;
uniform float uLimb, uFlat, uHaze, uHeight, uDusk;
varying vec3 vRay;
#define PI 3.14159265

#ifdef RING
  // Quanto menor o anel na tela, mais larga a média: as listras finas viram um tom só, sem tremer.
  vec4 ringAt(float r, float wide) {
    float u = (r - uSpan.x) / (uSpan.y - uSpan.x), w = wide / (uSpan.y - uSpan.x);
    vec4 c = textureGrad(uRing, vec2(u, 0.5), vec2(w, 0.0), vec2(0.0));
    // A média passa um pouco das pontas do perfil: cortar ali deixaria degraus.
    return c * clamp(1.0 + min(u, 1.0 - u) / min(w, 0.15), 0.0, 1.0);
  }
#endif

void main() {
  vec3 dir = normalize(vRay);
  float along = -dot(uEye, dir);
  // Ponto do raio mais perto do centro: a distância dele diz se acertou o disco, e por quanto.
  vec3 near = uEye + dir * along;
  float h = length(near);
  float disc = clamp(0.5 + (1.0 - h) / fwidth(h), 0.0, 1.0);
  float deep = sqrt(max(1.0 - h * h, 0.0));
  vec3 p = normalize(near - dir * deep);
  // O chão, o olhar e o sol de verdade, sem o esticado.
  vec3 n = normalize(vec3(p.x, p.y / uFlat, p.z));
  vec3 eye = normalize(vec3(dir.x, dir.y * uFlat, dir.z));
  float noon = dot(n, uSun);
  float facing = max(dot(n, -eye), 0.0);

  vec2 uv = vec2(atan(p.x, p.z) / (2.0 * PI), acos(clamp(p.y, -1.0, 1.0)) / PI);
  // A emenda do mapa dá a volta: sem isto apareceria uma risca de alto a baixo.
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  dx.x = fract(dx.x + 0.5) - 0.5;
  dy.x = fract(dy.x + 0.5) - 0.5;
  uv = uCell.xy + uv * uCell.zw;
  dx *= uCell.zw;
  dy *= uCell.zw;
  vec3 skin = textureGrad(uMap, uv, dx, dy).rgb;

  float day = pow(max(noon, 0.0), uLimb) * pow(max(facing, 0.06), uLimb - 1.0);
  // O sol não é um ponto e o ar espalha: a linha da noite é macia.
  day *= smoothstep(-0.01, 0.06, noon);
  // Baixo no céu, o sol atravessa mais ar e perde primeiro o azul.
  vec3 sunset = exp(-uDusk * vec3(0.12, 0.5, 1.3) / (max(noon, 0.0) + 0.1));
  #ifdef RING
    vec3 sun = normalize(vec3(uSun.x, uSun.y / uFlat, uSun.z));
    // Sombra dos anéis no planeta.
    float up = -p.y / sun.y;
    float hit = length(p.xz + sun.xz * up);
    float blur = max(fwidth(hit), 0.01);
    float veil = up > 0.0 ? ringAt(hit, blur).a : 0.0;
    day *= 1.0 - 0.82 * veil;
  #endif
  vec3 color = skin * (uLight * sunset * day + uDark * max(1.0 + dot(n, uBounce), 0.0));
  #ifdef NIGHT
    float town = textureGrad(uNight, uv, dx, dy).g;
    color += vec3(1.0, 0.62, 0.26) * town * sqrt(town) * 3.6 * smoothstep(0.08, -0.12, noon);
    // O sol refletido no mar, que é onde o mapa é azul: nuvem é branca, e terra não tem azul sobrando.
    float sea = smoothstep(0.3, 0.8, 1.0 - max(skin.r, skin.g) / max(skin.b, 0.001));
    float shine = max(dot(n, normalize(uSun - eye)), 0.0);
    color += uLight * sunset * sea * smoothstep(0.0, 0.1, noon) * (0.07 * pow(shine, 50.0) + 0.1 * pow(shine, 300.0));
  #endif

  #ifdef AIR
    // O mesmo ar por cima do disco e para fora dele: mais grosso quanto mais de lado se olha.
    float high = max(h - 1.0, 0.0) / uHeight;
    float fog = 1.0 - exp(-uHaze / (facing + 0.07) * exp(-high));
    float lit = smoothstep(-0.14, 0.34, noon);
    // Contra o sol o ar acende: é o que desenha a beirada de um planeta na frente da estrela.
    float against = max(dot(eye, uSun), 0.0);
    vec3 glow = uAir * uLight * mix(sunset, vec3(1.0), 0.45) * lit * (1.0 + 2.5 * pow(against, 6.0));
    color = mix(color, glow, fog);
    vec3 halo = glow * (fog + 0.05 * exp(-high * 0.16) * smoothstep(0.0, 0.6, lit));
    // O brilho largo acaba antes da borda do quadrado.
    halo *= smoothstep(1.0 + max(9.0 * uHeight, 0.12), 1.0, h);
    vec4 sum = vec4(mix(halo, color, disc), disc);
  #else
    vec4 sum = vec4(color * disc, disc);
  #endif

  #ifdef RING
    float far = -uEye.y / dir.y;
    vec3 q = uEye + dir * far;
    float r = length(q.xz);
    // Quanto o raio muda de um ponto da tela para o outro, pelo plano dos anéis: direto do raio, sairia em blocos de 2x2.
    vec2 outward = q.xz / r;
    vec4 ring = ringAt(r, 1.4 * length(vec2(dot(outward, dFdx(q.xz)), dot(outward, dFdy(q.xz))))) * step(0.0, far);
    // Sombra do planeta nos anéis.
    float back = dot(q, sun);
    float clear = back > 0.0 ? 1.0 : smoothstep(0.975, 1.02, length(q - sun * back));
    // Visto do lado que o sol não ilumina, o que se vê é a luz que atravessa.
    float through = uEye.y * uSun.y > 0.0 ? 1.0 : 1.4 * (1.0 - ring.a);
    vec4 band = vec4(ring.rgb * (uLight * (0.42 + 0.58 * abs(uSun.y)) * through * clear + uDark), 1.0) * ring.a;
    bool front = far < along - deep;
    sum = front ? band + sum * (1.0 - band.a) : sum + band * (1.0 - sum.a);
  #endif

  gl_FragColor = sum;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
