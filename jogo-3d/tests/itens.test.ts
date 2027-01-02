import { beforeEach, describe, expect, test } from 'bun:test';
import { Matrix4, Vector3, type BufferGeometry, type InstancedMesh } from 'three';
import { BEND, bendDrop } from '../src/render/bend';
import { carve, crystal, heart } from '../src/render/gems';
import { Items } from '../src/render/items';
import { Shield } from '../src/render/shield';
import type { Ship } from '../src/render/ship';
import { Shots } from '../src/render/shots';
import { Spill } from '../src/render/spill';
import { starGeometry } from '../src/render/star';
import type { Frame } from '../src/render/types';
import type { Item, Shot } from '../src/sim/types';

const KINDS = ['vida', 'arma', 'dados'] as const;
const SHAPES: Record<Item['kind'], BufferGeometry> = { vida: carve(heart()), arma: starGeometry(1), dados: carve(crystal()) };

const corners = (g: BufferGeometry, t: number) => [0, 1, 2].map((i) => new Vector3().fromBufferAttribute(g.attributes.position as never, t * 3 + i));
const triangles = (g: BufferGeometry) => Array.from({ length: g.attributes.position.count / 3 }, (_, t) => corners(g, t));

/** O que a peça tapa vista de frente, em uma grade de 48 x 48 encaixada no tamanho dela. */
function silhouette(g: BufferGeometry): boolean[] {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const faces = triangles(g);
  return Array.from({ length: 48 * 48 }, (_, i) => {
    const x = min.x + ((i % 48) + 0.5) / 48 * (max.x - min.x);
    const y = min.y + (Math.floor(i / 48) + 0.5) / 48 * (max.y - min.y);
    return faces.some(([a, b, c]) => {
      const side = (p: Vector3, q: Vector3) => (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
      return side(a, b) > 0 && side(b, c) > 0 && side(c, a) > 0;
    });
  });
}

/** Só o que os colecionáveis e os tiros usam da nave. */
function fakeShip() {
  const calls: string[] = [];
  const ship = { root: { position: new Vector3(0, 6, 0) }, nose: new Vector3(0, 5.7, -2.1), armed: 0, sweep: () => calls.push('sweep'), recoil: () => calls.push('recoil') };
  return { ship: ship as unknown as Ship, calls };
}

const frame = (patch: Partial<Frame> = {}) =>
  ({
    dt: 1 / 60, time: 1, phase: 'playing', ship: new Vector3(0, 6, 0), vy: 0, thrust: false, speed: 20, range: 50, gates: [], items: [], shots: [], shield: 0, weapon: 0,
    camera: { position: new Vector3(0, 8, 9.6) }, ...patch,
  }) as unknown as Frame;

/** Chão reto, como nos mundos com ar; a Lua tem o teste dela. */
beforeEach(() => void (BEND.value = 0));

const item = (kind: Item['kind'], z: number, taken = false): Item => ({ id: 1, kind, z, y: 6, taken });
const meshOf = (items: Items, kind: Item['kind']) => items.root.children[KINDS.indexOf(kind)] as InstancedMesh;
/** Do segundo quadro em diante: o primeiro só prepara a placa de vídeo. */
const started = <T extends Items | Shots>(part: T): T => {
  part.update(frame());
  return part;
};

describe('formas', () => {
  for (const kind of KINDS)
    test(`${kind}: fechada, virada para fora e com mais ou menos 1,2 m`, () => {
      const g = SHAPES[kind];
      const sum = new Vector3();
      let volume = 0;
      for (const [a, b, c] of triangles(g)) {
        const n = new Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
        sum.add(n);
        volume += n.dot(a) / 6;
      }
      // Numa casca sem buraco, as áreas orientadas se anulam.
      expect(sum.length()).toBeLessThan(1e-3);
      expect(volume).toBeGreaterThan(0.05);
      g.computeBoundingBox();
      const size = g.boundingBox!.getSize(new Vector3());
      expect(size.y).toBeGreaterThan(1.05);
      expect(size.y).toBeLessThan(1.3);
    });

  test('os contornos são diferentes sem ajuda da cor', () => {
    const maps = KINDS.map((k) => silhouette(SHAPES[k]));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
      const both = maps[i].filter((v, k) => v && maps[j][k]).length;
      const any = maps[i].filter((v, k) => v || maps[j][k]).length;
      expect(both / any).toBeLessThan(0.8);
    }
  });
});

test('o primeiro quadro desenha cada coisa uma vez, sem tamanho, para nada travar depois', () => {
  const { ship } = fakeShip();
  const [items, shots, shield] = [new Items(1, ship), new Shots(1, ship), new Shield()];
  const shown = () => {
    items.update(frame());
    shots.update(frame());
    shield.set(0, 1 / 60);
    return [...items.root.children, ...shots.root.children, shield].map((mesh) => mesh.visible);
  };
  expect(shown()).not.toContain(false);
  const at = new Matrix4();
  for (const kind of KINDS) {
    meshOf(items, kind).getMatrixAt(0, at);
    expect(at.getMaxScaleOnAxis()).toBe(0);
  }
  expect(shown()).not.toContain(true);
});

