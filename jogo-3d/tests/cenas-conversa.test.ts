import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { State } from '../src/flow/types';
import type { Kit } from '../src/scenes/kit';
import { Talk, TURNS } from '../src/scenes/talk';

/** Um tocador de mentira, com os quadros e o fim dados à mão. */
class Film extends EventTarget {
  src = '';
  currentTime = 0;
  paused = true;
  ended = false;
  readonly classes = new Set<string>();
  readonly classList = { add: (c: string) => this.classes.add(c), remove: (c: string) => this.classes.delete(c) };
  private waiting: (() => void)[] = [];

  load(): void {
    this.currentTime = 0;
    this.ended = false;
  }
  play(): Promise<void> {
    if (this.ended) this.load();
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  requestVideoFrameCallback(done: () => void): void {
    this.waiting.push(done);
  }
  show(time: number): void {
    this.currentTime = time;
    this.waiting.splice(0).forEach((done) => done());
  }
  finish(): void {
    this.paused = this.ended = true;
    this.dispatchEvent(new Event('ended'));
  }
}

const films: Film[] = [];
const fakes: Record<string, unknown> = {
  document: {
    addEventListener() {},
    createElement: (tag: string) => {
      if (tag !== 'video') return { append() {}, remove() {} };
      films.push(new Film());
      return films.at(-1);
    },
  },
  Image: class {
    decode = () => Promise.resolve();
  },
  matchMedia: () => ({ matches: false }),
  fetch: () => Promise.resolve(new Response('filme')),
};
const world = globalThis as unknown as Record<string, unknown>;
const before = Object.fromEntries(Object.keys(fakes).map((k) => [k, world[k]]));
beforeAll(() => void Object.assign(world, fakes));
afterAll(() => void Object.assign(world, before));

/** A conversa aberta, com ela ouvindo e o primeiro gesto pronto. */
async function open() {
  films.length = 0;
  const talk = new Talk({ layer: { prepend() {} }, quiet: () => Promise.resolve() } as unknown as Kit);
  const [listen, act] = films;
  await talk.load();
  while (!act.src) await Bun.sleep(1);
  const say = (line: number) => talk.update({ screen: { id: 'dialogue', line, typed: 0 } } as State, 1 / 60);
  talk.enter();
  say(0);
  listen.show(0.04);
  return { talk, listen, act, say };
}
const [first, second] = TURNS;

test('quando o gesto acaba, ela volta a ouvir na hora, e o gesto seguinte espera parado', async () => {
  const { listen, act, say } = await open();
  say(first);
  act.show(0.04);
  for (let i = 0; i < 60; i++) say(first);
  expect(act.classes.has('vivo')).toBe(true);
  expect(listen.paused).toBe(true);
  const film = act.src;

  act.finish();
  for (let i = 0; i < 60; i++) say(first);
  expect(listen.paused).toBe(false);
  // O gesto só sai de cima quando o quadro do laço já está na tela.
  expect(act.classes.has('vivo')).toBe(true);
  listen.show(0);
  expect(act.classes.has('vivo')).toBe(false);
  expect(act.src).not.toBe(film);
  expect(act.paused).toBe(true);
});

test('quem sai no meio do gesto e volta o vê desde o começo', async () => {
  const { talk, act, say } = await open();
  say(first);
  act.show(2);
  talk.leave();
  talk.enter();
  say(0);
  say(first);
  expect(act.currentTime).toBe(0);
  expect(act.paused).toBe(false);
});

test('passar as falas depressa não troca o gesto', async () => {
  const { act, say } = await open();
  say(first);
  act.show(0.04);
  say(first + 1);
  say(second);
  const film = act.src;
  // A fusão do gesto anterior só termina agora.
  act.dispatchEvent(new Event('transitionend'));
  expect(act.src).toBe(film);
});

test('a fala do gesto passou antes de ele chegar à tela: ele para, e o laço não dá pulo', async () => {
  const { listen, act, say } = await open();
  say(first);
  const film = act.src;
  listen.show(4.1);
  say(first + 1);
  expect(act.paused).toBe(true);
  expect(act.src).not.toBe(film);
  // Um quadro que já vinha a caminho não traz o gesto de volta, e o fim dele não mexe no laço.
  act.show(0.04);
  act.finish();
  say(first + 1);
  expect(act.classes.has('vivo')).toBe(false);
  expect(listen.paused).toBe(false);
  expect(listen.currentTime).toBe(4.1);
  // A fala seguinte da Violet tem o gesto dela, do começo.
  say(second);
  expect(act.paused).toBe(false);
  expect(act.currentTime).toBe(0);
  act.show(0.04);
  say(second);
  expect(act.classes.has('vivo')).toBe(true);
});

test('o gesto atrasado que acaba sem ninguém o ver não mexe no laço', async () => {
  const { listen, act, say } = await open();
  say(first);
  listen.show(3);
  act.finish();
  say(first);
  expect(listen.currentTime).toBe(3);
  expect(act.paused).toBe(true);
});

test('outra fala no meio da fusão de saída não troca o gesto que ainda se vê', async () => {
  const { act, say } = await open();
  say(first);
  act.show(0.04);
  const film = act.src;
  say(first + 1);
  say(first + 2);
  expect(act.src).toBe(film);
  act.dispatchEvent(new Event('transitionend'));
  expect(act.src).not.toBe(film);
  expect(act.paused).toBe(true);
});
