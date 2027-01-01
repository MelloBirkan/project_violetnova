const KEY = 'violetnova3d.som';
const EFFECTS = ['impulso', 'batida', 'lua', 'miau1', 'miau2', 'miau3'] as const;
type Effect = (typeof EFFECTS)[number];

/** A música está em si bemol menor; os sons sintetizados usam a escala pentatônica dela, a partir do fá 5. */
const ROOT = 698.46;
const SCALE = [0, 3, 5, 8, 10, 12, 15, 17];
const note = (i: number) => ROOT * 2 ** (SCALE[Math.min(i, SCALE.length - 1)] / 12);

/** Volumes medidos: os efeitos ficam de 6 a 10 dB acima da música. */
const VOLUME = { music: 0.38, thrust: 0.3, hit: 0.5, drop: 0.34, voice: 1.05, chime: 0.31, chips: 3.4, engine: 0.13 };

interface PlayOptions {
  volume: number;
  rate?: number;
  /** Segundos até começar. */
  delay?: number;
  /** Trecho do arquivo, em segundos: pula o silêncio do começo e do fim. */
  from?: number;
  length?: number;
}

/** Tudo que depende do contexto de áudio, criado no primeiro toque. */
function buildGraph(ctx: AudioContext) {
  const gain = (value: number, to: AudioNode) => {
    const node = new GainNode(ctx, { gain: value });
    node.connect(to);
    return node;
  };
  // O compressor do navegador aumenta o volume por conta própria; o ganho depois dele desfaz isso.
  const trim = gain(0.8, ctx.destination);
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 0, ratio: 20, attack: 0.001, release: 0.12 });
  limiter.connect(trim);

  const crash = gain(1, limiter);
  const muffle = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 20000, Q: 0.5 });
  muffle.connect(crash);
  const voiceDuck = gain(1, muffle);
  const music = gain(0, voiceDuck);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const chips = ctx.createBuffer(1, ctx.sampleRate * 0.35, ctx.sampleRate);
  const data = noise.getChannelData(0);
  const grains = chips.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  // Lascas: grãos curtos em horas sorteadas, por cima de um sopro.
  let grain = 0;
  for (let i = 0; i < grains.length; i++) {
    if (Math.random() < 70 / ctx.sampleRate) grain = 0.4 + Math.random() * 0.6;
    grain *= 0.9965;
    const t = i / grains.length;
    grains[i] = data[i] * (0.25 + grain) * Math.min(1, t * 12) * (1 - t) ** 2;
  }

  const engine = gain(0, limiter);
  const tone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 260, Q: 3 });
  tone.connect(engine);
  const hum = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true });
  hum.connect(tone);
  hum.start();
  const drone = new OscillatorNode(ctx, { type: 'sawtooth', frequency: ROOT / 12 });
  drone.connect(gain(0.35, tone));
  drone.start();

  return { ctx, master: limiter, music, voiceDuck, muffle, crash, chips, engine, tone, drone };
}

type Graph = ReturnType<typeof buildGraph>;

export class Sound {
  muted = loadMuted();
  private graph?: Graph;
  private song?: HTMLAudioElement;
  private readonly effects = new Map<Effect, AudioBuffer>();
  private thrust?: GainNode;
  private roar?: GainNode;
  /** A pessoa está segurando, mesmo que o som ainda esteja travado. */
  private holding = false;
  private welcomed = false;
  private lastMeow = -Infinity;
  private happy = false;
  private humAt = 0;

  constructor() {
    document.addEventListener('visibilitychange', () => {
      // Parar e retomar o contexto também conserta o iPhone, que às vezes volta mudo.
      if (document.hidden) this.pause();
      else if (this.graph) this.unlock();
    });
  }

  /** Só os efeitos, que somam 160 KB. A música vem no primeiro toque, tocando enquanto baixa. */
  async load(): Promise<void> {
    try {
      // Decodifica antes do primeiro toque, sem precisar do contexto que só o gesto libera.
      const decoder = new OfflineAudioContext(1, 1, 44100);
      await Promise.all(
        EFFECTS.map(async (name) => {
          const file = await fetch(`${import.meta.env.BASE_URL}audio/${name}.mp3`);
          this.effects.set(name, await decoder.decodeAudioData(await file.arrayBuffer()));
        }),
      );
    } catch {
      // Sem um arquivo ou sem suporte, o jogo segue sem esse som.
    }
  }

  /** Precisa ser chamado dentro de um gesto da pessoa (regra do iPhone). Chamar de novo não custa nada. */
  unlock(): void {
    if (this.muted) return;
    try {
      this.graph ??= this.open();
      const { ctx } = this.graph;
      // O som só destravou agora, com o motor já ligado: entra no meio do aperto.
      if (ctx.state !== 'running') ctx.resume().then(() => this.holding && this.press(), ignore);
      if (this.song?.paused) this.song.play().catch(ignore);
    } catch {
      // Aparelho sem áudio.
    }
  }

