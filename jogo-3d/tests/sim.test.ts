import { describe, expect, test } from 'bun:test';
import { CFG, physicsFor } from '../src/config';
import { LEVELS } from '../src/data/levels';
import { worldOf, WORLDS, type World } from '../src/data/worlds';
import { fly } from '../src/sim/bot';
import { INSIDE, type Gate } from '../src/sim/gates';
import { Sim, type FlightSetup } from '../src/sim/sim';
import type { Item, SimEvent } from '../src/sim/types';

/** Uma partida na Terra, no Fácil, segurando. Cada teste muda só o que importa. */
const launch = (changes: Partial<FlightSetup> = {}) => new Sim({ world: worldOf('terra'), level: LEVELS.facil, control: 'segurar', seed: 1, ...changes });

const play = (sim: Sim, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds / CFG.step); i++) {
    each?.();
    sim.step();
  }
};

/** Anda até acontecer, no máximo por três minutos de jogo. Devolve quantos segundos levou. */
const until = (sim: Sim, happened: () => boolean, each?: () => void) => {
  let steps = 0;
  while (!happened() && ++steps < 21600) {
    each?.();
    sim.step();
  }
  return steps * CFG.step;
};

/** O próximo vão que a nave ainda precisa atravessar. */
const ahead = (sim: Sim) => sim.gates.find((g) => !g.passed)!;

/** Voa até a entrada do próximo portal e põe a nave parada `above` metros acima do meio do vão. */
const arrive = (sim: Sim, above: number) => {
  const gate = ahead(sim);
  until(sim, () => sim.z > gate.z - 5, () => fly(sim));
  sim.release();
  sim.y = gate.y + above;
  sim.v = 0;
  sim.events = [];
  return gate;
};

const types = (events: SimEvent[]) => events.map((e) => e.type);

describe('igual ao original', () => {
  /** Cópia fiel das contas de src/spacecraft.py e do empuxo contínuo de src/game_mechanics.py, em pixels e quadros. */
  class Spacecraft {
    y = 0;
    velocity = 0;
    thrusting = false;
    thrustMultiplier: number;
    constructor(private readonly gravity: number) {
      this.thrustMultiplier = Math.max(1, gravity * 4);
    }
    thrust() {
      this.thrusting = true;
      this.velocity -= 0.5 * this.thrustMultiplier;
    }
    update(spaceHeld: boolean) {
      this.velocity += this.gravity;
      if (this.thrusting) {
        this.velocity -= 3 * this.thrustMultiplier;
        this.thrusting = false;
      }
      this.y += this.velocity;
      if (spaceHeld) this.velocity -= 3 * this.thrustMultiplier * 0.2;
    }
  }

  /** Maior diferença de altura, em pixels, entre a nave daqui e a do pygame, até chegarem perto do teto ou do chão. */
  function drift(world: World, control: FlightSetup['control'], held: number) {
    const ship = new Spacecraft(0.25 * world.factor);
    const sim = launch({ world: { ...world, thrust: ship.thrustMultiplier, push: ship.thrustMultiplier }, control, endless: true });
    sim.phase = 'playing';
    let most = 0;
    let frame = 0;
    for (; frame < 120 && Math.abs(ship.y + 25) < 275; frame++) {
      if (frame === 0 && held) {
        ship.thrust();
        sim.press();
      }
      if (frame === held) sim.release();
      ship.update(control === 'segurar' && frame < held);
      sim.step();
      sim.step();
      most = Math.max(most, Math.abs((CFG.ship.startY - sim.y) / CFG.pixel - ship.y));
    }
    expect(frame).toBeGreaterThan(15);
    return most;
  }

  for (const world of WORLDS) {
    test(`${world.name}: a altura é a do pygame em todos os quadros`, () => {
      // Queda livre, um toque de um quadro, 0,2 s e 0,5 s segurando.
      for (const held of [0, 1, 12, 30]) {
        expect(drift(world, 'segurar', held)).toBeLessThan(0.01);
        expect(drift(world, 'toque', held)).toBeLessThan(0.01);
      }
    });
  }

  test('o motor só é mais fraco que o do original onde a gravidade é muito baixa ou muito alta', () => {
    const weaker = WORLDS.filter((w) => w.thrust < Math.max(1, w.factor));
    expect(weaker.map((w) => w.id)).toEqual(['mercurio', 'marte', 'jupiter', 'lua']);
    expect(WORLDS.filter((w) => w.thrust > Math.max(1, w.factor))).toEqual([]);
  });
});

