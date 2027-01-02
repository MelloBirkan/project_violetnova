import { BufferGeometry, Mesh, ShaderMaterial, Vector4 } from 'three';
import { Assets } from '../worlds/kit/assets';
import { GLOW, GLOW_OUT } from './glow';

/** Segundos que a casca leva para se fechar em volta da nave e para se desfazer. */
const [CLOSE, OPEN] = [0.09, 0.42];

/**
 * Escudo: uma película de luz azul a 13 cm da nave, na forma dela (`scripts/itens.py`). As células fecham do bico para a
 * cauda, pulsam como no jogo original e no fim murcham uma a uma.
 */
export class Shield extends Mesh<BufferGeometry, ShaderMaterial> {
  private readonly assets = new Assets('itens', true);
  private left = 0;
  private age = 0;
  /** Até o primeiro quadro, que sai vazio: a placa de vídeo se prepara nele, e a primeira batida não trava a tela. */
  private fresh = true;

  constructor() {
    super(
      new BufferGeometry(),
      new ShaderMaterial({
        ...GLOW,
        uniforms: { uFit: { value: new Vector4() }, uAge: { value: 0 }, uLeft: { value: 0 } },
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
  // As células nascem do bico para a cauda e se desfazem ao acaso: cada uma cresce do meio até encostar nas vizinhas, e no
  // fim murcha de volta.
  float born = uAge - (vP.z + 2.2) * ${(CLOSE / 4.4).toFixed(4)}, dies = uLeft - luck * ${(OPEN - 0.12).toFixed(2)};
  float whole = smoothstep(0.0, 0.07, born) * smoothstep(0.0, 0.12, dies), edge = c.w - (1.0 - whole) * 0.3;
  float pixel = length(fwidth(vP)), solid = smoothstep(-0.5 * pixel, 0.5 * pixel, edge);
  if (solid == 0.0) discard;
  edge = max(edge, 0.0);
  // Acende e apaga a cada 0,2 s, como no original: 2,5 vezes por segundo, abaixo do que incomoda quem é sensível a luz piscando.
  float pulse = mix(0.6, 1.0, smoothstep(-0.5, 0.5, cos(uAge * ${(5 * Math.PI).toFixed(4)})));

  // Como numa bolha de sabão, o que se vê é a beirada; de frente a película quase some. A câmera pega o dorso e as asas
  // quase de raspão: a borda só acende bem no limite, para a nave aparecer por dentro. Onde a pele vira depressa esse limite
  // caberia num ponto só da tela e sairia pontilhado: ali ele alarga, e vale a média do quadrado dentro do ponto.
  float facing = abs(dot(normalize(vN), normalize(vView))), turn = max(fwidth(facing), 0.01), sharp = min(3.6, 0.6 / turn);
  vec2 ends = vec2(max(facing - 0.5 * turn, 0.0), facing + 0.5 * turn), left = max(1.0 - ends * sharp, 0.0);
  float rim = (left.x * left.x * left.x - left.y * left.y * left.y) / (3.0 * sharp * (ends.y - ends.x));
  float line = smoothstep(0.01 + pixel, 0.0, edge) * min(1.0, 0.015 / pixel), haze = exp(-edge * 20.0);
  // Uma onda de energia corre pela pele e mostra as células por onde passa.
  float wave = pow(0.5 + 0.5 * sin(vP.z * 2.2 - uAge * 9.0 + luck), 4.0), spark = 1.0 - whole;

  float glow = 0.018 + rim * 2.0 + line * (0.16 + 0.6 * wave) + haze * (0.02 + 0.12 * wave) + spark * 0.5;
  float cover = min(0.07 + rim * 2.6 + line * 0.7 + haze * 0.2 + spark * 0.3, 0.9) * pulse * solid;
  // Azul do original, um passo para o ciano: com menos verde ele vira lilás em cima do laranja de Júpiter. Só o que é muito forte clareia.
  vec3 light = mix(vec3(0.0, 0.32, 1.0), vec3(0.25, 0.72, 1.3), smoothstep(0.3, 1.2, glow)) * glow * pulse * solid;
  ${GLOW_OUT}
}`;