  start(): void {
    const g = this.graph;
    if (!g || this.muted) return;
    // Recomeçar rápido não pode deixar a música abafada pela batida anterior.
    glide(g, g.crash.gain, 1, 0.1);
    glide(g, g.muffle.frequency, 20000, 0.1);
    if (this.welcomed) return;
    // A única que pode esperar o som destravar: no celular isso só acontece quando o dedo sai da tela.
    const voice = this.play('lua', { volume: VOLUME.voice, delay: 0.7 }, g);
    if (!voice) return;
    this.welcomed = true;
    glide(g, g.voiceDuck.gain, 0.4, 0.2, 0.5);
    glide(g, g.voiceDuck.gain, 1, 0.5, 7.4);
  }

  /** Ligou o motor: o arranque do original e, por baixo, o mesmo ronco sem fim. */
  press(): void {
    this.holding = true;
    const g = this.live;
    if (!g) return;
    this.cutThrust(0.02);
    this.thrust = this.play('impulso', { volume: VOLUME.thrust * between(0.9, 1.05), rate: between(0.97, 1.04), from: 0.085, length: 1.2 });
    const buffer = this.effects.get('impulso');
    if (!this.roar && buffer) {
      this.roar = new GainNode(g.ctx, { gain: 0 });
      const source = new AudioBufferSourceNode(g.ctx, { buffer: endless(buffer, 0.17, 0.5), loop: true });
      source.connect(this.roar).connect(g.master);
      source.start();
    }
    // Entra conforme o arranque perde força.
    if (this.roar) glide(g, this.roar.gain, VOLUME.thrust * 0.7, 0.35, 0.15);
  }

  /** Soltou: o som some em meio segundo, como no original. */
  release(): void {
    this.holding = false;
    this.cutThrust(0.13);
  }

  /** Duas notas em quarta, que sobem um degrau da escala a cada 5 pontos. */
  gate(score: number): void {
    const step = Math.min(Math.floor(score / 5), 5);
    this.bell(note(step), 0);
    this.bell(note(step + 2), 0.085);
  }

  /** Lascas de rocha: mais agudas quando a rocha está em cima. */
  near(side: 'up' | 'down'): void {
    const g = this.live;
    if (!g) return;
    const up = side === 'up';
    const source = new AudioBufferSourceNode(g.ctx, { buffer: g.chips, playbackRate: between(0.9, 1.1) * (up ? 1.15 : 0.8) });
    const filter = new BiquadFilterNode(g.ctx, { type: 'bandpass', frequency: up ? 2600 : 1300, Q: 0.7 });
    const level = new GainNode(g.ctx, { gain: VOLUME.chips });
    const place = new StereoPannerNode(g.ctx, { pan: between(-0.5, 0.5) });
    glide(g, filter.frequency, up ? 900 : 500, 0.15);
    source.connect(filter).connect(level).connect(place).connect(g.master);
    source.start();
    if (Math.random() < 0.35) this.meow('miau1', { volume: 0.9, rate: 1.08, delay: 0.15, from: 0.37, length: 0.5 });
  }

  hit(): void {
    this.holding = false;
    const g = this.live;
    if (!g) return;
    this.cutThrust(0.02);
    this.play('batida', { volume: VOLUME.hit, rate: between(0.92, 1.02), from: 0.04 });

    const t = g.ctx.currentTime;
    const drop = new OscillatorNode(g.ctx, { frequency: 150 });
    const level = new GainNode(g.ctx, { gain: VOLUME.drop });
    glide(g, drop.frequency, 38, 0.13);
    glide(g, level.gain, 0, 0.14);
    drop.connect(level).connect(g.master);
    drop.start(t);
    drop.stop(t + 0.9);

    glide(g, g.crash.gain, 0.45, 0.03);
    glide(g, g.muffle.frequency, 420, 0.03);
    glide(g, g.crash.gain, 1, 0.35, 1);
    glide(g, g.muffle.frequency, 20000, 0.5, 1);

    if (!this.happy && Math.random() < 0.5) this.meow('miau3', { volume: 0.34, rate: 0.95, delay: 0.3, from: 0.45, length: 0.85 });
    this.happy = false;
  }

  /** Chega junto com a batida; espera o baque passar. */
  record(): void {
    if (this.muted) return;
    for (let i = 0; i < 4; i++) this.bell(note([0, 2, 3, 5][i]), 0.55 + i * 0.1);
    this.happy = true;
    this.lastMeow = -Infinity;
    this.meow('miau2', { volume: 0.32, rate: 1.08, delay: 1, from: 0.2, length: 0.9 });
  }

  /** Motor: muda com a velocidade vertical. */
  update(vy: number, playing: boolean): void {
    const g = this.graph;
    if (!g || this.muted) return;
    const t = g.ctx.currentTime;
    // 20 ajustes por segundo bastam: o parâmetro desliza sozinho entre eles.
    if (t - this.humAt < 0.05) return;
    this.humAt = t;
    const push = Math.max(-1, Math.min(1, vy / 7));
    g.engine.gain.setTargetAtTime(playing ? VOLUME.engine * (1 + push * 0.3) : 0, t, 0.08);
    g.tone.frequency.setTargetAtTime(300 + push * 140, t, 0.06);
    g.drone.detune.setTargetAtTime(push * 160, t, 0.06);
  }