describe('motor', () => {
  /** Até onde a nave sobe, e em quanto tempo, apertando por `held` segundos. */
  function climb(changes: Partial<FlightSetup>, held: number) {
    const sim = launch({ endless: true, ...changes });
    sim.press();
    play(sim, held);
    sim.release();
    const time = held + until(sim, () => sim.v <= 0);
    return { height: sim.y - CFG.ship.startY, time };
  }

  test('segurar mais sobe mais', () => {
    const heights = [0.05, 0.15, 0.3].map((s) => climb({ world: worldOf('lua') }, s).height);
    expect(heights[1]).toBeGreaterThan(heights[0] * 1.5);
    expect(heights[2]).toBeGreaterThan(heights[1] * 1.5);
  });

  test('no modo toque cada aperto é um tranco só', () => {
    const sim = launch({ control: 'toque' });
    sim.press();
    sim.step();
    expect(sim.holding).toBe(false);
    expect(climb({ control: 'toque' }, 0.2).height).toBe(climb({ control: 'toque' }, 0.05).height);
  });

  test('trocar de modo com o dedo apertado desliga o motor, e o aperto seguinte já é do modo novo', () => {
    const sim = launch();
    for (const [control, holds] of [['segurar', true], ['toque', false], ['segurar', true]] as const) {
      sim.setControl(control);
      expect(sim.holding).toBe(false);
      sim.press();
      play(sim, 0.1);
      expect(sim.holding).toBe(holds);
    }
  });

  test('soltar antes do próximo passo da física ainda dá o tranco', () => {
    const sim = launch();
    sim.press();
    sim.release();
    sim.step();
    expect(types(sim.events)).toEqual(['start', 'press']);
    expect(sim.v).toBeCloseTo(sim.physics.kick - sim.physics.gravity * CFG.step);
  });

  test('o teto só segura, e soltar faz cair', () => {
    const sim = launch({ world: worldOf('lua') });
    sim.press();
    play(sim, 2);
    expect(sim.y).toBe(CFG.world.ceiling);
    sim.release();
    play(sim, 0.5);
    expect(sim.y).toBeLessThan(CFG.world.ceiling);
    expect(sim.lives).toBe(3);
  });

  test('com o mesmo código, a Terra é bem mais pesada que a Lua', () => {
    expect(physicsFor(worldOf('terra')).gravity / physicsFor(worldOf('lua')).gravity).toBeCloseTo(6.25);
    // Um toque curto deixa a nave no ar pela metade do tempo.
    expect(climb({}, 0.08).time).toBeLessThan(climb({ world: worldOf('lua') }, 0.08).time * 0.6);
  });
});

