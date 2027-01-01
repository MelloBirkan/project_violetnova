import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Shape,
  Vector2,
  type MeshStandardMaterial,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { Flames, heroMaterial, NOZZLE } from './flames';
import type { Frame, Part, Tier } from './types';
import { Spring, unpack, Violet } from './violet';

const { clamp, damp } = MathUtils;

/** Do modelo (nariz em -X, 1,9 de comprimento) para o jogo (nariz em -Z, metros). */
const TO_SHIP = new Matrix4().set(0, 0, -2.39, 0, 0, 2.6, 0, 0, 2.2, 0, 0, 0, 0, 0, 0, 1);
/** Onde a Violet senta, no espaço da nave, e o tamanho dela: maior que a escala real, como na arte original. */
const SEAT = { y: 0.14, z: -0.9, scale: 0.64 };

export const modelUrl = (name: string, tier: Tier) => `${import.meta.env.BASE_URL}models/${name}${tier > 0 ? '' : '-leve'}.glb`;

/** NOVA-22 com a Violet na cabine. A raiz fica no centro da caixa de colisão. */
export class Ship implements Part {
  readonly root = new Group();
  /** Inclinação de voo: a raiz é do jogo, que gira a nave na batida. */
  private readonly body = new Group();
  private readonly violet: Violet;
  private readonly flames: Flames;
  private readonly glow = { value: 0 };
  private readonly pitch = new Spring(8, 0.55);
  private burst = 0;

  constructor(private readonly tier: Tier) {
    this.violet = new Violet(tier);
    this.flames = new Flames(tier);
    this.violet.root.scale.setScalar(SEAT.scale);
    this.violet.root.position.set(0, SEAT.y, SEAT.z);
    this.violet.seatY = SEAT.y;
    const nozzles = new Mesh(nozzleGeometry(), heroMaterial(tier, { key: 'nozzle', vertexColors: true, color: new Color(0.45, 0.45, 0.45), roughness: 0.45, glow: this.glow }));
    nozzles.receiveShadow = true;
    this.body.position.y = -0.1;
    this.body.add(this.violet.root, nozzles, this.flames);
    this.root.add(this.body);
  }

