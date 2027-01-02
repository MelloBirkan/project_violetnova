import type { Item } from '../sim/types';
import { between, glide, type Graph } from './graph';
import { onset } from './textures';
import { tuneOf } from './tune';
import { VOLUME } from './volume';

/** Os efeitos gravados do jogo original, e o ronco sem fim feito com o impulso. */
type Sample = 'impulso' | 'ronco' | 'batida' | 'explosao';

interface Shape {
  volume: number;
  /** Segundos até começar, até chegar ao volume e, daí, até sumir. */
  at?: number;
  attack?: number;
  decay: number;
  /** Desliza até esta frequência; `glide` é a pressa, em segundos. */
  to?: number;
  glide?: number;
  out?: AudioNode;
}

interface Note extends Shape {
  type?: OscillatorType;
  /** Corta os agudos acima desta frequência. */
  cut?: number;
}

/** Os sons que tocam e acabam sozinhos. Os afinados usam as notas da música do momento. */
export abstract class Effects {
  protected tune = tuneOf('terra');
  protected readonly samples = new Map<Sample, AudioBuffer>();
  private typedAt = -Infinity;
  private tickedAt = -Infinity;

  /** O grafo, quando dá para ouvir. Tocar com o som travado guardaria tudo para a hora em que destravar. */
  protected abstract get live(): Graph | undefined;

  /** Duas notas em quarta. Sobem um degrau a cada ponto e, depois de cinco, recomeçam um degrau acima. */
  gate(score: number): void {
    const step = ((score - 1) % 5) + Math.min(Math.floor((score - 1) / 5), 2);
    this.bell(this.tune.note(step));
    this.bell(this.tune.note(step + 2), { at: 0.085 });
  }

  /** Lascas de rocha: mais agudas quando a rocha está em cima. */
  near(side: 'up' | 'down'): void {
    const up = side === 'up';
    this.chips(up ? 2600 : 1300, { volume: VOLUME.chips * (up ? 1 : 1.15), rate: between(0.9, 1.1) * (up ? 1.15 : 0.8), pan: between(-0.5, 0.5) });
  }

  /** Liga abrindo como uma bolha, depois do baque; desliga murchando. */
  shield(on: boolean): void {
    const { root } = this.tune;
    // As duas primeiras quase iguais: a diferença faz o escudo ondular. A última é a que o celular mais deixa ouvir.
    for (const part of [root / 2, root / 1.985, root * 0.75, root * 1.25]) {
      if (on) this.tone(part * 0.7, { to: part, glide: 0.08, at: 0.12, attack: 0.14, decay: 1.3, volume: VOLUME.shield });
      else this.tone(part, { to: part * 0.7, glide: 0.12, attack: 0.02, decay: 0.45, volume: VOLUME.shield * 1.2 });
    }
    if (on) this.puff(600, { to: 3200, glide: 0.12, at: 0.12, attack: 0.12, decay: 0.5, volume: VOLUME.shield * 0.5 });
  }

  item(kind: Item['kind']): void {
    const { root, note } = this.tune;
    if (kind === 'dados') {
      // Dados chegando: cinco bipes ligeiros.
      [1, 3, 2, 4, 5].forEach((i, n) => this.tone(note(i), { type: 'triangle', at: n * 0.055, decay: 0.16, volume: VOLUME.item * 1.5 }));
    } else if (kind === 'vida') {
      // Um acorde que se abre, quente e sem pressa.
      [0.5, 0.75, 1, 1.26].forEach((part, n) => this.tone(root * part, { at: n * 0.085, attack: 0.03, decay: 1, volume: VOLUME.item * 0.65 }));
    } else {
      // Metal: os parciais não são múltiplos da nota.
      [1, 2.76, 5.4].forEach((part) => this.tone(root * part, { decay: 0.45 / part ** 0.5, volume: (VOLUME.item * 1.5) / part ** 0.6 }));
    }
  }

  /** Liga carregando até duas notas firmes; acaba descendo, mais baixo. */
  weapon(on: boolean): void {
    const { root, note } = this.tune;
    if (!on) return this.tone(root / 2, { type: 'sawtooth', to: root / 4, glide: 0.18, decay: 0.6, volume: VOLUME.weapon * 2.3, cut: 1100 });
    this.tone(root / 4, { type: 'sawtooth', to: root / 2, glide: 0.14, attack: 0.3, decay: 0.2, volume: VOLUME.weapon, cut: 1300 });
    this.bell(note(2), { at: 0.34 });
    this.bell(note(4), { at: 0.43 });
  }

