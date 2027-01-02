import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, MathUtils, Mesh, ShaderMaterial } from 'three';
import type { Frame, Part } from '../../render/types';
import type { Assets } from '../kit/assets';
import { makeStars } from '../kit/stars';

/** O pedaço de céu que a foto da Via Láctea cobre, em graus. Os mesmos números de scripts/mercurio-ceu.py. */
const BAND = { side: 62, low: -4, high: 26 };

/**
 * Céu preto, estrelas e, rente ao horizonte, a Via Láctea bem fraca. De costas para o Sol, Vênus e a Terra aparecem cheias:
 * são os dois pontos mais fortes, e a Lua vem colada na Terra, como a sonda MESSENGER fotografou.
 */
export class Sky implements Part {
  readonly root = new Group();
  private readonly band = makeBand();

  constructor(private readonly assets: Assets) {
    const stars = makeStars({
      seed: 2011,
      count: 520,
      light: 1.15,
      planets: [
        { az: 12.5, el: 12.2, size: 3.4, color: new Color(1.5, 1.42, 1.2) },
        { az: -9.6, el: 14.6, size: 2.8, color: new Color(0.72, 0.95, 1.35) },
        { az: -9.28, el: 14.5, size: 1.7, color: new Color(0.3, 0.29, 0.27) },
      ],
    });
    stars.material.transparent = true;
    stars.material.blending = AdditiveBlending;
    this.band.renderOrder = 9;
    stars.renderOrder = 10;
    this.root.add(this.band, stars);
  }

  /** Sem a foto o jogo continua, só com as estrelas. */
  async load(): Promise<void> {
    const map = await this.assets.texture('via-lactea.webp', { color: true }).catch(() => null);
    if (!map) return;
    this.band.material.uniforms.uMap.value = map;
    this.band.visible = true;
  }

  update({ camera }: Frame): void {
    this.root.position.copy(camera.position);
  }
}

/** Uma tira curva com a foto, no fundo de tudo. */
function makeBand(): Mesh<BufferGeometry, ShaderMaterial> {
  const [position, uv, index]: number[][] = [[], [], []];
  const columns = 24;
  for (let i = 0; i <= columns; i++) {
    const a = MathUtils.degToRad((i / columns) * 2 * BAND.side - BAND.side);
    for (const [v, el] of [[1, BAND.low], [0, BAND.high]]) {
      position.push(Math.sin(a) * 1000, Math.tan(MathUtils.degToRad(el)) * 1000, -Math.cos(a) * 1000);
      uv.push(i / columns, v);
    }
    if (i) index.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3)).setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new ShaderMaterial({
    depthWrite: false,
    side: DoubleSide,
    uniforms: { uMap: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; varying vec2 vUv;
      void main() {
        // Licença da arte, não astronomia: sem ar não há azul no horizonte. Este, bem fraco, recorta a parede que está na sombra.
        float el = mix(${BAND.high.toFixed(1)}, ${BAND.low.toFixed(1)}, vUv.y);
        float glow = exp(-max(el - 3.0, 0.0) / 3.2) * (1.0 - smoothstep(16.0, ${BAND.high.toFixed(1)}, el)) * mix(1.1, 0.3, vUv.x);
        gl_FragColor = vec4(texture2D(uMap, vUv).rgb * 0.06 + vec3(0.011, 0.024, 0.042) * glow, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