describe('borda do vão', () => {
  /** Distância do meio do vão em que a nave encosta na rocha. */
  const edge = (CFG.gate.gap - CFG.ship.hit[1]) / 2;
  /** Atravessa o próximo vão sempre `above` metros acima do meio dele. */
  function thread(above: number, sim = launch()): SimEvent[] {
    const { lives } = sim;
    const gate = arrive(sim, above);
    until(sim, () => gate.passed || sim.lives < lives, () => {
      sim.y = gate.y + above;
      sim.v = 0;
    });
    return sim.events;
  }

  for (const [side, sign, what] of [['up', 1, 'top'], ['down', -1, 'bottom']] as const) {
    test(`a rocha perdoa 15 cm (${what})`, () => {
      expect(types(thread(sign * (edge + 0.13)))).toEqual(['gate', 'near']);
      expect(thread(sign * (edge + 0.17))[0]).toMatchObject({ type: 'hit', what });
    });

    test(`passar a menos de 38 cm da rocha é um raspão (${what})`, () => {
      expect(thread(sign * (edge - 0.36))).toEqual([{ type: 'gate', score: 1 }, { type: 'near', side }]);
      expect(types(thread(sign * (edge - 0.4)))).toEqual(['gate']);
    });
  }

  test('cada raspão é de um vão só, e com o escudo não há raspão', () => {
    const sim = launch();
    expect(types(thread(edge, sim))).toEqual(['gate', 'near']);
    expect(types(thread(0, sim))).toEqual(['gate']);
    sim.shield = 99;
    expect(types(thread(edge, sim))).toEqual(['gate']);
  });
});

describe('vidas e escudo', () => {
  /** 2,8 pixels por quadro, em m/s. */
  const knock = 2.8 * 60 * CFG.pixel;

  for (const [what, above, v] of [['top', 2.6, -knock], ['bottom', -2.6, knock]] as const) {
    test(`bater na rocha (${what}) com vida de sobra: um tranco para longe, o escudo, e a formação se desfaz`, () => {
      const sim = launch();
      const gate = arrive(sim, above);
      until(sim, () => sim.lives < 3, () => (sim.v = 0));
      expect(sim.events).toEqual([{ type: 'hit', what, gate: gate.index, lives: 2 }, { type: 'shield', on: true }]);
      expect([sim.phase, sim.v, gate.broken, gate.passed]).toEqual(['playing', v, true, false]);
      // Passar por ela ainda vale o ponto.
      until(sim, () => gate.passed);
      expect(sim.score).toBe(1);
    });
  }

  test('o escudo dura 1,5 s', () => {
    const sim = launch();
    arrive(sim, 2.6);
    until(sim, () => sim.shield > 0);
    sim.events = [];
    expect(until(sim, () => types(sim.events).includes('shield'), () => fly(sim))).toBeCloseTo(CFG.shield, 1);
    expect(sim.events.at(-1)).toEqual({ type: 'shield', on: false });
  });

  test('com o escudo, o chão só segura; sem ele, tira outra vida', () => {
    const sim = launch({ seed: 4 });
    sim.press();
    sim.release();
    until(sim, () => sim.lives < 3);
    expect(sim.events.at(-2)).toEqual({ type: 'hit', what: 'ground', gate: null, lives: 2 });
    expect(sim.v).toBe(knock);
    const floor = sim.y;
    play(sim, CFG.shield - 0.1);
    expect(sim.lives).toBe(2);
    expect(Math.abs(sim.y - floor)).toBeLessThan(0.1);
    play(sim, 0.2);
    expect([sim.lives, sim.phase]).toEqual([1, 'playing']);
  });

  test('com o escudo, a rocha em que a nave encosta se desfaz sem tirar vida', () => {
    const sim = launch();
    const gate = arrive(sim, 2.6);
    sim.shield = CFG.shield;
    until(sim, () => gate.broken, () => (sim.v = 0));
    // O escudo acaba com a nave ainda lá dentro: ali já não há rocha.
    sim.shield = CFG.step;
    until(sim, () => gate.passed, () => (sim.v = 0));
    expect(sim.lives).toBe(3);
    expect(sim.events).toEqual([{ type: 'shield', on: false }, { type: 'gate', score: 1 }]);
  });

  test('na última vida a partida acaba, sem ponto, e a rocha fica de pé', () => {
    const sim = launch({ lives: 1 });
    sim.press();
    until(sim, () => sim.phase === 'dead');
    expect(sim.events.at(-1)).toEqual({ type: 'hit', what: 'top', gate: 0, lives: 0 });
    expect([sim.score, sim.holding, sim.shield, ahead(sim).broken]).toEqual([0, false, 0, false]);
    const { time } = sim;
    sim.press();
    sim.step();
    expect(sim.time).toBe(time);
  });

  test('cada nível começa com as suas vidas, e um mundo novo, com as que a nave tinha', () => {
    expect(Object.values(LEVELS).map((level) => [launch({ level }).lives, launch({ level }).maxLives])).toEqual([[3, 5], [1, 3], [1, 1]]);
    expect(launch({ lives: 4 }).lives).toBe(4);
  });
});