  shot(): void {
    const hz = between(1500, 1750);
    this.tone(hz, { type: 'triangle', to: 240, glide: 0.045, attack: 0.002, decay: 0.28, volume: VOLUME.shot });
    this.puff(3800, { to: 900, glide: 0.03, attack: 0.002, decay: 0.09, volume: VOLUME.shot });
  }

  /** O tiro acertou: a rocha se desfaz lá na frente, e os dois pontos soam junto. */
  blast(): void {
    this.crumble(true);
    this.bell(this.tune.note(2), { at: 0.1, volume: VOLUME.bell * 0.7 });
    this.bell(this.tune.note(4), { at: 0.185, volume: VOLUME.bell * 0.7 });
  }

  /** Última vida: dois alertas do painel, depois que o baque passa. */
  warn(): void {
    for (const at of [0.55, 0.7, 1, 1.15]) this.tone(this.tune.root / 2, { type: 'square', at, attack: 0.01, decay: 0.16, volume: VOLUME.warn, cut: 1500 });
  }

  /** A amostra dos efeitos, enquanto a pessoa arrasta o volume deles: o sininho do portal, no máximo 7 por segundo. */
  protected tick(): void {
    const g = this.live;
    if (!g || g.ctx.currentTime - this.tickedAt < 0.14) return;
    this.tickedAt = g.ctx.currentTime;
    this.bell(this.tune.note(2));
  }

  move(): void {
    this.tone(this.tune.note(0), { type: 'triangle', attack: 0.002, decay: 0.09, volume: VOLUME.menu * 1.8 });
  }

  choose(): void {
    this.bell(this.tune.note(0), { decay: 0.2, volume: VOLUME.menu });
    this.bell(this.tune.note(2), { decay: 0.35, volume: VOLUME.menu, at: 0.065 });
  }

  back(): void {
    this.bell(this.tune.note(2) / 2, { decay: 0.2, volume: VOLUME.menu });
    this.bell(this.tune.note(0) / 2, { decay: 0.3, volume: VOLUME.menu, at: 0.065 });
  }

  /** Letras da NOVA-22: um bipe de rádio, no máximo 12 por segundo. */
  type(): void {
    const g = this.live;
    if (!g || g.ctx.currentTime - this.typedAt < 0.085) return;
    this.typedAt = g.ctx.currentTime;
    this.tone(this.tune.note(Math.floor(Math.random() * 4)), { type: 'square', attack: 0.003, decay: 0.05, volume: VOLUME.type, cut: 1800, out: g.effects });
  }

  /** Pode chegar junto com a batida: espera o baque passar. */
  record(): void {
    [0, 2, 3, 5].forEach((i, n) => this.bell(this.tune.note(i), { at: 0.55 + n * 0.1 }));
  }

  /** Mundo completo: continua as duas notas do último portal, sobe correndo e para num acorde cheio. */
  goal(): void {
    const { root, note } = this.tune;
    [-5, 0, 4, 7].forEach((step, n) => this.bell(above(root, step), { at: 0.25 + n * 0.075, volume: VOLUME.bell * 0.75 }));
    for (const step of [0, 4, 7, 12]) this.bell(above(root, step), { at: 0.58, decay: 1.5, volume: VOLUME.bell * 0.5 });
    [7, 9].forEach((i, n) => this.bell(note(i), { at: 0.76 + n * 0.11, decay: 0.8, volume: VOLUME.bell * 0.4 }));
  }

  /** Fim da viagem: o acorde sobe duas oitavas, se abre inteiro e deixa um brilho no ar. */
  victory(): void {
    const { root, note } = this.tune;
    [-12, -5, 0, 4, 7, 12].forEach((step, n) => this.bell(above(root, step), { at: n * 0.12, volume: VOLUME.bell * 0.7 }));
    for (const step of [-12, 0, 4, 7, 12]) this.bell(above(root, step), { at: 0.84, decay: 3.2, volume: VOLUME.bell * 0.36 });
    for (let n = 0; n < 12; n++) this.bell(note(4 + Math.floor(Math.random() * 6)), { at: 1.1 + n * between(0.13, 0.17), decay: 0.8, volume: VOLUME.bell * 0.35 });
  }

