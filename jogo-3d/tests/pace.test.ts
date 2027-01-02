import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { breath, hold } from '../src/pace';
import { reliefOf } from '../src/worlds/kit/away';
import { transparent } from '../src/worlds/kit/jobs';
import { relief, type Heightfield } from '../src/worlds/lua/heightfield';

/** Uma tela de mentira: os quadros só andam quando o teste pede. */
let waiting: FrameRequestCallback[] = [];
globalThis.requestAnimationFrame = ((done: FrameRequestCallback) => waiting.push(done)) as never;
const pause = () => new Promise((done) => setTimeout(done));
const frame = async () => {
  await pause();
  for (const done of waiting.splice(0)) done(performance.now());
  await pause();
};
const busy = (ms: number) => {
  for (const from = performance.now(); performance.now() - from < ms; );
};

describe('a montagem de um mundo', () => {
  afterEach(() => hold(false));

  test('um pedaço pesado por quadro', async () => {
    const done: number[] = [];
    const job = (async () => {
      for (let i = 0; i < 4; i++) {
        await breath();
        done.push(i);
        busy(12);
      }
    })();
    for (let i = 1; i <= 4; i++) {
      await frame();
      expect(done.length).toBe(i);
    }
    await job;
  });

  test('com a nave na tela, espera; depois, cada um na sua vez', async () => {
    await frame();
    busy(12);
    const order: string[] = [];
    hold(true);
    const jobs = ['a', 'b', 'c'].map((name) => breath().then(() => void order.push(name)));
    for (let i = 0; i < 5; i++) await frame();
    expect(order).toEqual([]);
    hold(false);
    await frame();
    await Promise.all(jobs);
    expect(order).toEqual(['a', 'b', 'c']);
  });

  test('se o jogo parar de andar, a espera acaba sozinha', async () => {
    hold(true);
    let done = false;
    const job = breath().then(() => (done = true));
    await frame();
    expect(done).toBe(false);
    await new Promise((next) => setTimeout(next, 520));
    await frame();
    await job;
    expect(done).toBe(true);
  });
});

test('imagem com transparência é aberta pela página, e as outras fora do fio principal', () => {
  const folder = `${import.meta.dir}/../public/mundos`;
  const clear = (world: string) => readdirSync(`${folder}/${world}`).filter((file) => file.endsWith('.webp') && transparent(readFileSync(`${folder}/${world}/${file}`).subarray(0, 32)));
  expect(clear('terra').map((file) => file.split('-')[0])).toContain('hera');
  expect(clear('terra')).not.toContain('ceu-1.webp');
  expect(clear('lua')).toEqual([]);
  expect(transparent(readFileSync(`${folder}/lua/folha-1.jpg`).subarray(0, 32))).toBe(false);
});

describe('sem o ajudante, o relevo é feito na própria página', () => {
  const { Worker } = globalThis;
  afterEach(() => void (globalThis.Worker = Worker));
  const made = async () => {
    const field = reliefOf<Heightfield>('lua', 128);
    let done = false;
    void field.finally(() => (done = true));
    while (!done) await frame();
    return field;
  };

  test('o navegador não deixa criar', async () => {
    globalThis.Worker = class { constructor() { throw new Error('SecurityError'); } } as never;
    expect((await made()).h).toEqual(relief(128).h);
  });

  test('o arquivo dele não chega', async () => {
    globalThis.Worker = class {
      onerror?: () => void;
      postMessage() { setTimeout(() => this.onerror!()); }
      terminate() {}
    } as never;
    expect((await made()).h).toEqual(relief(128).h);
  });
});