  async load(): Promise<void> {
    // Não aparece: só faz a sombra.
    const simple = new Mesh(simpleGeometry(), new MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    simple.castShadow = true;
    this.body.add(simple);
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const get = async (name: string) => {
      const url = modelUrl(name, this.tier);
      // Rede de celular falha: tenta mais uma vez antes de desistir.
      const { scene } = await loader.loadAsync(url).catch(() => loader.loadAsync(url));
      scene.updateMatrixWorld();
      return scene.getObjectByProperty('isMesh', true) as Mesh;
    };
    const [ship, violet] = await Promise.all([get('nave'), get('violet')]);
    this.violet.setModel(violet);
    this.body.add(this.hull(ship));
  }

  private hull(source: Mesh): Mesh {
    const geometry = unpack(source);
    // As normais do modelo são onduladas; recalculadas com vincos, as chapas ficam planas e nítidas.
    geometry.deleteAttribute('normal');
    const p = geometry.getAttribute('position');
    // Recolhe os bocais do modelo, que são confusos: os do jogo ficam no lugar.
    for (let i = 0; i < p.count; i++) if (p.getX(i) > 0.66 && Math.abs(p.getZ(i)) < 0.145 && p.getY(i) < -0.06) p.setX(i, 0.66);
    const { map, side } = source.material as MeshStandardMaterial;
    const skin = heroMaterial(this.tier, { key: 'skin', map, side, color: new Color(0.34, 0.34, 0.38), roughness: 0.5, glow: this.glow });
    const mesh = new Mesh(toCreasedNormals(geometry.applyMatrix4(TO_SHIP), 0.5), skin);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Chama dos motores e reação da Violet. */
  press(): void {
    this.burst = 1;
    this.pitch.v += 0.7;
    this.violet.press();
  }

  /** Passou por um portal. */
  cheer(): void {
    this.violet.cheer();
  }

  /** Quase bateu: `side` diz de que lado estava a rocha. */
  scare(side: 'up' | 'down'): void {
    this.violet.scare(side);
  }

  hit(): void {
    this.burst = 0;
    this.violet.hit();
  }

  reset(): void {
    this.burst = 0;
    this.pitch.set(0);
    this.violet.reset();
  }

  update(f: Frame): void {
    // A chama fica enquanto o motor está ligado e some em meio segundo depois.
    this.burst = f.thrust ? 1 : damp(this.burst, 0, 7, f.dt);
    const dead = f.phase === 'dead';
    this.flames.visible = !dead;
    this.flames.set(this.burst, f.time);
    this.glow.value = dead ? 0 : 0.15 + this.burst;
    const pitch = this.pitch.to(dead ? 0 : clamp(f.vy * 0.03 + (f.thrust ? 0.05 : 0), -0.2, 0.22), f.dt);
    this.body.rotation.set(clamp(pitch, -0.26, 0.3), 0, Math.sin(f.time * 0.9) * 0.022);
    this.violet.update(f);
  }
}

/** Dois bocais chatos: casca, borda fina e interior escuro. Anéis retangulares ligados um ao outro. */
function nozzleGeometry(): BufferGeometry {
  const { x, y, hw, hh, z } = NOZZLE;
  // [z, sobra além da boca, claridade do trecho que termina aqui]
  const rings = [
    [z - 0.44, 0.036, 0],
    [z - 0.2, 0.03, 0.11],
    [z, 0.012, 0.06],
    [z, 0, 0.2],
    [z - 0.2, -0.03, 0.02],
    [z - 0.2, -hh, 0.02],
  ];
  const pos: number[] = [];
  const color: number[] = [];
  for (const side of [-1, 1])
    for (let i = 1; i < rings.length; i++)
      for (let k = 0; k < 4; k++) {
        const at = (r: number, c: number) => {
          const [rz, m] = rings[r];
          const [sx, sy] = [[-1, -1], [1, -1], [1, 1], [-1, 1]][c % 4];
          return [side * x + sx * (hw + m), y + sy * (hh + m), rz];
        };
        const [a, b, c, d] = [at(i - 1, k), at(i - 1, k + 1), at(i, k + 1), at(i, k)];
        pos.push(...a, ...b, ...c, ...a, ...c, ...d);
        for (let n = 0; n < 6; n++) color.push(rings[i][2], rings[i][2], rings[i][2] * 0.95);
      }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(color, 3));
  g.computeVertexNormals();
  return g;
}

/** Contorno simples da nave, que não aparece: só faz a sombra. */
function simpleGeometry(): BufferGeometry {
  const half = [
    [-0.95, 0], [-0.75, 0.07], [-0.42, 0.11], [-0.34, 0.22], [-0.05, 0.27], [0.35, 0.7], [0.45, 0.7], [0.51, 0.62],
    [0.62, 0.32], [0.78, 0.48], [0.87, 0.48], [0.94, 0.33], [0.86, 0.19], [0.78, 0.14],
  ];
  const outline = [...half, ...half.slice(1).reverse().map(([a, b]) => [a, -b])].map(([a, b]) => new Vector2(a, b));
  const slab = (points: Vector2[], depth: number) => new ExtrudeGeometry(new Shape(points), { depth, bevelEnabled: false });
  const wing = slab(outline, 0.02).rotateX(Math.PI / 2).translate(0, -0.105, 0);
  const hull = new BoxGeometry(1.1, 0.08, 0.34).toNonIndexed().translate(0.18, -0.15, 0);
  const violet = new CapsuleGeometry(0.115, 0.2, 4, 12).toNonIndexed().translate(SEAT.z / 2.2, 0.09, 0);
  const fins = [-1, 1].map((s) =>
    slab([[0.38, -0.1], [0.75, -0.1], [0.66, 0.23], [0.52, 0.23]].map(([a, b]) => new Vector2(a, b)), 0.012)
      .applyMatrix4(new Matrix4().makeShear(0, 0, 0, s * 0.4, 0, 0))
      .translate(0, 0, s * 0.24),
  );
  return mergeGeometries([wing, hull, violet, ...fins]).applyMatrix4(TO_SHIP);
}
