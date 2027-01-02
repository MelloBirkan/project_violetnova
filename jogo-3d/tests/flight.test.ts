import { beforeEach, describe, expect, test } from 'bun:test';
import { Object3D, PerspectiveCamera } from 'three';
import { CFG } from '../src/config';
import { LEVELS } from '../src/data/levels';
import { worldOf } from '../src/data/worlds';
import { Flight } from '../src/flight';

const FRAME = 1 / 60;
/** O que o voo pediu a cada parte, em ordem: 'som.press', 'mundo.shatter'… */
let calls: string[] = [];
/** Uma parte de mentira: aceita qualquer pedido e anota. */
const fake = (name: string, more: object = {}): any =>
  new Proxy(more as Record<string, unknown>, { get: (real, key) => (key in real ? real[key as string] : () => void calls.push(`${name}.${String(key)}`)) });

function launch(more: Partial<ConstructorParameters<typeof Flight>[2]> = {}) {
  const crew = {
    stage: fake('palco', { camera: new PerspectiveCamera() }),
    ship: fake('nave', { root: new Object3D() }),
    rig: fake('camera'),
    sound: fake('som'),
    aim: fake('mira'),
    items: fake('itens'),
    shots: fake('tiros'),
  };
  const flight = new Flight(crew as any, fake('mundo', { parts: [], look: {} }), { world: worldOf('terra'), level: LEVELS.facil, control: 'segurar', seed: 1, ...more }, () => {});
  calls = [];
  /** Um quadro do jogo; em pausa, a cena é desenhada sem andar. */
  const frame = (flying = true) => {
    flight.advance(flying ? FRAME : 0);
    flight.hum(flying);
  };
  /** Os pedidos desde a última vez, só os de uma parte. */
  const heard = (part: string) => calls.splice(0).filter((c) => c.startsWith(`${part}.`) && c !== 'som.update').map((c) => c.slice(part.length + 1));
  return { flight, sim: flight.sim, frame, heard };
}

describe('o som do motor', () => {
  let game: ReturnType<typeof launch>;
  beforeEach(() => void (game = launch()));

  test('dura enquanto a pessoa segura', () => {
    const { sim, frame, heard } = game;
    sim.press();
    frame();
    expect(heard('som')).toEqual(['start', 'press']);
    for (let i = 0; i < 20; i++) frame();
    expect(heard('som')).toEqual([]);
    sim.release();
    frame();
    frame();
    expect(heard('som')).toEqual(['release']);
  });

  test('um toque mais curto que um quadro ainda se ouve', () => {
    const { sim, frame, heard } = game;
    sim.press();
    sim.release();
    frame();
    expect(heard('som')).toEqual(['start', 'press']);
    frame();
    expect(heard('som')).toEqual(['release']);
  });

  test('cala na pausa e volta com ela, se o dedo não soltou', () => {
    const { sim, frame, heard } = game;
    sim.press();
    for (let i = 0; i < 5; i++) frame();
    heard('som');
    frame(false);
    expect(heard('som')).toEqual(['release']);
    frame(false);
    expect(heard('som')).toEqual([]);
    frame();
    expect(heard('som')).toEqual(['press']);
  });

  test('se o dedo soltou durante a pausa, volta calado', () => {
    const { sim, frame, heard } = game;
    sim.press();
    frame();
    frame(false);
    sim.release();
    heard('som');
    for (let i = 0; i < 5; i++) frame();
    expect(heard('som')).toEqual([]);
  });
});

describe('o tempo', () => {
  test('na pausa nada anda, e a volta começa devagar', () => {
    const { sim, frame } = launch();
    sim.press();
    for (let i = 0; i < 90; i++) frame();
    const step = () => {
      const from = sim.z;
      for (let i = 0; i < 6; i++) frame();
      return sim.z - from;
    };
    const cruise = step();
    const stopped = sim.z;
    for (let i = 0; i < 30; i++) frame(false);
    expect(sim.z).toBe(stopped);
    expect(step()).toBeLessThan(cruise * 0.3);
    for (let t = 0; t < CFG.resume; t += FRAME) frame();
    expect(step()).toBeGreaterThan(cruise * 0.9);
  });
});

describe('a rocha', () => {
  test('cada portal em que a nave bate se desfaz uma vez só', () => {
    // Sem tocar em nada a nave vai pelo chão, batendo em tudo; o escudo de cada batida a leva por dentro da rocha.
    const { sim, frame, heard } = launch({ lives: 50, endless: true });
    sim.press();
    for (let i = 0; i < 60 * 40; i++) frame();
    const broken = heard('mundo').filter((c) => c === 'shatter').length;
    expect(broken).toBeGreaterThan(3);
    expect(broken).toBeLessThanOrEqual(sim.score + 1);
  });
});
