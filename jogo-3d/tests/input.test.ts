import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { listen } from '../src/input';

const world = globalThis as unknown as Record<string, unknown>;
const before = { window: world.window, document: world.document };
const page = new EventTarget();
const throttle = {
  holding: false,
  flying: true,
  asks: [] as string[],
  press() {
    this.asks.push('liga');
    this.holding = true;
  },
  release() {
    this.asks.push('desliga');
    this.holding = false;
  },
};
const key = (type: 'keydown' | 'keyup', code: string, repeat = false) => page.dispatchEvent(Object.assign(new Event(type), { code, repeat }));

beforeAll(() => {
  Object.assign(world, { window: page, document: new EventTarget() });
  listen(new EventTarget() as HTMLButtonElement, throttle);
});
afterAll(() => void Object.assign(world, before));
beforeEach(() => {
  key('keyup', 'Space');
  key('keyup', 'ArrowUp');
  Object.assign(throttle, { holding: false, flying: true, asks: [] });
});

test('a tecla liga o motor uma vez só, e soltar desliga', () => {
  key('keydown', 'Space');
  for (let i = 0; i < 5; i++) key('keydown', 'Space', true);
  key('keyup', 'Space');
  expect(throttle.asks).toEqual(['liga', 'desliga']);
});

test('com duas teclas, o motor só desliga quando as duas sobem', () => {
  key('keydown', 'Space');
  key('keydown', 'ArrowUp');
  key('keyup', 'Space');
  expect(throttle.asks).toEqual(['liga']);
  key('keyup', 'ArrowUp');
  expect(throttle.asks).toEqual(['liga', 'desliga']);
});

test('a tecla que escolheu Continuar e ficou apertada liga o motor quando o voo volta', () => {
  // A pausa ficou com o primeiro aviso: aqui só chegam as repetições.
  throttle.flying = false;
  key('keydown', 'Space', true);
  expect(throttle.asks).toEqual([]);
  throttle.flying = true;
  key('keydown', 'Space', true);
  key('keydown', 'Space', true);
  key('keyup', 'Space');
  expect(throttle.asks).toEqual(['liga', 'desliga']);
});

test('no modo Toque, a tecla mantida vale um impulso só', () => {
  key('keydown', 'Space');
  throttle.holding = false;
  for (let i = 0; i < 5; i++) key('keydown', 'Space', true);
  expect(throttle.asks).toEqual(['liga']);
});
