import { describe, expect, test } from 'bun:test';
import { BufferAttribute, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import { rng } from '../src/sim/rng';
import { fracture, mirror, nuclei, whole } from '../src/worlds/kit/fracture';

/** Uma argola do tamanho de um portal, com costura na folha, como as malhas de verdade. */
const ring = new TorusGeometry(8, 2.4, 14, 60);
const count = ring.attributes.position.count;
ring.setAttribute('sheetUv', ring.attributes.uv);
ring.setAttribute('color', new BufferAttribute(new Uint8Array(count * 4).fill(200), 4, true));
whole(ring);

const rand = rng(3);
const cores = nuclei(ring, rand);
const broken = fracture(ring, cores, rand);

const corner = (g: BufferGeometry, i: number) => new Vector3().fromBufferAttribute(g.attributes.position as BufferAttribute, i);
const name = (v: Vector3) => v.toArray().map((n) => Math.round(n * 1000)).join();

/** Por pedaço: as arestas no sentido em que aparecem. */
function pieces(g: BufferGeometry): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const index = g.index!.array;
  for (let t = 0; t < index.length; t += 3) {
    const luck = g.attributes.piece.getW(index[t]);
    const at = [0, 1, 2].map((k) => name(corner(g, index[t + k])));
    expect([1, 2].every((k) => g.attributes.piece.getW(index[t + k]) === luck)).toBe(true);
    out.set(luck, [...(out.get(luck) ?? []), ...at.map((a, k) => `${a}>${at[(k + 1) % 3]}`).filter((e) => e.split('>')[0] !== e.split('>')[1])]);
  }
  return out;
}

describe('formação que se parte', () => {
  test('os núcleos ficam dentro da pedra', () => {
    expect(cores.length).toBeGreaterThan(40);
    for (const c of cores) expect(Math.hypot(Math.hypot(c.x, c.y) - 8, c.z)).toBeLessThan(2.4);
  });

  for (const [title, g] of [['de um lado', broken], ['espelhado', mirror(broken)]] as const)
    test(`cada pedaço é fechado, ${title}`, () => {
      const all = pieces(g);
      expect(all.size).toBe(cores.length);
      for (const edges of all.values()) {
        const seen = new Map<string, number>();
        for (const e of edges) seen.set(e, (seen.get(e) ?? 0) + 1);
        for (const [e, times] of seen) expect(seen.get(e.split('>').reverse().join('>'))).toBe(times);
      }
    });

  test('a superfície continua a mesma', () => {
    const area = (g: BufferGeometry, skin: boolean) => {
      const index = g.index!.array;
      let sum = 0;
      for (let t = 0; t < index.length; t += 3) {
        if (skin && g.attributes.sheetUv.getY(index[t]) < 0) continue;
        const [a, b, c] = [0, 1, 2].map((k) => corner(g, index[t + k]));
        sum += b.sub(a).cross(c.sub(a)).length() / 2;
      }
      return sum;
    };
    expect(area(broken, true) / area(ring, false)).toBeCloseTo(1, 1);
  });
});