  /** Devolve se agora está mudo. */
  toggle(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(KEY, this.muted ? 'mudo' : 'ligado');
    } catch {
      // Sem armazenamento, a escolha vale só até fechar a página.
    }
    if (this.muted) this.pause();
    else this.unlock();
    return this.muted;
  }

  private pause(): void {
    this.song?.pause();
    this.graph?.ctx.suspend().catch(ignore);
  }

  private open(): Graph {
    // No iPhone, 'ambient' respeita a chave de silencioso e não interrompe a música da pessoa.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';

    const graph = buildGraph(new AudioContext({ latencyHint: 'interactive' }));
    // A música decodificada ocuparia 90 MB de memória; o elemento de áudio decodifica aos poucos.
    const song = new Audio(`${import.meta.env.BASE_URL}audio/lunar-tides.mp3`);
    song.loop = true;
    graph.ctx.createMediaElementSource(song).connect(graph.music);
    song.addEventListener('playing', () => glide(graph, graph.music.gain, VOLUME.music, 0.6), { once: true });
    this.song = song;
    return graph;
  }

  /** O som, quando dá para ouvir. Tocar com ele travado guardaria tudo para a hora em que destravar. */
  private get live(): Graph | undefined {
    return !this.muted && this.graph?.ctx.state === 'running' ? this.graph : undefined;
  }

  private play(name: Effect, o: PlayOptions, g = this.live): GainNode | undefined {
    const buffer = this.effects.get(name);
    if (!g || !buffer) return;
    const { volume, rate = 1, delay = 0, from = 0, length = buffer.duration - from } = o;
    const t = g.ctx.currentTime + delay;
    const end = t + length / rate;
    const source = new AudioBufferSourceNode(g.ctx, { buffer, playbackRate: rate });
    const level = new GainNode(g.ctx, { gain: 0 });
    // Entrada e saída em rampa: cortar no meio da onda faz um estalo.
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(volume, t + 0.006);
    level.gain.setValueAtTime(volume, end - 0.05);
    level.gain.linearRampToValueAtTime(0, end);
    source.connect(level).connect(g.master);
    source.start(t, from, length);
    return level;
  }

  private cutThrust(time: number): void {
    const g = this.graph;
    if (!g) return;
    if (this.thrust) glide(g, this.thrust.gain, 0, time);
    if (this.roar) glide(g, this.roar.gain, 0, time);
    this.thrust = undefined;
  }

  /** A Violet não mia duas vezes seguidas. */
  private meow(name: Effect, options: PlayOptions): void {
    const now = this.graph?.ctx.currentTime ?? 0;
    if (now - this.lastMeow < 4) return;
    this.lastMeow = now;
    this.play(name, options);
  }

  private bell(frequency: number, delay: number): void {
    const g = this.live;
    if (!g) return;
    const t = g.ctx.currentTime + delay;
    for (const [multiple, volume, decay] of [[1, VOLUME.chime, 0.5], [3, VOLUME.chime * 0.12, 0.16]]) {
      const osc = new OscillatorNode(g.ctx, { frequency: frequency * multiple });
      const level = new GainNode(g.ctx, { gain: 0 });
      level.gain.setValueAtTime(0, t);
      level.gain.linearRampToValueAtTime(volume, t + 0.005);
      level.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(level).connect(g.master);
      osc.start(t);
      osc.stop(t + decay);
    }
  }
}

const ignore = (): void => {};
const between = (a: number, b: number) => a + Math.random() * (b - a);

/** Estica o trecho forte de um som: pedaços sorteados dele, um por cima do outro, dando a volta no fim. */
function endless(from: AudioBuffer, start: number, end: number): AudioBuffer {
  const rate = from.sampleRate;
  const out = new AudioBuffer({ length: rate * 3, sampleRate: rate });
  const [source, data] = [from.getChannelData(0), out.getChannelData(0)];
  const piece = Math.floor(0.15 * rate);
  const room = (end - start) * rate - piece;
  // Meia sobreposição e janela de seno: a força do ronco fica constante.
  const count = Math.round(data.length / (piece / 2));
  for (let n = 0; n < count; n++) {
    const at = Math.floor(start * rate + Math.random() * room);
    const to = Math.floor((n * data.length) / count);
    for (let i = 0; i < piece; i++) data[(to + i) % data.length] += source[at + i] * Math.sin((Math.PI * i) / piece);
  }
  return out;
}

/** Leva um parâmetro até o valor sem degrau. Com `delay`, espera sem interromper o movimento atual. */
function glide({ ctx }: { ctx: AudioContext }, param: AudioParam, value: number, time: number, delay = 0): void {
  const now = ctx.currentTime;
  if (!delay) param.cancelScheduledValues(now).setValueAtTime(param.value, now);
  param.setTargetAtTime(value, now + delay, time);
}

function loadMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === 'mudo';
  } catch {
    return false;
  }
}
