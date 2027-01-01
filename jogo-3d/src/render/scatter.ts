import { BufferGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { rng } from '../sim/rng';
import { moonDetail } from './detail';
import { groundHeight, PERIOD, type Heightfield, type Rock } from './heightfield';
import { moonMaterial } from './moon';
import type { Frame, Tier } from './types';

/** Pedras até este raio só aparecem perto; as maiores, até o horizonte. */
export const SMALL = 0.65;
/** Metros à frente em que cada grupo aparece e em que entra no mapa de sombra. */
const RANGE = { small: { seen: 104, shadow: 64 }, large: { seen: 400, shadow: 112 } };
type Range = (typeof RANGE)[keyof typeof RANGE];
/** Metros atrás da nave que a câmera ainda pode ver. */
const BACK = 20;
/** As pedras são trocadas de tantos em tantos metros. */
const STRIDE = 16;

/** Sorteia as pedras: muitas pequenas, poucas grandes, juntas em volta das crateras novas. */
export function placeRocks(field: Heightfield): Rock[] {
  const rand = rng(1972);
  const rocks: Rock[] = [];
  const add = (x: number, z: number, max: number) => {
    const r = Math.min(max, 0.1 * (1 - rand()) ** (-1 / 1.9));
    const side = Math.abs(x);
    // No caminho da nave só pedrinhas: nada que pareça obstáculo.
    if (side > PERIOD / 2 || (side > 100 && r < SMALL) || (side - r < 5 && r > 0.2) || (side < 11 && r > 0.6)) return;
    rocks.push({ x, y: groundHeight(x, z), z, r });
  };
  for (let i = 0; i < 2000; i++) {
    const u = rand() * 2 - 1;
    add(u * Math.abs(u) ** 0.6 * 160, (rand() - 0.5) * PERIOD, 1.1);
  }
  for (const c of field.craters) {
    if (c.fresh < 0.45 || c.r < 1.5) continue;
    const count = Math.min(46, 2 + c.r * c.r * c.fresh * 0.7);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const d = c.r * (0.75 + 1.9 * rand() ** 2);
      add(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, Math.min(1.75, 0.16 + c.r * 0.13));
    }
  }
  return rocks;
}

/** Pedra angulosa: uma bola cortada por planos sorteados, com as quinas um pouco gastas. */
function rockGeometry(seed: number, detail: number): BufferGeometry {
  const rand = rng(seed);
  const g = new IcosahedronGeometry(1, detail);
  const cuts = Array.from({ length: 11 }, () => ({
    n: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
    d: 0.55 + 0.4 * rand(),
  }));
  const [sx, sy, sz] = [0.9 + 0.35 * rand(), 0.62 + 0.25 * rand(), 0.75 + 0.3 * rand()];
  const p = g.getAttribute('position');
  const v = new Vector3();
  const sum = new Map<string, Vector3>();
  const key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = 1;
    for (const c of cuts) {
      const k = v.dot(c.n);
      if (k > 0) r = Math.min(r, c.d / k);
    }
    v.multiplyScalar(r);
    p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  g.computeVertexNormals();
  const flat = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    if (!sum.has(k)) sum.set(k, new Vector3());
    sum.get(k)!.add(v.fromBufferAttribute(flat, i));
  }
  const normal: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const soft = sum.get(key(i))!.clone().normalize();
    v.fromBufferAttribute(flat, i).lerp(soft, 0.45).normalize();
    normal.push(v.x, v.y, v.z);
  }
  g.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  g.deleteAttribute('uv');
  return g;
}

interface Batch {
  mesh: InstancedMesh;
  /** Matrizes do período inteiro, da pedra mais perto da câmera para a mais longe. */
  all: Float32Array;
  range: Range;
  /** Quantas pedras a janela tem e quantas cabem no mapa de sombra. */
  count: number;
  casters: number;
}

/** Pedras soltas. Uma janela anda com a nave e copia só as que estão perto. */
export class Scatter {
  readonly root = new Group();
  private readonly batches: Batch[] = [];
  private readonly shipZ = { value: 0 };
  private window = NaN;