describe('colecionáveis', () => {
  /** Põe um colecionável no caminho da nave, parada no ar, e passa por ele. */
  function touch(sim: Sim, kind: Item['kind'], above = 0): Item {
    const item: Item = { id: -1, kind, z: sim.z + 5, y: sim.y + above, taken: false };
    sim.items = [item];
    sim.phase = 'playing';
    sim.events = [];
    play(sim, 1, () => (sim.v = sim.physics.gravity * CFG.step));
    return item;
  }

  test('encostar já pega', () => {
    // Metade da nave e metade do colecionável somam 1,2 m; a folga é de mais 0,2 m.
    expect(touch(launch(), 'dados', 1.3).taken).toBe(true);
    expect(touch(launch(), 'dados', -1.3).taken).toBe(true);
    expect(touch(launch(), 'dados', 1.7).taken).toBe(false);
  });

  test('o coração vale uma vida, até o máximo do nível', () => {
    const sim = launch({ lives: 4 });
    const item = touch(sim, 'vida');
    expect(sim.events).toEqual([{ type: 'item', item, lives: 5, full: false }]);
    const again = touch(sim, 'vida');
    expect(sim.events).toEqual([{ type: 'item', item: again, lives: 5, full: true }]);
  });

  test('o módulo de dados não vale ponto', () => {
    const sim = launch();
    touch(sim, 'dados');
    expect([types(sim.events), sim.score]).toEqual([['item'], 0]);
  });

  test('a estrela liga a arma por 10 s', () => {
    const sim = launch();
    const item = touch(sim, 'arma');
    expect(sim.events).toEqual([{ type: 'item', item, lives: 3, full: false }, { type: 'weapon', on: true }]);
    const left = sim.weapon;
    expect(until(sim, () => !sim.weapon, () => fly(sim))).toBeCloseTo(left);
    expect(sim.events.at(-1)).toEqual({ type: 'weapon', on: false });
    expect(left).toBeGreaterThan(9);
  });

  test('as espécies saem com as chances do nível, e a arma só com a arma desligada', () => {
    const share = (level: FlightSetup['level']) => {
      const kinds: Item['kind'][] = [];
      for (let seed = 1; seed <= 1500; seed++) kinds.push(...launch({ level, seed }).items.map((i) => i.kind));
      return ['vida', 'arma'].map((kind) => kinds.filter((k) => k === kind).length / kinds.length);
    };
    for (const level of Object.values(LEVELS)) {
      const [life, weapon] = share(level);
      expect(Math.abs(life - level.lifeChance)).toBeLessThan(0.02);
      expect(Math.abs(weapon - level.weaponChance)).toBeLessThan(0.01);
    }
    const sim = launch({ world: { ...worldOf('terra'), goal: Infinity }, lives: 99 });
    const old = new Set(sim.items);
    play(sim, 300, () => {
      fly(sim);
      sim.weapon = CFG.weapon.seconds;
      for (const item of sim.items) expect(old.has(item) || item.kind !== 'arma').toBe(true);
    });
  });
});

