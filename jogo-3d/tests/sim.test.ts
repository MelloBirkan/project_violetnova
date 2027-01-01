import { describe, expect, test } from 'bun:test';
import { CFG, physicsFor, WORLDS, type World } from '../src/config';
import { fly } from '../src/sim/bot';
import { gateStream, reach } from '../src/sim/gates';
import { Sim } from '../src/sim/sim';

const steps = (sim: Sim, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / CFG.step); i++) {
    each?.();
    sim.step();
  }
};

/** Até onde a nave sobe, e em quanto tempo, apertando por `seconds`. */
function climb(world: World, seconds: number) {
  const sim = new Sim(world);
  sim.press();
  steps(sim, seconds);
  sim.release();
  let time = seconds;
  while (sim.v > 0) {
    sim.step();
    time += CFG.step;
  }
  return { height: sim.y - CFG.ship.startY, time };
}

describe('igual ao original', () => {
  // A conta do pygame, quadro a quadro, na mesma ordem: src/spacecraft.py e src/game_mechanics.py.
  const pygame = (factor: number, thrust: number, held: (frame: number) => boolean, frames: number) => {
    const gravity = 0.25 * factor;
    let [y, v, kick, before] = [0, 0, false, false];
    const heights: number[] = [];
    for (let i = 0; i < frames; i++) {
      if (held(i) && !before) {
        v += 0.5 * thrust;
        kick = true;
      }
      before = held(i);
      v -= gravity;
      if (kick) v += 3 * thrust;
      kick = false;
      y += v;
      if (held(i)) v += 3 * 0.2 * thrust;
      heights.push(y);
    }
    return heights;
  };

  for (const world of Object.values(WORLDS)) {
    test(`${world.id}: a altura é a do pygame, quadro a quadro`, () => {
      // Um toque curto, um aperto longo e uma queda. O pygame arredonda por quadro: a margem é de 15 pixels em 660.
      const held = (i: number) => i < 4 || (i >= 40 && i < 52);
      const heights = pygame(world.factor, world.thrust, held, 75);
      const sim = new Sim(world);
      heights.forEach((expected, i) => {
        if (held(i) && !sim.holding) sim.press();
        if (!held(i)) sim.release();
        sim.step();
        sim.step();
        expect(Math.abs((sim.y - CFG.ship.startY) / CFG.pixel - expected)).toBeLessThan(15);
      });
      expect(sim.phase).toBe('playing');
    });
  }
});

describe('motor', () => {
  test('segurar mais sobe mais', () => {
    const heights = [0.05, 0.15, 0.3].map((s) => climb(WORLDS.lua, s).height);
    expect(heights[1]).toBeGreaterThan(heights[0] * 1.5);
    expect(heights[2]).toBeGreaterThan(heights[1] * 1.5);
  });

  test('soltar antes do próximo passo da física ainda dá o tranco', () => {
    const sim = new Sim(WORLDS.lua);
    sim.press();
    sim.release();
    sim.step();
    expect(sim.phase).toBe('playing');
    expect(sim.v).toBeCloseTo(sim.physics.kick - sim.physics.gravity * CFG.step);
  });

  test('segurar no teto não acaba a partida, e soltar faz cair', () => {
    const sim = new Sim(WORLDS.lua);
    sim.press();
    steps(sim, 2);
    expect(sim.y).toBe(CFG.world.ceiling);
    sim.release();
    steps(sim, 0.5);
    expect(sim.phase).toBe('playing');
    expect(sim.y).toBeLessThan(CFG.world.ceiling);
  });

  test('com o mesmo código, a Terra é bem mais pesada', () => {
    expect(physicsFor(WORLDS.terra).gravity / physicsFor(WORLDS.lua).gravity).toBeCloseTo(6.25);
    // Um toque curto deixa a nave no ar pela metade do tempo.
    expect(climb(WORLDS.terra, 0.08).time).toBeLessThan(climb(WORLDS.lua, 0.08).time * 0.6);
  });
});

describe('portais', () => {
  // A última é a Lua com a força do original, que se abre com ?forca=1.
  for (const world of [...Object.values(WORLDS), { ...WORLDS.lua, id: 'lua com força 1', thrust: 1 }]) {
    test(`${world.id}: toda mudança de altura é alcançável`, () => {
      const p = physicsFor(world);
      const { up, down } = reach(p);
      expect(Math.min(up, down)).toBeGreaterThan(4);
      for (let seed = 1; seed <= 50; seed++) {
        const gates = gateStream(seed, p);
        let prev = gates.next().value;
        for (let i = 1; i < 120; i++) {
          const g = gates.next().value;
          expect(g.y - prev.y).toBeLessThanOrEqual(up + 1e-6);
          expect(prev.y - g.y).toBeLessThanOrEqual(down + 1e-6);
          expect(g.y - g.gap / 2).toBeGreaterThan(1.2);
          expect(g.y + g.gap / 2).toBeLessThan(CFG.world.ceiling);
          expect(g.y).toBeGreaterThanOrEqual(CFG.world.gapY[0]);
          expect(g.y).toBeLessThanOrEqual(CFG.world.gapY[1]);
          prev = g;
        }
      }
    });
  }

  for (const world of Object.values(WORLDS)) {
    test(`${world.id}: um piloto automático simples passa de 30 portais quase sempre`, () => {
      let ok = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const sim = new Sim(world, seed);
        steps(sim, 100, () => fly(sim));
        if (sim.score >= 30) ok++;
      }
      expect(ok).toBeGreaterThanOrEqual(38);
    });
  }
});

describe('partida', () => {
  test('espera a pessoa apertar', () => {
    const sim = new Sim(WORLDS.lua);
    steps(sim, 5);
    expect(sim.phase).toBe('ready');
    expect(sim.y).toBe(CFG.ship.startY);
  });

  test('sem segurar, a nave cai no chão e a partida acaba', () => {
    const sim = new Sim(WORLDS.lua);
    sim.press();
    sim.release();
    steps(sim, 4);
    expect(sim.phase).toBe('dead');
    expect(sim.events.at(-1)).toEqual({ type: 'hit', what: 'ground' });
  });

  test('bater no portal acaba a partida sem dar ponto e desliga o motor', () => {
    const sim = new Sim(WORLDS.lua, 3);
    sim.press();
    steps(sim, 12);
    expect(sim.phase).toBe('dead');
    expect(sim.events.at(-1)).toEqual({ type: 'hit', what: 'top' });
    expect([sim.score, sim.holding]).toEqual([0, false]);
  });

  test('a mesma semente e os mesmos comandos dão o mesmo resultado', () => {
    const run = () => {
      const sim = new Sim(WORLDS.lua, 9);
      steps(sim, 30, () => fly(sim));
      return [sim.y, sim.z, sim.score];
    };
    expect(run()).toEqual(run());
  });

  test('reiniciar volta ao começo', () => {
    const sim = new Sim(WORLDS.lua, 2);
    sim.press();
    steps(sim, 4);
    sim.reset(5);
    expect([sim.phase, sim.score, sim.z, sim.y, sim.holding]).toEqual(['ready', 0, 0, CFG.ship.startY, false]);
    expect(sim.nextGate().index).toBe(0);
  });
});
