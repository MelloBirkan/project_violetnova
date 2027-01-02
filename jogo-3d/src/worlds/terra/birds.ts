import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three';
import type { Frame, Part } from '../../render/types';

/** As três gralhas: quanto cada uma voa para o lado, para cima e para trás da primeira, em metros. */
const FLOCK = [[0, 0, 0], [3.6, -0.8, 3.1], [-2.9, 0.7, 5.4]];
/** Meia gralha vista de cima, em metros: lado e comprimento (o bico aponta para -z). */
const HALF = [[0, -0.25], [0.05, -0.08], [0.045, 0.1], [0, 0.17], [0.24, -0.16], [0.24, 0.07], [0.5, -0.02], [0.46, 0.07], [0.08, 0.3]];
const FACES = [0, 1, 3, 1, 2, 3, 1, 4, 2, 4, 5, 2, 4, 6, 5, 6, 7, 5, 3, 2, 8];

/** Gralhas que cruzam o céu no rumo da nave, mais devagar que ela: surgem ao longe e somem por cima da câmera. Dão o tamanho das colinas. */
export class Birds implements Part {
  readonly root: Mesh<BufferGeometry, ShaderMaterial>;

  constructor() {
    const shape: number[] = [];
    const place: number[] = [];
    FLOCK.forEach((spot, i) => {
      for (const side of [-1, 1])
        for (const k of FACES) {
          shape.push(HALF[k][0] * side, HALF[k][1], i);
          place.push(...spot);
        }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(shape, 3));
    geometry.setAttribute('place', new Float32BufferAttribute(place, 3));
    const uniforms = { uTime: { value: 0 }, uShip: { value: 0 } };
    this.root = new Mesh(geometry, new ShaderMaterial({ side: DoubleSide, uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT }));
    this.root.frustumCulled = false;
  }

  update(f: Frame): void {
    const { uTime, uShip } = this.root.material.uniforms;
    uTime.value = f.time % 3600;
    uShip.value = f.ship.z;
  }
}

const VERTEX = /* glsl */ `
attribute vec3 place;
uniform float uTime, uShip;
varying float vFar;
void main() {
  float luck = position.z * 1.7;
  // Umas batidas e um planeio, cada uma no seu tempo; a ponta da asa vem atrasada.
  float effort = 0.15 + 0.85 * smoothstep(-0.5, 0.2, sin(uTime * 0.9 + luck));
  float beat = uTime * 23.0 + luck * 4.0;
  float inner = 0.12 + 0.55 * effort * sin(beat), outer = -0.05 + 0.75 * effort * sin(beat - 0.9);
  float side = abs(position.x), a = max(0.0, min(side, 0.24) - 0.05), b = max(0.0, side - 0.24);
  vec3 wing = vec3(sign(position.x) * (min(side, 0.05) + a * cos(inner) + b * cos(outer)), a * sin(inner) + b * sin(outer) - 0.03 * effort * sin(beat), position.y);

  // Voam a 11 m/s. O caminho tem 230 m e dá a volta: na ponta de longe elas encolhem, na de perto já estão atrás da câmera.
  float path = (11.0 * uTime + uShip + 150.0) / 230.0, lap = floor(path);
  vFar = path - lap;
  vec3 p = place + vec3(mod(lap, 2.0) * 44.0 - 22.0, 22.0 + 3.0 * sin(lap * 2.3), uShip + 20.0 - 230.0 * vFar);
  p += vec3(1.6 * sin(uTime * 0.21 + luck) + 9.0 * sin(uTime * 0.07), 0.8 * sin(uTime * 0.37 + luck * 2.0), 1.2 * sin(uTime * 0.3 + luck));
  gl_Position = projectionMatrix * viewMatrix * vec4(p + wing * (1.0 - smoothstep(0.85, 1.0, vFar)), 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying float vFar;
void main() {
  // Preta de perto, azulada pelo ar de longe.
  gl_FragColor = vec4(mix(vec3(0.018, 0.018, 0.022), vec3(0.20, 0.27, 0.36), 0.75 * vFar), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