  constructor(tier: Tier, rocks: readonly Rock[]) {
    const smallest = [0.2, 0.13, 0][tier];
    const small = rocks.filter((r) => r.r >= smallest && r.r < SMALL);
    const large = rocks.filter((r) => r.r >= SMALL);
    const shapes = tier === 2 ? 3 : 2;
    const [smallMaterial, largeMaterial] = [this.material(RANGE.small, tier), this.material(RANGE.large, tier)];
    for (let k = 0; k < shapes; k++) {
      const mine = (_: Rock, i: number) => i % shapes === k;
      this.add(small.filter(mine), rockGeometry(11 + k * 7, 0), RANGE.small, smallMaterial, tier > 0);
      this.add(large.filter(mine), rockGeometry(47 + k * 7, tier === 2 ? 2 : 1), RANGE.large, largeMaterial, true);
    }
  }

  update(f: Frame): void {
    this.shipZ.value = f.ship.z;
    const at = Math.floor(f.ship.z / STRIDE);
    if (at === this.window) return;
    this.window = at;
    for (const b of this.batches) this.fill(b, at * STRIDE);
  }

  private material({ seen }: Range, tier: Tier): Material {
    return moonMaterial({
      color: 0x5a5b5d,
      detail: moonDetail(),
      detailScale: 2.2,
      detailStrength: 0.9,
      projection: tier === 2 ? 'triplanar' : 'xz',
      detailTaps: 1,
      key: `rocks${seen}`,
      patch: (shader) => {
        shader.uniforms.uShipZ = this.shipZ;
        // A pedra cresce na borda da janela, em vez de surgir pronta.
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\nuniform float uShipZ;`)
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            transformed *= 1.0 - smoothstep(${(seen - 34).toFixed(1)}, ${(seen - 18).toFixed(1)}, uShipZ - instanceMatrix[3].z);`,
          );
      },
    });
  }

  private add(rocks: Rock[], geometry: BufferGeometry, range: Range, material: Material, cast: boolean): void {
    rocks.sort((a, b) => b.z - a.z);
    const all = new Float32Array(rocks.length * 16);
    const rand = rng(rocks.length);
    const m = new Matrix4();
    const q = new Quaternion();
    const tilt = new Quaternion();
    const [up, axis, p, s] = [new Vector3(0, 1, 0), new Vector3(), new Vector3(), new Vector3()];
    rocks.forEach((rock, i) => {
      axis.set(rand() - 0.5, 0, rand() - 0.5).normalize();
      q.setFromAxisAngle(up, rand() * Math.PI * 2).premultiply(tilt.setFromAxisAngle(axis, rand() * 0.5));
      m.compose(p.set(rock.x, rock.y + rock.r * (0.3 * rand() - 0.1), rock.z), q, s.setScalar(rock.r)).toArray(all, i * 16);
    });
    const mesh = new InstancedMesh(geometry, material, rocks.length);
    mesh.frustumCulled = false;
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    const batch: Batch = { mesh, all, range, count: 0, casters: 0 };
    // Só as mais próximas entram no mapa de sombra; a das outras já está desenhada no chão.
    mesh.onBeforeShadow = () => void (mesh.count = batch.casters);
    mesh.onAfterShadow = () => void (mesh.count = batch.count);
    this.batches.push(batch);
    this.root.add(mesh);
  }

  private fill(b: Batch, ship: number): void {
    const { mesh, all } = b;
    const out = mesh.instanceMatrix.array;
    const back = ship + STRIDE + BACK;
    const start = Math.floor((back + PERIOD / 2) / PERIOD) * PERIOD;
    b.count = b.casters = 0;
    for (let shift = start; shift > start - 2 * PERIOD; shift -= PERIOD)
      for (let i = 0; i < all.length; i += 16) {
        const z = all[i + 14] + shift;
        if (z > back || z < ship - b.range.seen) continue;
        const o = b.count++ * 16;
        for (let k = 0; k < 16; k++) out[o + k] = all[i + k];
        out[o + 14] = z;
        if (z > ship - b.range.shadow) b.casters = b.count;
      }
    mesh.count = b.count;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, b.count * 16);
    mesh.instanceMatrix.needsUpdate = true;
  }
}
