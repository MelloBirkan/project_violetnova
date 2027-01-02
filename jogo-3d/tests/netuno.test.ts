import { describe, expect, test } from 'bun:test';
import { type BufferGeometry, type Mesh, Ray, Triangle, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sheet from '../public/mundos/netuno/nuvens.json';
import type { Tier } from '../src/render/types';
import { rng } from '../src/sim/rng';
import { unpack } from '../src/worlds/kit/arches';
import { scatter } from '../src/worlds/kit/clouds';
import { fracture, nuclei } from '../src/worlds/kit/fracture';
import { FLOCKS, SEED } from '../src/worlds/netuno';

const sprites = sheet as unknown as Record<string, { at: number[]; grid: number[]; cells: string }>;
/** Metade do vão mais estreito que um portal pode ter, em metros. */
const WINDOW = 5.5;
/** O espaçamento das nuvens em cada nível de qualidade. */
const THIN = [1.7, 1.15, 1];

test('nenhuma nuvem tapa o vão de um portal', () => {
  for (const thin of THIN)
    // A câmera voa em x = 0: o que está mais perto que o portal e fora da largura do vão nunca aparece na frente dele.
    for (const c of scatter(FLOCKS, SEED, thin)) expect(c.left < 0 ? -c.left - c.width : c.left).toBeGreaterThanOrEqual(WINDOW);
});

test('toda nuvem dos bandos está na folha, com a malha certa', () => {
  for (const { left, right } of FLOCKS) for (const name of [...left, ...right]) expect(sprites[name]).toBeDefined();
  for (const { at, grid, cells } of Object.values(sprites)) {
    expect(Math.min(...at)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...at)).toBeLessThanOrEqual(1);
    expect(cells).toHaveLength(grid[0] * grid[1]);
    expect(cells).toContain('1');
  }
});

/** O contorno do vão visto de frente: do meio até o gelo, em metros, em 180 direções. */
function outline(g: BufferGeometry): number[] {
  const [index, position, ray] = [g.index!.array, g.attributes.position.array, new Ray(new Vector3(), new Vector3(0, 0, -1))];
  const faces: Triangle[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const face = new Triangle(...([0, 1, 2].map((k) => new Vector3().fromArray(position, index[t + k] * 3)) as [Vector3, Vector3, Vector3]));
    if ([face.a, face.b, face.c].some((v) => Math.abs(v.x) < 10 && Math.abs(v.y) < 7)) faces.push(face);
  }
  const hit = new Vector3();
  return Array.from({ length: 180 }, (_, i) => {
    const [x, y] = [Math.cos(i * Math.PI / 90), Math.sin(i * Math.PI / 90)];
    let [free, wall] = [0, 9];
    while (wall - free > 0.01) {
      const mid = (free + wall) / 2;
      ray.origin.set(x * mid, y * mid, 30);
      if (faces.some(({ a, b, c }) => ray.intersectTriangle(a, b, c, false, hit))) wall = mid;
      else free = mid;
    }
    return free;
  });
}

