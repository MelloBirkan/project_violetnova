import { Group, MathUtils, Mesh, PlaneGeometry, ShaderMaterial, type PerspectiveCamera } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Frame, Part } from '../../render/types';
import type { Assets } from '../kit/assets';
import { makeStars } from '../kit/stars';

const { clamp, degToRad, lerp } = MathUtils;

/** Raio na tela, como tangente do ângulo: 3,9° de largura, o dobro da Terra real. */
const RADIUS = 0.034;
/** Ar fora do disco, em raios. */
const MARGIN = 1.08;
/** Inclinação do eixo na tela: o norte pende para a direita. */
const TILT = degToRad(-20);

/** Céu preto, poucas estrelas paradas e a Terra. Desenhado por último e só onde não há nada na frente. */
export class Sky implements Part {
  readonly root = new Group();
  private readonly earth = makeEarth();
  private aspect = 0;

  constructor(private readonly assets: Assets) {
    const stars = makeStars({ seed: 1969, count: 130 });
    stars.renderOrder = 10;
    this.earth.renderOrder = 11;
    this.root.add(stars, this.earth);
  }

  /** Foto da Terra. Sem ela o jogo continua, só que com o céu vazio. */
  async load(): Promise<void> {
    const map = await this.assets.texture('terra.webp', { color: true }).catch(() => null);
    if (!map) return;
    this.earth.material.uniforms.uMap.value = map;
    this.earth.visible = true;
  }

  update(f: Frame): void {
    this.root.position.copy(f.camera.position);
    const { aspect } = f.camera as PerspectiveCamera;
    if (aspect === this.aspect) return;
    this.aspect = aspect;
    // À direita do portal e abaixo do título, com a tela em pé ou deitada.
    const wide = clamp((aspect - 0.5) / 1.1, 0, 1);
    this.earth.position.set(lerp(0.215, 0.5, wide), lerp(0.265, 0.235, wide), -1).multiplyScalar(1000);
  }
}

/**
 * Um quadrado virado para a tela com a foto da Terra de frente para o sol. O shader põe a noite,
 * o ar azul da borda e o sol no mar, na direção do sol do jogo.
 */
function makeEarth(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    depthWrite: false,
    uniforms: { uMap: { value: null }, uSun: { value: SUN_DIR } },
    vertexShader: /* glsl */ `
      varying vec2 vP;
      void main() {
        vP = position.xy * ${MARGIN.toFixed(2)};
        gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap; uniform vec3 uSun;
      varying vec2 vP;
      const mat2 TURN = mat2(${Math.cos(TILT).toFixed(4)}, ${(-Math.sin(TILT)).toFixed(4)}, ${Math.sin(TILT).toFixed(4)}, ${Math.cos(TILT).toFixed(4)});
      void main() {
        float r = length(vP);
        float edge = fwidth(r);
        vec3 n = vec3(vP / max(r, 1.0), sqrt(max(0.0, 1.0 - r * r)));
        vec3 map = texture2D(uMap, (TURN * n.xy) * vec2(0.5, -0.5) + 0.5).rgb;
        float mu = dot(n, uSun);
        // O ar espalha um resto de luz para dentro da noite.
        float day = smoothstep(-0.05, 0.16, mu) * (0.12 + 0.88 * pow(max(mu, 0.0), 0.75));
        // O sol no mar: uma mancha larga e prateada, porque as ondas espalham o reflexo.
        float sea = smoothstep(0.35, 0.65, (map.b - map.r) / max(map.b, 0.01));
        float glint = exp(-38.0 * (1.0 - dot(n, normalize(uSun + vec3(0.0, 0.0, 1.0))))) * sea;
        float air = pow(1.0 - n.z, 3.0);
        vec3 disc = map * (1.0 - 0.5 * air) + vec3(0.34, 0.33, 0.29) * glint + vec3(0.07, 0.20, 0.50) * air + vec3(0.0, 0.003, 0.010);
        vec3 halo = vec3(0.10, 0.28, 0.72) * exp(-max(r - 1.0, 0.0) * 70.0) * (1.0 - smoothstep(1.02, ${MARGIN.toFixed(2)}, r));
        gl_FragColor = vec4(mix(disc, halo, smoothstep(1.0 - edge, 1.0 + edge, r)) * day * 1.75, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.scale.setScalar(RADIUS * 1000 * MARGIN);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