describe('arma', () => {
  /** A nave parada no ar, com a arma ligada, e os portais nas alturas pedidas em relação a ela. */
  function armed(changes: Partial<FlightSetup>, ...above: number[]): Sim {
    const sim = launch(changes);
    sim.phase = 'playing';
    sim.weapon = CFG.weapon.seconds;
    above.forEach((d, i) => (sim.gates[i].y = sim.y + d));
    return sim;
  }
  const hover = (sim: Sim) => () => (sim.v = sim.physics.gravity * CFG.step);
  /** Leva a nave até esse portal ficar ao alcance, com os vãos na mesma altura em relação a ela, e atira. */
  const fireAt = (sim: Sim, gate: number) => {
    const { y } = sim;
    until(sim, () => sim.gates[gate].z - sim.z < sim.course.range, hover(sim));
    for (const g of sim.gates) g.y += sim.y - y;
    sim.fire();
  };

  test('sem a arma, atirar não faz nada', () => {
    const sim = armed({}, 4);
    sim.weapon = 0;
    sim.fire();
    sim.step();
    sim.weapon = CFG.weapon.seconds;
    sim.step();
    expect(sim.shots).toEqual([]);
  });

  test('o tiro sai do bico e se afasta da nave com a pressa do original', () => {
    WORLDS.forEach((world, i) => {
      const sim = launch({ world });
      // No original o cenário anda 3 x (1 + 0,1 i) pixels por quadro e o tiro, 12.
      expect((sim.course.shot - sim.course.speed) / sim.course.speed).toBeCloseTo(12 / (3 * (1 + 0.1 * i)));
    });
    const sim = armed({});
    sim.fire();
    sim.step();
    expect(sim.shots[0].y).toBe(sim.y);
    expect(sim.shots[0].z - sim.z).toBeCloseTo(CFG.ship.visual[2] / 2 + sim.course.shot * CFG.step);
  });

  test('o tiro se apaga onde, no original, saía da tela: a 2,8 s de voo na Terra, e mais perto em cada mundo', () => {
    WORLDS.forEach((world, i) => {
      const { range, speed } = launch({ world }).course;
      expect(range / speed).toBeCloseTo(500 / (180 * (1 + 0.1 * i)));
    });
    // De onde a nave larga, a primeira rocha ainda está longe demais.
    const sim = armed({}, 4);
    sim.fire();
    let far = 0;
    until(sim, () => far > 0 && !sim.shots.length, () => {
      hover(sim)();
      for (const shot of sim.shots) far = Math.max(far, shot.z - sim.z);
    });
    expect(sim.gates[0].broken).toBe(false);
    expect(far).toBeCloseTo(CFG.ship.visual[2] / 2 + sim.course.range, 0);
  });

  test('há no mínimo 0,15 s entre dois tiros', () => {
    const sim = armed({}, 0, 0, 0);
    play(sim, 1, () => {
      hover(sim)();
      sim.fire();
    });
    expect(sim.events.filter((e) => e.type === 'shot').length).toBe(7);
  });

  test('o tiro na rocha desfaz a formação e vale 2 pontos, sem o de passar por ela', () => {
    for (const above of [CFG.gate.gap / 2 + 0.05, -CFG.gate.gap / 2 - 0.05]) {
      const sim = armed({}, above);
      const [gate] = sim.gates;
      fireAt(sim, 0);
      until(sim, () => gate.broken, hover(sim));
      expect(sim.events.at(-1)).toMatchObject({ type: 'blast', gate: 0, score: 2 });
      expect([gate.passed, sim.shots.length]).toEqual([true, 0]);
      until(sim, () => sim.z > gate.z + 10, hover(sim));
      expect([sim.score, sim.lives]).toEqual([2, 3]);
    }
  });

  test('o tiro no vão passa e segue para o portal seguinte', () => {
    for (const above of [CFG.gate.gap / 2 - 0.05, 0.05 - CFG.gate.gap / 2]) {
      const sim = armed({ level: LEVELS.dificil }, above, -4);
      fireAt(sim, 1);
      until(sim, () => types(sim.events).includes('blast'), hover(sim));
      expect(sim.gates.slice(0, 2).map((g) => g.broken)).toEqual([false, true]);
      expect(sim.score).toBe(2);
    }
  });
});