describe('colecionáveis', () => {
  test('a peça só cresce na tela enquanto chega', () => {
    const items = started(new Items(1, fakeShip().ship));
    const matrix = new Matrix4();
    let before = 0;
    for (let ahead = 170; ahead > 4; ahead -= 3) {
      items.update(frame({ items: [item('vida', ahead)] }));
      meshOf(items, 'vida').getMatrixAt(0, matrix);
      const seen = new Vector3().setFromMatrixColumn(matrix, 1).length() / (ahead + 9.6);
      expect(seen).toBeGreaterThan(before);
      before = seen;
    }
  });

  test('a peça que passou sem ser pega some antes de chegar à câmera', () => {
    const items = started(new Items(1, fakeShip().ship));
    const shown = (ahead: number) => {
      items.update(frame({ items: [item('vida', ahead)] }));
      return meshOf(items, 'vida').count;
    };
    expect(shown(0)).toBe(1);
    expect(shown(-4)).toBe(0);
  });

  test('pegar acende a nave, puxa a peça e acaba antes de meio segundo', () => {
    const { ship, calls } = fakeShip();
    const items = started(new Items(1, ship));
    const got = item('dados', 2);
    got.taken = true;
    items.update(frame({ items: [got] }));
    expect(meshOf(items, 'dados').visible).toBe(false);
    items.take(got);
    expect(calls).toEqual(['sweep']);
    items.update(frame({ items: [got] }));
    expect(meshOf(items, 'dados').visible).toBe(true);
    for (let i = 1; i < 30; i++) items.update(frame({ items: [got], time: 1 + i / 60 }));
    expect(items.root.children.some((c) => c.visible)).toBe(false);
  });

  test('depois da meta as peças somem em menos de meio segundo, e só voltam no recomeço', () => {
    const items = started(new Items(1, fakeShip().ship));
    const size = () => {
      items.update(frame({ items: [item('arma', 30), item('vida', 60)] }));
      const at = new Matrix4();
      meshOf(items, 'arma').getMatrixAt(0, at);
      return meshOf(items, 'arma').visible ? at.getMaxScaleOnAxis() : 0;
    };
    const whole = size();
    items.leave();
    const seen = Array.from({ length: 30 }, size);
    for (const [i, s] of seen.entries()) expect(s).toBeLessThanOrEqual(seen[i - 1] ?? whole);
    expect(seen[11]).toBeWithin(whole * 0.1, whole * 0.9);
    expect(seen[29]).toBe(0);
    // Nem o halo de longe fica para trás.
    expect(items.root.children.some((c) => c.visible)).toBe(false);
    items.reset();
    expect(size()).toBeCloseTo(whole, 5);
  });

  test('recomeçar apaga o que estava a caminho da nave', () => {
    const items = started(new Items(0, fakeShip().ship));
    items.take(item('arma', 1));
    items.take(item('vida', 1));
    items.reset();
    items.update(frame());
    expect(items.root.children.some((c) => c.visible)).toBe(false);
  });

  test('peças demais não estouram a memória reservada', () => {
    const items = started(new Items(1, fakeShip().ship));
    items.update(frame({ items: Array.from({ length: 40 }, (_, i) => item('arma', 20 + i * 4)) }));
    expect(meshOf(items, 'arma').count).toBeLessThanOrEqual(meshOf(items, 'arma').instanceMatrix.count);
  });
});

