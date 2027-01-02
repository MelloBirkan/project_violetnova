import { Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from 'three';
import type { Frame, Part } from '../../render/types';
import { AIR_GLSL, type Air } from '../kit/sky';

/** Para onde o vento sopra, em x e z: para a frente e para a direita, atravessado às ondinhas da areia. */
const WIND = [0.5, -0.866] as const;
/** Os fiapos: voltas do ruído por metro ao longo do vento, e por segundo. */
const RUN = { slow: [0.007, 0.06], quick: [0.02, 0.15] } as const;

export const windUniforms = () => ({ uWind: { value: [0, 0] } });

/** Anda com o vento. Só a fração importa: assim a conta não perde casas depois de muito voo. */
export const blow = ({ uWind }: ReturnType<typeof windUniforms>, time: number): void => {
  uWind.value[0] = (time * RUN.slow[1]) % 1;
  uWind.value[1] = (time * RUN.quick[1]) % 1;
};

/** Fiapos de areia que o vento leva rente ao chão, compridos e em rajadas. São desenhados no próprio chão, e seguem o relevo. */
export const STREAKS = /* glsl */ `
uniform vec2 uWind;
float streaks(vec2 p) {
  float along = dot(p, vec2(${WIND[0]}, ${WIND[1]})), across = dot(p, vec2(${-WIND[1]}, ${WIND[0]}));
  float gust = texture2D(uManchas, vec2(along * ${RUN.slow[0]} - uWind.x, across * 0.011)).b;
  float thread = texture2D(uManchas, vec2(along * ${RUN.quick[0]} - uWind.y, across * 0.27 + 0.4 * gust)).b;
  return smoothstep(0.48, 0.75, gust) * smoothstep(0.5, 0.8, thread);
}`;

/** Redemoinho, em metros: a folha em que é desenhado, a distância em que se levanta e a que some. E de quantos em quantos segundos vem outro. */
const DEVIL = { wide: 42, tall: 88, from: 330, until: 125, every: 27 };

/** Redemoinho de poeira ao longe: de vez em quando um se levanta, gira, anda devagar com o vento e se desfaz. */
export class DustDevil implements Part {
  readonly root: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly uniforms = { uTime: { value: 0 }, uForce: { value: 0 } };
  private turn = -1;
  private from = { x: 0, z: 0 };

  /** `noise`: as manchas do chão, que servem de ruído. */
  constructor(air: Air, noise: IUniform) {
    const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...air.uniforms, ...this.uniforms, uManchas: noise },
      vertexShader: /* glsl */ `
        varying vec2 vAt; varying vec3 vRay;
        void main() {
          vAt = vec2(uv.x * 2.0 - 1.0, uv.y);
          vec4 world = modelMatrix * vec4(position, 1.0);
          vRay = world.xyz - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * world;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uManchas; uniform float uTime; uniform float uForce;
        varying vec2 vAt; varying vec3 vRay;
        ${AIR_GLSL}
        void main() {
          // Fino, mais largo e torto no alto, com uma saia de areia no pé.
          float wide = mix(0.07, 0.4, pow(vAt.y, 0.8)) + 0.16 * exp(-vAt.y * 40.0);
          float s = (vAt.x - 0.3 * vAt.y * sin(vAt.y * 4.0 - uTime * 0.6)) / wide;
          if (abs(s) > 1.0) discard;
          // O ruído enrolado num tubo, em espiral: corre depressa no meio e se aperta nas beiradas, e a coluna parece girar.
          float turn = asin(s) * 0.15;
          float n = 0.6 * texture2D(uManchas, vec2(turn - vAt.y * 0.5 + uTime * 0.13, vAt.y * 1.1 - uTime * 0.03)).b
            + 0.4 * texture2D(uManchas, vec2(turn * 2.5 - vAt.y * 1.3 + uTime * 0.37, vAt.y * 2.9 - uTime * 0.1)).b;
          float soft = (1.0 - s * s) * (1.0 - s * s);
          float body = soft * smoothstep(0.2, 0.7, n) * (1.0 - smoothstep(0.1, 1.0, vAt.y)) * 1.4;
          vec3 color = mix(vec3(0.3, 0.13, 0.08), vec3(0.8, 0.37, 0.23), smoothstep(0.7, -0.7, s + n - 0.5));
          // É ele mesmo poeira: o ar na frente o apaga menos do que apagaria uma rocha.
          gl_FragColor = vec4(mix(color, throughAir(color, vRay, 4.0), 0.6), uForce * min(0.9, body));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.root = new Mesh(new PlaneGeometry(DEVIL.wide, DEVIL.tall).translate(0, DEVIL.tall / 2 - 1, 0), material);
  }

  update({ time, ship }: Frame): void {
    const turn = Math.floor(time / DEVIL.every);
    const age = time - turn * DEVIL.every;
    if (turn !== this.turn) {
      // Ora de um lado, ora do outro, e nunca à mesma distância do caminho.
      this.turn = turn;
      this.from = { x: (turn % 2 ? -1 : 1) * (58 + 30 * Math.abs(Math.sin(turn * 78.2))), z: ship.z - DEVIL.from };
    }
    this.root.position.set(this.from.x + 2.6 * WIND[0] * age, 0, this.from.z + 2.6 * WIND[1] * age);
    const force = Math.min(1, age / 4, (ship.z - this.root.position.z - DEVIL.until) / 60);
    this.root.visible = force > 0;
    this.uniforms.uForce.value = force;
    this.uniforms.uTime.value = time % 600;
  }

  reset(): void {
    this.turn = -1;
  }
}