describe('no mesmo passo vale a ordem do original: tiro, colecionável, portal e, por último, chão', () => {
  /** A nave, na última vida, um passo antes de o meio dela cruzar `z`, na altura `y` e parada no ar. */
  function brink(z: number, y: number, changes: Partial<FlightSetup> = {}): Sim {
    const sim = launch({ lives: 1, ...changes });
    sim.press();
    until(sim, () => sim.speed === sim.course.speed, () => fly(sim));
    sim.release();
    sim.z = z - (sim.course.speed * CFG.step) / 2;
    sim.y = y;
    sim.v = 0;
    sim.events = [];
    return sim;
  }
  /** Mais baixo que isto, a nave bate no chão. */
  const floor = CFG.world.ground + 0.25 + CFG.ship.hit[1] / 2;
  const entry = (gate: Gate) => gate.z - INSIDE;

  test('o tiro que acerta a rocha abre caminho para a nave', () => {
    const { gates } = launch();
    const sim = brink(entry(gates[0]), gates[0].y + 4);
    sim.shots = [{ id: 9, z: gates[0].z - CFG.gate.depth / 2 - 0.01, y: gates[0].y + 4 }];
    sim.step();
    expect(types(sim.events)).toEqual(['blast']);
    expect([sim.phase, sim.lives, sim.score]).toEqual(['playing', 1, 2]);
  });

  test('o coração pego na hora da batida salva a nave', () => {
    const sim = brink(20, floor - 0.1);
    sim.items = [{ id: 9, kind: 'vida', z: sim.z, y: sim.y, taken: false }];
    sim.step();
    expect(types(sim.events)).toEqual(['item', 'hit', 'shield']);
    expect([sim.phase, sim.lives]).toEqual(['playing', 1]);
  });

  test('o portal passado conta, mesmo que a nave acabe ali no chão', () => {
    const { gates } = launch();
    const sim = brink(gates[0].z + INSIDE, floor - 0.1);
    sim.gates[0].broken = true;
    sim.step();
    expect(sim.events).toEqual([{ type: 'gate', score: 1 }, { type: 'hit', what: 'ground', gate: null, lives: 0 }]);
  });

  test('e, se era o último ponto do mundo, a nave está a salvo', () => {
    const { gates } = launch();
    const sim = brink(gates[0].z + INSIDE, floor - 0.1, { world: { ...worldOf('terra'), goal: 1 } });
    sim.gates[0].broken = true;
    sim.step();
    expect(sim.events).toEqual([{ type: 'gate', score: 1 }, { type: 'goal' }]);
    play(sim, 10);
    expect([sim.phase, sim.lives, sim.score]).toEqual(['playing', 1, 1]);
  });
});