for (const tier of [0, 1, 2]) {
  const file = Bun.file(`${import.meta.dir}/../public/mundos/netuno/portais-${tier}.glb`);
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await file.arrayBuffer(), '');
  const meshes = new Map((scene.children as Mesh[]).map((m) => [m.name, m]));

  describe(`geada do nível ${tier}`, () => {
    for (const [name, mesh] of meshes) {
      if (!name.endsWith('-folhas')) continue;
      const [leaf, rock] = [mesh, meshes.get(name.replace('-folhas', ''))!].map(unpack);
      const tufts = leaf.attributes.position;

      test(`${name}: nenhum ramo entra no vão nem no caminho da nave`, () => {
        for (let i = 0; i < tufts.count; i++) {
          const [x, y] = [tufts.getX(i), tufts.getY(i)];
          expect(Math.abs(x)).toBeGreaterThan(3.1);
          expect(Math.hypot(x / 6.5, y / 3.5)).toBeGreaterThan(1);
        }
      });

      test(`${name}: todo tufo nasce no gelo`, () => {
        const [foot, corner, spot, face] = [new Vector3(), new Vector3(), new Vector3(), new Triangle()];
        for (let i = 0; i < tufts.count; i += 4) {
          // Os dois primeiros pontos de cada cartão são o pé dele.
          foot.fromBufferAttribute(tufts, i).add(corner.fromBufferAttribute(tufts, i + 1)).divideScalar(2);
          let near = Infinity;
          for (let t = 0; t < rock.index!.count; t += 3) {
            face.setFromAttributeAndIndices(rock.attributes.position, rock.index!.getX(t), rock.index!.getX(t + 1), rock.index!.getX(t + 2));
            near = Math.min(near, face.closestPointToPoint(foot, spot).distanceTo(foot));
          }
          expect(near).toBeLessThan(0.4);
        }
      });
    }
  });

  describe(`gelo do nível ${tier}`, () => {
    const portals = [...meshes].filter(([name]) => /^portal\d$/.test(name)).map(([, mesh]) => unpack(mesh));
    const outlines = portals.map(outline);

    test('cada portal tem uma janela só dele, mesmo espelhada', () => {
      const apart = (a: number[], b: number[]) => a.reduce((sum, r, i) => sum + Math.abs(r - b[i]), 0) / a.length;
      outlines.forEach((a, i) => {
        for (const b of outlines.slice(i + 1)) for (const other of [b, b.map((_, k) => b[(270 - k) % 180])]) expect(apart(a, other)).toBeGreaterThan(0.25);
      });
    });

    test('nenhuma torre termina cortada reta', () => {
      for (const g of portals) {
        const [index, { position }] = [g.index!.array, g.attributes];
        const top = Math.max(...Array.from({ length: position.count }, (_, i) => position.getY(i)));
        const [face, n] = [new Triangle(), new Vector3()];
        let flat = 0;
        for (let t = 0; t < index.length; t += 3) {
          face.setFromAttributeAndIndices(position, index[t], index[t + 1], index[t + 2]);
          if (Math.min(face.a.y, face.b.y, face.c.y) > top - 0.15 && face.getNormal(n).y > 0.97) flat += face.getArea();
        }
        expect(flat).toBeLessThan(0.3);
      }
    });

    test('nenhuma face grande é pintada como se olhasse para trás', () => {
      const [face, out, n] = [new Triangle(), new Vector3(), new Vector3()];
      for (const g of portals) {
        const [index, { position, normal }] = [g.index!.array, g.attributes];
        for (let t = 0; t < index.length; t += 3) {
          face.setFromAttributeAndIndices(position, index[t], index[t + 1], index[t + 2]);
          if (face.getArea() < 0.02) continue;
          face.getNormal(out);
          for (let k = 0; k < 3; k++) expect(out.dot(n.fromBufferAttribute(normal, index[t + k]))).toBeGreaterThan(0);
        }
      }
    });

    test('a quebra cabe no que o nível aguenta', () => {
      portals.forEach((near, k) => {
        // No nível 0 quem se parte é a malha de longe.
        const g = tier ? near : unpack(meshes.get(`portal${k}-longe`)!);
        const rand = rng(k + 1);
        const broken = fracture(g, nuclei(near, rand), rand, tier as Tier);
        expect(broken.index!.count / 3).toBeLessThan([4_500, 16_500, 26_000][tier]);
      });
    });

    // O nível leve não tem triângulos para isso.
    if (tier)
      test('a beirada do vão é lascada: metade dela muda de rumo a cada palmo', () => {
        for (const line of outlines) {
          const at = line.map((r, i) => new Vector3(r * Math.cos(i * Math.PI / 90), r * Math.sin(i * Math.PI / 90)));
          /** De cada ponto, até onde a beirada segue reta. */
          const ends = at.map((a, i) => {
            const straight = (end: number) => {
              const chord = at[end % 180].clone().sub(a).normalize();
              for (let k = i + 1; k < end; k++) if (at[k % 180].clone().sub(a).cross(chord).length() > 0.015) return false;
              return true;
            };
            let end = i + 2;
            while (straight(end + 1)) end++;
            return at[end % 180].distanceTo(a);
          });
          expect(ends.sort((a, b) => a - b)[ends.length / 2]).toBeLessThan(0.75);
        }
      });
  });
}
