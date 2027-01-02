import { chips, noise, room } from './textures';

/** O compressor do navegador aumenta o volume por conta própria; com este ganho depois dele, o pico fica pouco abaixo de 0 dB. */
export const OUT = 1.05;

/** Tudo que depende do contexto de áudio, criado no primeiro toque. */
export function buildGraph(ctx: AudioContext) {
  const gain = (value: number, to: AudioNode) => {
    const node = new GainNode(ctx, { gain: value });
    node.connect(to);
    return node;
  };
  const filter = (type: BiquadFilterType, frequency: number, Q: number, to: AudioNode) => {
    const node = new BiquadFilterNode(ctx, { type, frequency, Q });
    node.connect(to);
    return node;
  };

  const out = gain(OUT, ctx.destination);
  const master = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 0, ratio: 20, attack: 0.001, release: 0.12 });
  master.connect(out);

  // Os três volumes da pausa: tudo passa por um deles.
  const levels = { musica: gain(1, master), efeitos: gain(1, master), vozes: gain(1, master) };
  const effects = levels.efeitos;

  // A batida afunda a música: menos volume e só os graves.
  const crash = gain(1, levels.musica);
  const muffle = filter('lowpass', 20000, 0.5, crash);
  const music = gain(0, muffle);
  const voice = gain(0, levels.vozes);

  // Os sons afinados soam na mesma sala pequena: é o que junta todos num conjunto só.
  const chime = gain(1, effects);
  const echo = new ConvolverNode(ctx, { buffer: room(ctx) });
  echo.connect(effects);
  chime.connect(gain(0.6, echo));

  // A nave e o ar em volta dela: o mesmo chiado sem fim, cada um com o seu filtro.
  const hiss = new AudioBufferSourceNode(ctx, { buffer: noise(ctx), loop: true });
  hiss.start();
  const engine = gain(0, effects);
  const tone = filter('lowpass', 260, 3, engine);
  hiss.connect(tone);
  const drone = new OscillatorNode(ctx, { type: 'sawtooth' });
  drone.connect(gain(0.35, tone));
  drone.start();
  const layer = () => {
    const level = gain(0, effects);
    const band = filter('bandpass', 400, 1, level);
    hiss.connect(band);
    return { band, level };
  };
  const air = { body: layer(), whistle: layer() };

  return { ctx, out, levels, effects, crash, muffle, music, voice, chime, engine, tone, drone, air, noise: hiss.buffer, chips: chips(ctx) };
}

export type Graph = ReturnType<typeof buildGraph>;

/** Leva um parâmetro até o valor sem degrau. Com `delay`, espera sem interromper o movimento atual. */
export function glide({ ctx }: Graph, param: AudioParam, value: number, time: number, delay = 0): void {
  if (!delay) param.cancelScheduledValues(ctx.currentTime);
  param.setTargetAtTime(value, ctx.currentTime + delay, time);
}

export const between = (a: number, b: number): number => a + Math.random() * (b - a);