  /** Rocha se desfazendo: os pedaços caem um depois do outro, cada vez menores. Longe, tudo chega abafado. */
  protected crumble(far: boolean): void {
    const near = far ? 0.5 : 1;
    for (let i = 0; i < 7; i++) {
      this.chips(between(900, 2400) * near, { at: i * between(0.07, 0.12), rate: between(0.6, 1) * (far ? 0.8 : 1), volume: VOLUME.crumble * near * 0.8 ** i, pan: between(-0.7, 0.7) * near });
    }
    this.tone(far ? 95 : 130, { to: 40, glide: 0.1, attack: 0.003, decay: 0.6, volume: VOLUME.drop * near, out: this.live?.effects });
  }

  /** A explosão do original, que acaba de repente, e um ronco que a leva embora. */
  protected explode(): void {
    this.sample('explosao', VOLUME.explosion, between(0.94, 1.02));
    this.puff(260, { to: 70, glide: 0.7, at: 0.2, attack: 0.5, decay: 1.8, volume: VOLUME.explosion });
  }

  /** Uma gravação, do ponto em que ela começa a soar. */
  protected sample(name: Sample, volume: number, rate: number): GainNode | undefined {
    const g = this.live;
    const buffer = this.samples.get(name);
    if (!g || !buffer) return;
    const source = new AudioBufferSourceNode(g.ctx, { buffer, playbackRate: rate });
    const level = new GainNode(g.ctx, { gain: volume });
    source.connect(level).connect(g.effects);
    source.start(0, onset(buffer));
    return level;
  }

  /** Sininho: a nota e um brilho curto por cima. Os agudos soam mais altos, então levam menos volume. */
  private bell(hz: number, { at = 0, decay = 0.5, volume = VOLUME.bell } = {}): void {
    const level = volume * (700 / hz) ** 0.5;
    this.tone(hz, { at, decay, volume: level });
    this.tone(hz * 3, { at, decay: decay * 0.3, volume: level * 0.12 });
  }

  protected tone(hz: number, o: Note): void {
    const g = this.live;
    if (!g) return;
    const source = new OscillatorNode(g.ctx, { type: o.type, frequency: hz });
    const cut = o.cut && new BiquadFilterNode(g.ctx, { type: 'lowpass', frequency: o.cut });
    const { start, end } = shape(g, cut ? source.connect(cut) : source, source.frequency, o, g.chime);
    source.start(start);
    source.stop(end);
  }

  /** Um sopro de chiado numa faixa estreita. */
  private puff(hz: number, o: Shape): void {
    const g = this.live;
    if (!g) return;
    const source = new AudioBufferSourceNode(g.ctx, { buffer: g.noise, loop: true });
    const band = new BiquadFilterNode(g.ctx, { type: 'bandpass', frequency: hz, Q: 0.8 });
    const { start, end } = shape(g, source.connect(band), band.frequency, o, g.effects);
    source.start(start, between(0, 3));
    source.stop(end);
  }

  private chips(hz: number, { at = 0, volume, rate, pan }: { at?: number; volume: number; rate: number; pan: number }): void {
    const g = this.live;
    if (!g) return;
    const source = new AudioBufferSourceNode(g.ctx, { buffer: g.chips, playbackRate: rate });
    const band = new BiquadFilterNode(g.ctx, { type: 'bandpass', frequency: hz, Q: 0.7 });
    glide(g, band.frequency, hz * 0.35, 0.15, at);
    source
      .connect(band)
      .connect(new GainNode(g.ctx, { gain: volume }))
      .connect(new StereoPannerNode(g.ctx, { pan }))
      .connect(g.effects);
    source.start(g.ctx.currentTime + at);
  }
}

/** Dá corpo a uma fonte: volume que sobe e some, e a frequência que desliza. Devolve quando ligar e desligar a fonte. */
function shape({ ctx }: Graph, source: AudioNode, frequency: AudioParam, o: Shape, out: AudioNode): { start: number; end: number } {
  const { at = 0, attack = 0.005, decay, volume, to, glide: time = decay / 4 } = o;
  const start = ctx.currentTime + at;
  const end = start + attack + decay;
  if (to) frequency.setTargetAtTime(to, start, time);
  const level = new GainNode(ctx, { gain: 0 });
  level.gain.setValueAtTime(0, start);
  level.gain.linearRampToValueAtTime(volume, start + attack);
  level.gain.exponentialRampToValueAtTime(volume / 1000, end);
  source.connect(level).connect(o.out ?? out);
  return { start, end };
}

const above = (hz: number, semitones: number): number => hz * 2 ** (semitones / 12);
