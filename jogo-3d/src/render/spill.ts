import { CustomBlending, DoubleSide, DstColorFactor, DynamicDrawUsage, GreaterDepth, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, PlaneGeometry, ShaderMaterial } from 'three';
import { CFG } from '../config';

/** Distância, em metros, em que a luz cai à metade. */
const HALF = 2.4;
/** Daqui em diante ela não chega. */
const REACH = HALF * 3.2;

/**
 * Luz dos tiros no chão e na rocha, sem luz nova na cena. Um retângulo fica escondido atrás da superfície e só pinta o
 * que está na frente dele: multiplica a cor que já está na tela, então o relevo e a textura continuam lá. A força sai da
 * distância até a luz, medida no plano do chão ou no da face da rocha. O dardo ilumina com o rastro inteiro: numa rajada
 * uma luz emenda na outra, em vez de piscar.
 */
export class Spill extends Mesh<InstancedBufferGeometry, ShaderMaterial> {
  private readonly lamp: InstancedBufferAttribute;
  private readonly wall: InstancedBufferAttribute;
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
        depthFunc: GreaterDepth,
        side: DoubleSide,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: OneFactor,
        uniforms: { uShip: { value: 0 } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
      }),
    );
    const buffer = (size: number) => new InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(DynamicDrawUsage);
    geometry.setAttribute('aLamp', (this.lamp = buffer(4)));
    geometry.setAttribute('aWall', (this.wall = buffer(3)));
    this.frustumCulled = false;
    // Antes dos tiros e depois do cenário, para o brilho deles não ser multiplicado.
    this.renderOrder = 1;
  }

  /** `ship`: altura em que a nave está. */
  begin(ship: number): void {
    this.used = 0;
    this.material.uniforms.uShip.value = ship;
  }

  /** Luz em (0, y, z), com `trail` metros de rastro para trás, sobre o chão. */
  floor(y: number, z: number, trail: number, strength: number): void {
    this.put(y, z, trail, strength, 0, CFG.world.ground, y - CFG.world.ground);
  }

  /** A mesma luz sobre a face de uma formação, no plano z = `face`. */
  rock(y: number, z: number, trail: number, face: number, strength: number): void {
    this.put(y, z, trail, strength, 1, face, Math.max(z - face, face - z - trail));
  }

  end(): void {
    this.visible = this.used > 0;
    this.geometry.instanceCount = this.used;
    this.lamp.needsUpdate = this.wall.needsUpdate = true;
  }

  private put(y: number, z: number, trail: number, strength: number, upright: number, plane: number, away: number): void {
    if (this.used === this.capacity || away >= REACH || strength <= 0) return;
    this.lamp.setXYZW(this.used, trail, y, z, strength);
    // Quanto mais longe da superfície, menor a mancha: o retângulo só tem o tamanho dela, para não pintar à toa.
    this.wall.setXYZ(this.used++, upright, plane, Math.sqrt(REACH ** 2 - Math.max(away, 0) ** 2));
  }
}

const VERTEX = /* glsl */ `
attribute vec4 aLamp;
attribute vec3 aWall;
varying vec3 vAt;
varying float vOver;
flat varying vec4 vLamp;
void main() {
  const float GROUND = ${CFG.world.ground.toFixed(2)};
  vLamp = aLamp;
  bool upright = aWall.x > 0.5;
  float reach = aWall.z;
  vAt = upright
    ? vec3(position.x * reach, aLamp.y + position.y * reach, aWall.y)
    : vec3(position.x * reach, aWall.y, aLamp.z + aLamp.x * 0.5 + position.y * (reach + aLamp.x * 0.5));
  // Mesmo lugar na tela, só que mais fundo: 1,2 m abaixo do chão ou 7 m atrás da face, para o relevo ficar todo na frente.
  float push = upright ? 7.0 / (cameraPosition.z - aWall.y) : 1.2 / (cameraPosition.y - aWall.y);
  // Da luz da rocha fica de fora o chão que se vê na frente dela: ele já tem a dele, e acabaria numa risca reta.
  vOver = upright ? vAt.y - GROUND - (cameraPosition.y - GROUND) * push / (1.0 + push) : 9.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(vAt + (vAt - cameraPosition) * push, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uShip;
varying vec3 vAt;
varying float vOver;
flat varying vec4 vLamp;
void main() {
  // Até o ponto mais perto do rastro, que brilha menos que a ponta.
  float back = vAt.z - vLamp.z, near = clamp(back, 0.0, vLamp.x);
  vec3 away = vec3(vAt.x, vAt.y - vLamp.y, back - near);
  float force = vLamp.w * (1.0 - 0.6 * near / max(vLamp.x, 0.1)) * smoothstep(0.0, 2.0, vOver);
  // A nave está na frente de tudo isso, e a luz do chão lá adiante não é dela.
  vec2 over = cameraPosition.xy + (vAt.xy - cameraPosition.xy) * cameraPosition.z / (cameraPosition.z - vAt.z);
  force *= smoothstep(0.75, 1.2, length((over - vec2(0.0, uShip + 0.15)) / vec2(2.9, 1.2)));
  vec3 gain = vec3(1.0, 0.68, 0.26) * force * max(1.0 / (1.0 + dot(away, away) * ${(1 / HALF ** 2).toFixed(4)}) - 0.09, 0.0);
  #ifdef TONE_MAPPING
    // Direto na tela a cor já está comprimida.
    gain = pow(1.0 + gain, vec3(0.5)) - 1.0;
  #endif
  gl_FragColor = vec4(gain, 1.0);
}`;
