import { describe, expect, test } from 'bun:test';
import { AutoQuality } from '../src/quality';
import { sharpness } from '../src/render/stage';

interface Options {
  seconds?: number;
  dpr?: number;
  lens?: boolean;
  /** Os quadros chegam presos ao ritmo da tela: cada um dura um número inteiro deles. */
  vsync?: boolean;
  /** Ritmo que a tela mostrou antes do primeiro voo, em milissegundos por quadro. */
  before?: number[];
  /** Instantes em que a nave entra em outro mundo. */
  worlds?: number[];
}

/** Simula uma tela e um aparelho: o quadro demora o que for maior, a tela ou o desenho. */
function play(screen: number, cost: (dpr: number, t: number, lens: boolean, frame: number) => number, options: Options = {}) {
  const { seconds = 20, dpr = 1.5, lens = false, vsync = false, before = Array(12).fill(1000 / screen), worlds = [] } = options;
  const stage = { limit: dpr, pixelRatio: dpr, lens, slowShadows: false, setDpr: (n: number) => void (stage.pixelRatio = n) };
  const quality = new AutoQuality(stage, true);
  for (const gap of before) quality.watch(gap / 1000);
  quality.enter();
  const log: number[] = [dpr];
  const entries = [...worlds];
  let slow = 0;
  for (let t = 0, i = 0; t < seconds; i++) {
    if (t >= entries[0]) {
      entries.shift();
      quality.enter();
    }
    const need = cost(stage.pixelRatio, t, stage.lens, i);
    const dt = vsync ? Math.max(1, Math.ceil(need * screen - 0.02)) / screen : Math.max(1 / screen, need);
    quality.watch(Math.min(dt, 1));
    quality.sample(Math.min(dt, 1));
    t += dt;
    if (t > seconds - 5 && dt > 1.5 / screen) slow++;
    if (stage.pixelRatio !== log.at(-1)) log.push(stage.pixelRatio);
  }
  const { pixelRatio, slowShadows } = stage;
  return { pixelRatio, lens: stage.lens, slowShadows, log, slow };
}

test('tela de 30, 50, 60 ou 120 Hz com aparelho folgado mantém a nitidez', () => {
  for (const hz of [30, 50, 60, 120]) expect(play(hz, () => 0.004).log).toEqual([1.5]);
});

test('um engasgo isolado ou uma pausa não mexem na nitidez', () => {
  expect(play(60, (_, __, ___, i) => (i % 300 === 200 ? 0.2 : 0.01)).log).toEqual([1.5]);
  expect(play(60, (_, __, ___, i) => (i === 400 ? 5 : 0.01)).log).toEqual([1.5]);
});

test('aparelho lento baixa só o necessário', () => {
  const stage = play(60, (dpr) => 0.0125 * dpr ** 2);
  expect(stage.pixelRatio).toBe(1);
  expect(stage.slowShadows).toBe(false);
});

test('se menos pixels não ajudam, a nitidez volta', () => {
  expect(play(60, () => 0.033)).toMatchObject({ pixelRatio: 1.5, slowShadows: false });
});

test('economia de energia ligada no meio do jogo não borra a imagem de vez', () => {
  expect(play(60, (_, t) => (t > 8 ? 1 / 30 : 0.004), { seconds: 30 }).pixelRatio).toBe(1.5);
  expect(play(60, (_, t) => (t > 8 ? 0.033 : 0.01), { seconds: 60, dpr: 2, vsync: true }).pixelRatio).toBe(2);
});

test('a lente sai antes de a nitidez cair demais, e não sai à toa', () => {
  const cost = (dpr: number, _: number, lens: boolean) => (lens ? 0.0075 : 0.005) * dpr ** 2;
  expect(play(60, cost, { dpr: 2, lens: true })).toMatchObject({ pixelRatio: 1.5, lens: true });
  expect(play(60, (...a) => cost(a[0], a[1], a[2]) * 1.4, { dpr: 2, lens: true })).toMatchObject({ pixelRatio: 1.5, lens: false });
  expect(play(60, (...a) => cost(a[0], a[1], a[2]) * 3, { dpr: 1, lens: true })).toMatchObject({ pixelRatio: 1, lens: false });
});

test('se desligar a lente e baixar a nitidez não ajuda, as duas voltam', () => {
  expect(play(60, () => 0.033, { dpr: 2, lens: true })).toMatchObject({ pixelRatio: 2, lens: true });
});