describe('tiros', () => {
  const streaks = (shots: Shots) => (shots.root.children[1] as InstancedMesh).geometry;
  const shot = (z: number): Shot => ({ id: 3, z, y: 6 });

  test('o dardo sai da ponta do bico e entra na linha da simulação', () => {
    const { ship } = fakeShip();
    const shots = started(new Shots(1, ship));
    const height = (z: number) => {
      shots.update(frame({ shots: [shot(z)] }));
      return streaks(shots).attributes.aBorn.getY(0);
    };
    expect(height(2.1)).toBeCloseTo(ship.nose.y, 2);
    expect(height(40)).toBeCloseTo(6, 2);
    // Logo depois do disparo, o rastro ainda nasce no bico.
    const { aFly, aLook } = streaks(shots).attributes;
    expect(height(4) - aFly.getY(0) * aLook.getY(0)).toBeCloseTo(ship.nose.y, 1);
  });

  test('na Lua, o dardo e a peça descem com a curva do chão', () => {
    const { ship } = fakeShip();
    const [shots, items] = [started(new Shots(1, ship)), started(new Items(1, ship))];
    const height = (bend: number) => {
      BEND.value = bend;
      const f = frame({ shots: [shot(40)], items: [item('vida', 40)] });
      shots.update(f);
      items.update(f);
      const at = new Matrix4();
      meshOf(items, 'vida').getMatrixAt(0, at);
      return [streaks(shots).attributes.aBorn.getY(0), at.elements[13]];
    };
    const [flat, curved] = [height(0), height(1)];
    for (const i of [0, 1]) expect(flat[i] - curved[i]).toBeCloseTo(bendDrop(49.6), 4);
  });

  test('segurando o gatilho, nenhum dardo fica sem ser desenhado', () => {
    // Na Terra: 72 m/s à frente da nave, um tiro a cada 0,15 s, até 50 m do bico.
    const shots = started(new Shots(1, fakeShip().ship));
    const flying = Array.from({ length: 5 }, (_, i) => ({ id: i, z: 2.1 + (4 - i) * 72 * 0.15, y: 6 }));
    shots.update(frame({ shots: flying }));
    const newest = streaks(shots).attributes.aBorn;
    const drawn = Array.from({ length: newest.count }, (_, i) => -newest.getZ(i));
    for (const { z } of flying) expect(drawn.some((d) => Math.abs(d - z) < 0.01)).toBe(true);
  });

  test('numa rajada rente ao chão e perto da rocha, nenhuma luz fica de fora', () => {
    const { ship } = fakeShip();
    ship.nose.y = 3;
    const shots = started(new Shots(1, ship));
    const flying = Array.from({ length: 5 }, (_, i) => ({ id: i, z: 10 + i * 8, y: 3 }));
    const gates = flying.map(({ z }, index) => ({ index, z: z + 4, y: 9, gap: 5.2, look: 0, passed: false, broken: false }));
    shots.fire(flying[0]);
    shots.blast(new Vector3(0, 3, -30));
    shots.update(frame({ dt: 0, shots: flying, gates }));
    // Cinco dardos, cada um no chão e na rocha, o clarão no bico e os dois do impacto.
    expect((shots.root.children[0] as Spill).geometry.instanceCount).toBe(13);
  });

  test('atirar dá o coice; o impacto some sozinho e o recomeço apaga tudo', () => {
    const { ship, calls } = fakeShip();
    const shots = started(new Shots(1, ship));
    const shown = () => shots.root.children.some((c) => c.visible);
    shots.fire(shot(2.1));
    expect(calls).toEqual(['recoil']);
    shots.blast(new Vector3(0, 6, -30));
    shots.update(frame());
    expect(shown()).toBe(true);
    shots.reset();
    shots.update(frame());
    expect(shown()).toBe(false);
    shots.blast(new Vector3(0, 6, -30));
    for (let i = 0; i < 90; i++) shots.update(frame({ time: 1 + i / 60 }));
    expect(shown()).toBe(false);
  });

  test('em rajada, o clarão no bico encolhe', () => {
    const { ship } = fakeShip();
    const shots = started(new Shots(1, ship));
    const size = (wait: number) => {
      shots.update(frame({ dt: wait }));
      shots.fire(shot(2.1));
      shots.update(frame({ dt: 0 }));
      return streaks(shots).attributes.aLook.getX(0);
    };
    const first = size(1);
    expect(size(0.15)).toBeLessThan(first / 2);
    expect(size(0.15)).toBeLessThan(first / 2);
    expect(size(1)).toBeCloseTo(first, 5);
  });

  test('a luz no chão só pinta até onde chega: encolhe com a altura do tiro e some', () => {
    const spill = new Spill(4);
    spill.begin(6);
    for (const y of [1, 4, 7, 9]) spill.floor(y, -10, 0, 1);
    spill.end();
    const { aWall } = spill.geometry.attributes;
    const reach = [0, 1, 2].map((i) => aWall.getZ(i));
    expect(spill.geometry.instanceCount).toBe(3);
    // Na beirada do retângulo, a distância até a luz é sempre a mesma: a que ela alcança.
    for (const [i, y] of [1, 4, 7].entries()) expect(Math.hypot(reach[i], y)).toBeCloseTo(Math.hypot(reach[0], 1), 4);
  });

  test('uma rajada e vários impactos seguidos cabem na memória reservada', () => {
    const shots = started(new Shots(2, fakeShip().ship));
    for (let i = 0; i < 12; i++) shots.blast(new Vector3(0, 6, -20 - i));
    shots.update(frame({ shots: Array.from({ length: 30 }, (_, i) => shot(4 + i * 1.5)) }));
    const g = streaks(shots) as BufferGeometry & { instanceCount: number };
    expect(g.instanceCount).toBeLessThanOrEqual(g.attributes.aBorn.count);
  });
});
