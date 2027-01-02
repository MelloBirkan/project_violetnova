import { describe, expect, test } from 'bun:test';
import { type Mesh, Triangle, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import sheet from '../public/mundos/netuno/nuvens.json';
import { unpack } from '../src/worlds/kit/arches';
import { scatter } from '../src/worlds/kit/clouds';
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
}
