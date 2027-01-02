import { describe, expect, test } from 'bun:test';
import { CFG, physicsFor } from '../src/config';
import { LEVELS, type Control, type Level } from '../src/data/levels';
import { WORLDS, type World } from '../src/data/worlds';
import { fly } from '../src/sim/bot';
import { courseFor, gateStream, reach, type Gate } from '../src/sim/gates';
import { itemStream } from '../src/sim/items';
import { Sim } from '../src/sim/sim';

const levels = Object.values(LEVELS);

/** As 27 combinações de mundo e nível. */
const each = (check: (world: World, level: Level, i: number) => void) => levels.forEach((level) => WORLDS.forEach((world, i) => check(world, level, i)));

const take = <T>(stream: Iterator<T, never>, count: number): T[] => Array.from({ length: count }, () => stream.next().value);

describe('ritmo', () => {
  test('o tempo entre portais é o do original nas 27 combinações', () => {
    // Segundos no Fácil, da Terra a Netuno. O Médio é metade e o Difícil, três décimos.
    const easy = [5, 4.55, 4.17, 3.85, 3.57, 3.33, 3.125, 2.94, 2.78];
    const share = { facil: 1, medio: 0.5, dificil: 0.3 };
    each((world, level, i) => {
      const { spacing, speed } = courseFor(world, level);
      expect(Math.abs(spacing / speed - easy[i] * share[level.id])).toBeLessThan(0.006);
    });
  });

  test('a nave vai de 18 m/s na Terra a 23,9 m/s em Netuno, e só corre mais para não colar as rochas', () => {
    each((world, level, i) => {
      const { spacing, speed } = courseFor(world, level);
      const cruise = 18 + (i * 4.4) / 6;
      if (spacing > CFG.gate.closest + 1e-9) expect(speed).toBeCloseTo(cruise);
      else expect(speed).toBeGreaterThanOrEqual(cruise);
      expect(spacing).toBeGreaterThan(36 - 1e-9);
    });
    expect(courseFor(WORLDS[6], LEVELS.facil).speed).toBeCloseTo(22.4);
  });

  test('há um colecionável a cada 3 s na Terra, e cada mundo é 10% mais apressado', () => {
    each((world, level, i) => {
      const course = courseFor(world, level);
      const items = take(itemStream(1, physicsFor(world), course), 200);
      const seconds = (items[199].z - items[0].z) / 199 / course.speed;
      expect(Math.abs(seconds - 3 / (1 + 0.1 * i))).toBeLessThan(0.02);
    });
  });
});

describe('percurso', () => {
  test('todo vão está ao alcance do anterior e tem rocha embaixo e em cima', () => {
    each((world, level) => {
      const p = physicsFor(world);
      const course = courseFor(world, level);
      for (let seed = 1; seed <= 20; seed++) {
        let y: number = CFG.ship.startY;
        for (const g of take(gateStream(seed, p, course), 100)) {
          expect(Math.abs(g.y - y)).toBeLessThanOrEqual(reach(p, course) + 1e-9);
          expect(g.y).toBeGreaterThanOrEqual(CFG.world.gapY[0]);
          expect(g.y).toBeLessThanOrEqual(CFG.world.gapY[1]);
          y = g.y;
        }
      }
    });
  });

  test('nenhum colecionável nasce a menos de 3 m da rocha, nem fora da altura em que a nave voa', () => {
    each((world, level) => {
      const p = physicsFor(world);
      const course = courseFor(world, level);
      const gates: Gate[] = take(gateStream(7, p, course), 500);
      for (const { y, z } of take(itemStream(7, p, course), 100)) {
        const nearest = Math.min(...gates.map((g) => Math.abs(g.z - z)));
        expect(nearest - CFG.gate.depth / 2 - CFG.item.size / 2).toBeGreaterThan(3);
        expect(y).toBeGreaterThan(CFG.world.ground + CFG.item.size);
        expect(y).toBeLessThan(CFG.world.ceiling - CFG.item.size);
      }
    });
  });
});

test('mais da metade dos colecionáveis pede um desvio: quem só mira nos vãos leva, em média, menos da metade', () => {
  const caught: number[] = [];
  each((world, level) => {
    const sim = new Sim({ world: { ...world, goal: Infinity }, level, control: 'segurar', seed: 5 });
    let taken = 0;
    while (sim.score < 120) {
      // Sem ver os colecionáveis, o piloto não vai atrás de nenhum.
      const { items } = sim;
      sim.items = [];
      fly(sim);
      sim.items = items;
      sim.step();
      taken += sim.events.filter((e) => e.type === 'item').length;
      sim.events.length = 0;
    }
    caught.push(taken / take(itemStream(5, sim.physics, sim.course), 2000).filter((i) => i.z < sim.z).length);
  });
  expect(caught.reduce((a, b) => a + b) / caught.length).toBeLessThan(0.5);
  // Na Lua a nave mal sai do lugar: lá quase tudo fica perto.
  expect(Math.max(...caught)).toBeLessThan(0.85);
});

describe('piloto', () => {
  for (const control of ['segurar', 'toque'] as Control[]) {
    test(`${control}: joga 200 portais em cada combinação sem bater, e pega os colecionáveis do caminho`, () => {
      each((world, level) => {
        const sim = new Sim({ world: { ...world, goal: Infinity }, level, control, seed: 3 });
        let taken = 0;
        while (sim.score < 200 && sim.phase !== 'dead') {
          fly(sim);
          sim.step();
          for (const e of sim.events) {
            if (e.type === 'item') taken++;
            expect(e.type).not.toBe('hit');
          }
          sim.events.length = 0;
        }
        // Dos que já ficaram para trás, quase todos: é a prova de que estão ao alcance de quem não quer bater. No toque a
        // nave desvia menos, e no Difícil ele abre mão de alguns para não arriscar.
        const born = take(itemStream(3, sim.physics, sim.course), 2000).filter((i) => i.z < sim.z - 5).length;
        expect(taken / born).toBeGreaterThan(control === 'toque' && level.id === 'dificil' ? 0.8 : 0.9);
      });
    });
  }

  test('o piloto automático atravessa 200 portais em cada combinação sem tocar na rocha, sem pontuar e sem pegar nada', () => {
    each((world, level, i) => {
      const sim = new Sim({ world: { ...world, goal: 1 }, level, control: i % 2 ? 'toque' : 'segurar', seed: 3 });
      while (!sim.auto) {
        fly(sim);
        sim.step();
      }
      const { lives } = sim;
      const taken = new Set(sim.items.filter((item) => item.taken));
      const gates = new Set<Gate>();
      let most = 0;
      sim.events = [];
      while (gates.size < 200) {
        sim.step();
        for (const g of sim.gates) if (g.passed) gates.add(g);
        most = Math.max(most, sim.gates.length);
      }
      // O desenho reserva um lugar para cada portal que existe ao mesmo tempo.
      expect(most).toBeLessThanOrEqual(17);
      expect([...gates].filter((g) => g.broken)).toEqual([]);
      expect([sim.score, sim.lives, sim.items.some((item) => item.taken && !taken.has(item))]).toEqual([1, lives, false]);
      expect(sim.events.filter((e) => e.type !== 'press')).toEqual([]);
    });
  });
});
