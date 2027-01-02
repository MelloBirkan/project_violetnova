import { describe, expect, test } from 'bun:test';
import { BoxGeometry, BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../src/sim/rng';
import { bricks, cards, shed } from '../src/worlds/kit/masonry';

const fill = (g: BufferGeometry, name: string, size: number, value: number) => g.setAttribute(name, new BufferAttribute(new Float32Array(g.attributes.position.count * size).fill(value), size));
const color = (g: BufferGeometry, alpha: number) => g.setAttribute('color', new BufferAttribute(new Uint8Array(g.attributes.position.count * 4).fill(alpha), 4, true));

/** Um bloco de 1,2 x 0,5 x 0,9 m, com a frente em z = 2, do qual só existem os lados pedidos (os do BoxGeometry, de 0 a 5). */
function block(x: number, sides: number[], alpha = 100, height = 0.5): BufferGeometry {
  const g = new BoxGeometry(1.2, height, 0.9).translate(x, 0, 1.55);
  const index = Array.from(g.index!.array);
  g.setIndex(sides.flatMap((s) => index.slice(s * 6, s * 6 + 6)));
  return color(g.setAttribute('sheetUv', g.attributes.uv).setAttribute('faceUv', g.attributes.uv.clone()), alpha);
}

const [RIGHT, TOP, FRONT] = [0, 2, 4];
const spots = [-3, 0, 3];
const wall = mergeGeometries([block(-3, [FRONT]), block(0, [FRONT, TOP]), block(3, [FRONT, TOP, RIGHT]), block(6, [FRONT], 255), block(9, [FRONT], 100, 0.08)]);
const broken = bricks(wall, [1, 1], rng(5));

describe('muralha que se parte nos próprios blocos', () => {
  const solid = new Mesh(broken, new MeshBasicMaterial({ side: DoubleSide }));
  const { piece, position } = broken.attributes;

  test('cada bloco anda inteiro, e o miolo escuro e as tiras ficam de fora', () => {
    const owners = new Map<string, Set<number>>();
    for (const i of broken.index!.array) {
      const near = spots.find((x) => Math.abs(position.getX(i) - x) < 0.67);
      expect(near).toBeDefined();
      const key = [0, 1, 2, 3].map((k) => piece.getComponent(i, k)).join();
      owners.set(key, (owners.get(key) ?? new Set()).add(near!));
    }
    expect([...owners.values()].map((s) => s.size)).toEqual([1, 1, 1]);
  });

  test('nenhum lado falta, de onde quer que se olhe', () => {
    for (const x of spots)
      for (const axis of [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)])
        for (const way of [1, -1]) {
          const middle = new Vector3(x + 0.13, 0.07, 1.72);
          const hits = new Raycaster(middle, axis.clone().multiplyScalar(way), 0, 1.4).intersectObject(solid);
          expect(hits.length).toBeGreaterThan(0);
        }
  });
});

test('no instante do golpe, com os blocos ainda no lugar, não se vê o outro lado por uma junta', () => {
  const pair = bricks(mergeGeometries([block(0, [FRONT]), block(1.26, [FRONT])]), [1, 1], rng(5));
  const ray = new Raycaster(new Vector3(0.63, 0.1, 3), new Vector3(0, 0, -1));
  expect(ray.intersectObject(new Mesh(pair, new MeshBasicMaterial({ side: DoubleSide }))).length).toBeGreaterThan(0);
});

test('na malha leve os lados de um bloco não se tocam: a quina para fora os junta, a de dentro não', () => {
  const pieces = (...parts: BufferGeometry[]) => {
    const { piece } = bricks(mergeGeometries(parts), [1, 1], rng(5)).attributes;
    return new Set(Array.from({ length: piece.count }, (_, i) => piece.getW(i))).size;
  };
  const top = block(0, [TOP]).translate(0, 0.03, -0.03);
  expect(pieces(block(0, [FRONT]), top)).toBe(1);
  // O bloco de cima, recuado 60 cm: a frente dele nasce do meio do topo do de baixo.
  expect(pieces(block(0, [FRONT]), top, block(0, [FRONT]).translate(0, 0.53, -0.6))).toBe(2);
  // O do lado, na mesma fiada.
  expect(pieces(block(0, [FRONT]), top, block(1.23, [FRONT]))).toBe(2);
});

test('as folhas soltas nascem em cima dos ramos, e o sorteio diz quem é quem', () => {
  const leaf = (x: number) => color(fill(new BoxGeometry(0.1, 0.1, 0.1).translate(x, 0, 0), 'sheetUv', 2, 0.5), 200);
  const quad = color(block(0, [FRONT]), 200);
  quad.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0, 0.1, 0.1, 0]), 3)).setAttribute('sheetUv', new BufferAttribute(new Float32Array(8), 2));
  const twigs = cards(mergeGeometries([leaf(0), leaf(5)]), rng(1));
  const all = shed(twigs, quad, 40, rng(2));
  const { piece, position } = all.attributes;
  const first = twigs.attributes.position.count;
  expect(position.count).toBe(first + 160);
  for (let i = 0; i < position.count; i++) {
    expect(piece.getW(i) >= 1).toBe(i >= first);
    expect(Math.min(Math.abs(position.getX(i)), Math.abs(position.getX(i) - 5))).toBeLessThan(0.2);
  }
});