describe('com os quadros presos ao ritmo da tela', () => {
  /** Uma parte fixa, e o resto conforme os pontos da tela. */
  const gpu = (fixed: number, full: number) => (dpr: number) => fixed + full * (dpr / 2) ** 2;
  const phone: Options = { seconds: 40, dpr: 2, vsync: true };

  test('desce um degrau por vez e para no primeiro que basta', () => {
    expect(play(60, gpu(0.003, 0.017), phone)).toMatchObject({ log: [2, 1.5], slow: 0 });
    expect(play(60, gpu(0.003, 0.023), phone)).toMatchObject({ log: [2, 1.5], slow: 0 });
    expect(play(60, gpu(0.003, 0.037), phone)).toMatchObject({ log: [2, 1.5, 1.25, 1], slow: 0 });
    expect(play(60, (dpr, _, lens) => (lens ? 0.024 : 0.018) * (dpr / 2) ** 2, { ...phone, lens: true })).toMatchObject({ log: [2, 1.5], lens: true, slow: 0 });
  });

  test('um quinto dos quadros atrasado já é lentidão', () => {
    expect(play(60, (dpr, _, __, i) => (i % 5 === 0 ? 0.02 : 0.014) * (dpr / 2) ** 2, phone)).toMatchObject({ log: [2, 1.5], slow: 0 });
  });

  test('os primeiros segundos de um mundo não contam', () => {
    for (const end of [2, 3]) expect(play(60, (_, t) => (t < end ? 0.03 : 0.01), phone).log).toEqual([2]);
    expect(play(60, (_, t) => (t % 20 < 2.9 ? 0.03 : 0.01), { ...phone, worlds: [20] }).log).toEqual([2]);
  });

  test('uma tela medida na hora errada não esconde a lentidão', () => {
    const healed = [...Array(20).fill(33.3), ...Array(12).fill(16.7)];
    expect(play(60, gpu(0, 0.027), { ...phone, before: healed })).toMatchObject({ log: [2, 1.5], slow: 0 });
    expect(play(60, gpu(0, 0.045), { ...phone, before: healed })).toMatchObject({ pixelRatio: 1, slow: 0 });
  });

  test('se o peso está nas malhas, sobra menos sombra, com a nitidez inteira', () => {
    const stage = { limit: 2, pixelRatio: 2, lens: false, slowShadows: false, setDpr: (n: number) => void (stage.pixelRatio = n) };
    const quality = new AutoQuality(stage, true);
    for (let i = 0; i < 12; i++) quality.watch(1 / 60);
    for (let i = 0; i < 1200; i++) quality.sample(stage.slowShadows ? 1 / 60 : 1 / 30);
    expect(stage).toMatchObject({ pixelRatio: 2, slowShadows: true });
  });

  test('tela de 120 Hz fica a 60', () => {
    expect(play(120, gpu(0, 0.01), phone).log).toEqual([2]);
  });
});

test('o aparelho que esquenta aos poucos segue descendo: não esquece que menos pixels ajudaram', () => {
  const full = (t: number) => (t < 10 ? 0.012 : t < 40 ? 0.024 : t < 80 ? 0.04 : 0.07);
  expect(play(60, (dpr, t) => full(t) * (dpr / 2) ** 2, { seconds: 120, dpr: 2, vsync: true })).toMatchObject({ log: [2, 1.5, 1.25, 1, 0.8], slow: 0 });
});

describe('de um mundo para o outro', () => {
  const hot = (from: number, to: number) => (dpr: number, t: number) => (t > from && t < to ? 0.024 : 0.012) * (dpr / 2) ** 2;
  const trip: Options = { seconds: 200, dpr: 2, vsync: true, worlds: [50, 100, 150] };

  test('o aparelho que esfriou recupera a nitidez, e só na entrada de um mundo', () => {
    expect(play(60, hot(10, 45), { ...trip, worlds: [] }).log).toEqual([2, 1.5]);
    expect(play(60, hot(10, 45), trip).log).toEqual([2, 1.5, 2]);
  });

  test('se o degrau de cima não aguenta, não há outra tentativa', () => {
    expect(play(60, hot(10, 999), trip)).toMatchObject({ log: [2, 1.5, 2, 1.5], slow: 0 });
  });

  test('um mundo que pesa nas malhas não impede de baixar a nitidez no seguinte, que pesa nos pixels', () => {
    const stage = play(60, (dpr, t) => (t < 50 ? 0.03 : 0.024 * (dpr / 2) ** 2), { ...trip, seconds: 95, worlds: [50] });
    expect(stage).toMatchObject({ pixelRatio: 1.5, slow: 0 });
  });

  test('na economia de energia a nitidez só é posta à prova em dois mundos', () => {
    const { log, pixelRatio } = play(60, (_, t) => (t > 8 ? 0.033 : 0.01), trip);
    expect(log).toEqual([2, 1.5, 1.25, 1, 2, 1.5, 1.25, 1, 2]);
    expect(pixelRatio).toBe(2);
  });

  test('sobe um degrau por mundo', () => {
    expect(play(60, (dpr, t) => (t > 10 && t < 45 ? 0.04 : 0.012) * (dpr / 2) ** 2, trip).log).toEqual([2, 1.5, 1.25, 1.5, 2]);
  });
});

test('cada nível tem um teto de pontos: o iPad não pede quatro vezes o que o iPhone pede', () => {
  const points = (...[tier, limit, screen, width, height]: Parameters<typeof sharpness>) => sharpness(tier, limit, screen, width, height) ** 2 * width * height;
  expect(sharpness(1, 2, 3, 393, 852)).toBe(2);
  expect(sharpness(1, 2, 3, 430, 932)).toBe(2);
  const phone = points(1, 2, 3, 393, 852);
  for (const [width, height] of [[820, 1180], [1024, 1366]]) expect(points(1, 2, 2, width, height)).toBeLessThan(2 * phone);
  expect(points(2, 2, 2, 2560, 1440)).toBeCloseTo(6e6);
});
