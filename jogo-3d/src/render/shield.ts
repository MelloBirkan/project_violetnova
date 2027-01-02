import { BufferGeometry, CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Vector4 } from 'three';
import { Assets } from '../worlds/kit/assets';

/** Segundos que a casca leva para se fechar em volta da nave e para se desfazer. */
const [CLOSE, OPEN] = [0.16, 0.42];

/**
 * Escudo: uma pele de luz azul a 13 cm da nave, na forma dela (`scripts/itens.py`). As células fecham do bico para a
 * cauda, pulsam como no jogo original e no fim somem uma a uma. Cobre e soma ao mesmo tempo: no céu claro aparece
 * pelo azul que tapa, no preto pela luz.
 */
export class Shield extends Mesh<BufferGeometry, ShaderMaterial> {
  private readonly assets = new Assets('itens');
  private left = 0;
  private age = 0;
  /** Até o primeiro quadro, que sai vazio: a placa de vídeo se prepara nele, e a primeira batida não trava a tela. */
  private fresh = true;

  constructor() {
    super(
      new BufferGeometry(),
      new ShaderMaterial({
        uniforms: { uFit: { value: new Vector4() }, uAge: { value: 0 }, uLeft: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    this.visible = false;
  }

  async load(): Promise<void> {
    const shell = (await this.assets.model('casca.glb')).children[0] as Mesh<BufferGeometry>;
    this.geometry = shell.geometry;
    // O arquivo guarda as posições em números inteiros; o nó dele traz a medida.
    this.position.copy(shell.position);
    this.scale.copy(shell.scale);
    this.material.uniforms.uFit.value.set(shell.position.x, shell.position.y, shell.position.z, shell.scale.x);
  }

  /** `left`: segundos que restam. */
  set(left: number, dt: number): void {
    this.age = left > this.left ? 0 : this.age + dt;
    this.left = left;
    this.visible = left > 0 || this.fresh;
    this.fresh = false;
    this.material.uniforms.uAge.value = this.age;
    this.material.uniforms.uLeft.value = left;
  }
}

const VERTEX = /* glsl */ `
uniform vec4 uFit;
varying vec3 vP, vN, vView;
void main() {
  vP = position * uFit.w + uFit.xyz;
  vec4 at = modelViewMatrix * vec4(position, 1.0);
  vView = at.xyz;
  vN = normalMatrix * normal;
  gl_Position = projectionMatrix * at;
}`;

const FRAGMENT = /* glsl */ `
uniform float uAge, uLeft;
varying vec3 vP, vN, vView;

// O espaço dividido como bolas empilhadas: a pele corta as células em hexágonos, sem emenda nem esticado.
// xyz = centro da célula, w = metros até a parede dela.
vec4 cell(vec3 p) {
  const float SIZE = 0.56;
  const mat3 TILT = mat3(0.7071, -0.7071, 0.0, 0.5774, 0.5774, 0.5774, -0.4082, -0.4082, 0.8165);
  p = TILT * (p + vec3(0.0, 0.16, 0.0)) / SIZE;
  float a = 9.0, b = 9.0;
  vec3 near, next;
  for (int i = 0; i < 4; i++) {
    vec3 o = i == 0 ? vec3(0.0) : 0.5 - 0.5 * vec3(i == 1, i == 2, i == 3);
    vec3 d = fract(p - o + 0.5) - 0.5;
    float r = dot(d, d);
    if (r < a) { b = a; next = near; a = r; near = d; }
    else if (r < b) { b = r; next = d; }
  }
  return vec4(p - near, (b - a) / (2.0 * length(next - near)) * SIZE);
}

void main() {
  vec4 c = cell(vP);
  float luck = fract(sin(dot(floor(c.xyz * 2.0 + 0.5), vec3(12.99, 78.23, 37.72))) * 43758.5);
  // Nasce do bico para a cauda e se desfaz célula por célula; cada uma acende ao nascer e ao sumir.
  float born = uAge - (vP.z + 2.2) * ${(CLOSE / 4.4).toFixed(4)};
  float dies = uLeft - luck * ${(OPEN - 0.1).toFixed(2)};
  if (min(born, dies) < 0.0) discard;
  float there = smoothstep(0.0, 0.03, born) * smoothstep(0.0, 0.1, dies);
  float spark = exp(-born * 16.0) + exp(-dies * 18.0) * step(uLeft, ${OPEN.toFixed(2)});
  // Acende e apaga a cada 0,2 s, como no original: 2,5 vezes por segundo, abaixo do que incomoda quem é sensível a luz piscando.
  float pulse = mix(0.5, 1.0, smoothstep(-0.5, 0.5, cos(uAge * ${(5 * Math.PI).toFixed(4)})));

  float facing = abs(dot(normalize(vN), normalize(vView)));
  // A câmera vê o dorso e as asas quase de raspão: a borda só acende bem no limite, para a nave aparecer por dentro.
  float rim = max(1.0 - facing * 3.2, 0.0);
  rim *= rim;
  float pixel = length(fwidth(vP));
  float line = smoothstep(0.012 + pixel, 0.0, c.w) * min(1.0, 0.02 / pixel), haze = exp(-c.w * 22.0);
  // Uma onda de energia corre pela pele.
  float wave = 0.5 + 0.5 * sin(vP.z * 2.6 - uAge * 9.0 + luck * 1.6);

  float glow = rim * 1.3 + line * (0.25 + 0.65 * wave) + haze * (0.03 + 0.1 * wave) + 0.012 + spark * (0.1 + 0.4 * haze);
  // Onde há luz, tapa: o azul somado ao chão laranja de Marte ou de Júpiter viraria roxo.
  float cover = 1.0 - 0.93 * (1.0 - min(rim * 2.4, 0.92)) * (1.0 - 0.85 * line) * (1.0 - 0.25 * haze) * (1.0 - 0.1 * min(spark, 1.0));
  // Azul do original, 100 100 255; só o que é muito forte clareia. Quase sem vermelho: a curva da lente já puxa o azul para o lilás.
  vec3 light = mix(vec3(0.0, 0.06, 1.0), vec3(0.1, 0.42, 1.0), clamp(glow * 0.6 - 0.1, 0.0, 1.0)) * glow * 1.3;
  #ifndef TONE_MAPPING
    light *= 1.45;
  #endif
  pulse *= there;
  gl_FragColor = vec4(light * pulse, cover * pulse);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
