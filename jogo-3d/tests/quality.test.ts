import { expect, test } from 'bun:test';
import { AutoQuality } from '../src/quality';

/** Simula uma tela e um aparelho: o quadro demora o que for maior, a tela ou o desenho. */
async function play(screen: number, frameTime: (dpr: number, frame: number, lens: boolean) => number, seconds = 20, dpr = 1.5, lens = false) {
  let clock = 0;
  globalThis.requestAnimationFrame = ((done: FrameRequestCallback) => (queueMicrotask(() => done((clock += 1000 / screen))), 0)) as never;
  const stage = { pixelRatio: dpr, lens, slowShadows: false, setDpr: (n: number) => void (stage.pixelRatio = n) };
  const quality = new AutoQuality(stage, true);
  await quality.calibrate();
  for (let t = 0, i = 0; t < seconds; i++) {
    const dt = Math.max(1 / screen, frameTime(stage.pixelRatio, i, stage.lens));
    quality.sample(Math.min(dt, 1));
    t += dt;
  }
  return stage;
}

test('tela de 30, 50, 60 ou 120 Hz com aparelho folgado mantém a nitidez', async () => {
  for (const hz of [30, 50, 60, 120]) expect((await play(hz, () => 0.004)).pixelRatio).toBe(1.5);
});

test('um engasgo isolado ou uma pausa não mexem na nitidez', async () => {
  expect((await play(60, (_, i) => (i % 300 === 200 ? 0.2 : 0.01))).pixelRatio).toBe(1.5);
  expect((await play(60, (_, i) => (i === 400 ? 5 : 0.01))).pixelRatio).toBe(1.5);
});

test('aparelho lento baixa só o necessário', async () => {
  const stage = await play(60, (dpr) => 0.0125 * dpr ** 2);
  expect(stage.pixelRatio).toBe(1);
  expect(stage.slowShadows).toBe(false);
});

test('se menos pixels não ajudam, a nitidez volta', async () => {
  expect((await play(60, () => 0.033)).pixelRatio).toBe(1.5);
});

test('economia de energia ligada no meio do jogo não borra a imagem de vez', async () => {
  let t = 0;
  const stage = await play(60, () => ((t += 1 / 60), t > 8 ? 1 / 30 : 0.004), 30);
  expect(stage.pixelRatio).toBe(1.5);
});

test('a lente sai antes de a nitidez cair demais, e não sai à toa', async () => {
  const cost = (dpr: number, _: number, lens: boolean) => (lens ? 0.0075 : 0.005) * dpr ** 2;
  expect(await play(60, cost, 20, 2, true)).toMatchObject({ pixelRatio: 1.5, lens: true });
  expect(await play(60, (...a) => cost(...a) * 1.4, 20, 2, true)).toMatchObject({ pixelRatio: 1.5, lens: false });
  expect(await play(60, (...a) => cost(...a) * 3, 20, 1, true)).toMatchObject({ pixelRatio: 1, lens: false });
});

test('se desligar a lente e baixar a nitidez não ajuda, as duas voltam', async () => {
  expect(await play(60, () => 0.033, 20, 2, true)).toMatchObject({ pixelRatio: 2, lens: true });
});