describe('mundo completo', () => {
  /** Joga até a meta do mundo. */
  function complete(changes: Partial<FlightSetup> = {}): Sim {
    const sim = launch({ world: worldOf('marte'), ...changes });
    until(sim, () => sim.auto, () => fly(sim));
    return sim;
  }

  test('chegar aos pontos avisa uma vez, e daí em diante nada conta nem machuca', () => {
    for (const world of WORLDS) {
      const sim = complete({ world });
      expect([sim.score, sim.events.at(-1)]).toEqual([world.goal, { type: 'goal' }]);
      const { lives } = sim;
      sim.events = [];
      // Chão e rocha no caminho: no voo de verdade isto tiraria vidas.
      play(sim, 6, () => (sim.v = Math.min(sim.v, 0)));
      expect([sim.score, sim.lives, sim.phase]).toEqual([world.goal, lives, 'playing']);
      expect(types(sim.events).filter((type) => type !== 'press' && type !== 'shield')).toEqual([]);
    }
  });

  test('destruir uma formação também completa o mundo', () => {
    const sim = launch({ world: { ...worldOf('terra'), goal: 2 } });
    sim.phase = 'playing';
    sim.weapon = CFG.weapon.seconds;
    sim.gates[0].y = sim.y + 4;
    until(sim, () => sim.auto, () => {
      sim.v = 0;
      sim.fire();
    });
    expect(types(sim.events).slice(-2)).toEqual(['blast', 'goal']);
  });

  test('quem voa é o piloto automático, nos dois modos: o que a pessoa aperta não muda nada', () => {
    for (const control of ['segurar', 'toque'] as const) {
      const [alone, pressed] = [complete({ control }), complete({ control })];
      play(alone, 10);
      play(pressed, 10, () => {
        pressed.press();
        pressed.fire();
        pressed.release();
      });
      expect([pressed.y, pressed.z, pressed.events]).toEqual([alone.y, alone.z, alone.events]);
      expect(pressed.gates.filter((g) => g.broken)).toEqual([]);
      // O motor dele também faz chama e som.
      expect(types(alone.events).filter((type) => type === 'press').length).toBeGreaterThan(5);
    }
  });

  test('a arma se recolhe: o tiro pedido não sai mais, e o que já voava desfaz a rocha sem valer ponto', () => {
    const sim = launch({ world: { ...worldOf('terra'), goal: 2 }, level: LEVELS.dificil });
    sim.phase = 'playing';
    sim.weapon = 5;
    sim.gates[0].y = sim.y + 4;
    sim.gates[1].y = sim.y - 4;
    const hover = () => (sim.v = sim.physics.gravity * CFG.step);
    until(sim, () => sim.gates[1].z - sim.z < sim.course.range, hover);
    sim.fire();
    until(sim, () => sim.shots.length > 0, hover);
    // Um tiro no vão do primeiro portal, que segue para o segundo.
    sim.shots.push({ id: 9, z: sim.shots[0].z - 1, y: sim.gates[0].y });
    until(sim, () => sim.auto, () => {
      hover();
      // No último instante ela dispara outro, e pede mais um antes de a arma poder.
      if (sim.shots[0].z > sim.gates[0].z - 5) sim.fire();
    });
    expect([sim.weapon, sim.shots.length]).toEqual([0, 2]);
    sim.events = [];
    until(sim, () => !sim.shots.length);
    expect(sim.events.find((e) => e.type === 'blast')).toMatchObject({ gate: 1, score: 2 });
    expect([sim.score, types(sim.events).filter((type) => /goal|weapon|shot/.test(type))]).toEqual([2, []]);
  });
});

describe('partida', () => {
  test('espera a pessoa apertar', () => {
    const sim = launch();
    play(sim, 5);
    expect([sim.phase, sim.y, sim.z, sim.events.length]).toEqual(['ready', CFG.ship.startY, 0, 0]);
  });

  test('a mesma semente e os mesmos comandos dão o mesmo resultado', () => {
    const run = (seed: number) => {
      const sim = launch({ world: worldOf('saturno'), seed });
      play(sim, 40, () => {
        fly(sim);
        sim.fire();
      });
      return [sim.y, sim.z, sim.score, sim.lives, sim.gates, sim.items, sim.events];
    };
    expect(run(9)).toEqual(run(9));
    expect(run(9)).not.toEqual(run(10));
  });

  test('reiniciar volta ao começo', () => {
    const changes = { world: worldOf('lua'), lives: 2 };
    const sim = launch({ ...changes, seed: 2 });
    until(sim, () => sim.auto, () => fly(sim));
    // Com um tiro ainda no ar.
    sim.shots.push({ id: 1, z: sim.z, y: sim.y });
    sim.reset(5);
    const fresh = launch({ ...changes, seed: 5 });
    expect([sim.phase, sim.y, sim.z, sim.score, sim.lives, sim.auto, sim.shots]).toEqual(['ready', CFG.ship.startY, 0, 0, 2, false, []]);
    for (const s of [sim, fresh]) play(s, 30, () => fly(s));
    expect([sim.y, sim.events]).toEqual([fresh.y, fresh.events]);
  });

  test('no voo sem fim não há meta nem colecionáveis', () => {
    const sim = launch({ world: worldOf('lua'), endless: true, lives: 1 });
    play(sim, 60, () => fly(sim));
    expect(sim.score).toBeGreaterThan(10);
    expect([sim.goal, sim.items.length, types(sim.events).includes('goal')]).toEqual([Infinity, 0, false]);
  });
});
