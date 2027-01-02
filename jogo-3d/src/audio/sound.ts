import { SONGS } from '../data/songs';
import { type Channel, CHANNELS, type Volumes } from '../data/volumes';
import { order, WORLDS, type WorldId } from '../data/worlds';
import type { VoiceId } from '../flow/types';
import { blow } from './air';
import { Effects } from './effects';
import { between, buildGraph, glide, OUT, type Graph } from './graph';
import { Speaker } from './speaker';
import { endless } from './textures';
import { tuneOf } from './tune';
import { gainOf, VOLUME } from './volume';

const KEY = 'violetnova3d.som';
const AUDIO = `${import.meta.env.BASE_URL}audio/`;
/** A música começa um voo mais baixa e sobe depois de 2 pontos, como no original. */
const LOW = 0.8;
const RISE = 2;
/** Com uma fala no ar, a música desce a isto. */
const UNDER = 0.18;
/** Quem pula a viagem leva a voz das boas-vindas para o voo: ela cede a frente, e a música desce menos. */
const ASIDE = { voice: 0.5, music: 0.5 };
/** Falas da NOVA-22 e miados gravados. */
const LINES = 10;
const MEOWS = 3;
/** A fala que mostra o volume das vozes: "Controles ativados, sistemas de coleta prontos." */
const SAMPLE = 'nova-9';

/** Todo o som do jogo. Os efeitos que tocam e acabam sozinhos estão em Effects; aqui fica o que dura. */
export class Sound extends Effects {
  muted = loadMuted();
  private graph?: Graph;
  /** A música passa por um elemento de áudio, que decodifica aos poucos: inteira, ocuparia 90 MB. */
  private readonly deck = new Audio();
  private readonly tape = new Audio();
  private readonly speaker = new Speaker(this.tape);
  /** O som já destravou alguma vez. */
  private freed = false;

  private world: WorldId = 'terra';
  /** A faixa pedida e a que está no elemento de áudio. */
  private track: WorldId | null = null;
  private loaded: WorldId | null = null;
  /** A troca de faixa que já vem, enquanto a atual some. */
  private change?: ReturnType<typeof setTimeout>;
  private loud = false;
  private ducked = 1;
  /** A amostra de voz que a pausa pediu; `turn` diz se ainda é ela que toca. */
  private sampled = -1;
  /** A gravação da amostra não veio: nada de pedir outra a cada passo do dedo. */
  private sampleless = false;
  /** O sininho pedido enquanto o som ainda destravava. */
  private owed = false;

  /** A fala que toca veio da viagem e já divide a vez com o voo. */
  private aside = false;
  /** Muda a cada fala pedida ou calada. */
  private turn = 0;
  /** O próximo miado. */
  private meow = 1;

  private thrust?: GainNode;
  private roar?: GainNode;
  /** A pessoa está segurando, mesmo que o som ainda esteja travado. */
  private holding = false;
  private humAt = 0;

  constructor(private volumes: Volumes) {
    super();
    // Só entra quando a faixa começa mesmo a tocar: a rede pode demorar.
    this.deck.onplaying = () => this.mix(0.5);
    this.deck.onerror = () => (this.loaded = null);
    // No fim, a mesma faixa recomeça.
    this.deck.onended = () => setTimeout(() => this.cue(), 100);
    document.addEventListener('visibilitychange', () => {
      // Parar e retomar o contexto também conserta o iPhone, que às vezes volta mudo.
      if (document.hidden) this.pause();
      else if (this.graph) this.unlock();
    });
  }

  /** Só os efeitos gravados, que somam 55 KB. Música e vozes vêm quando são pedidas. */
  async load(): Promise<void> {
    await Promise.all(
      (['impulso', 'batida', 'explosao'] as const).map(async (name) => {
        try {
          const file = await fetch(`${AUDIO}efeito/${name}.mp3`);
          // Decodifica antes do primeiro toque, sem precisar do contexto que só o gesto libera.
          const buffer = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await file.arrayBuffer());
          this.samples.set(name, buffer);
          if (name === 'impulso') this.samples.set('ronco', endless(buffer, 0.08, 0.42));
        } catch {
          // Sem o arquivo ou sem suporte, o jogo segue sem esse som.
        }
      }),
    );
  }

  /** Precisa ser chamado dentro de um gesto da pessoa (regra do iPhone). Chamar de novo não custa nada. */
  unlock(): void {
    if (this.muted) return;
    try {
      this.graph ??= this.open();
      // O iPhone libera cada elemento de áudio num gesto, mesmo que ele só vá tocar depois.
      if (!this.freed) for (const element of [this.deck, this.tape]) element.load();
      this.graph.ctx.resume().then(() => this.wake(), ignore);
    } catch {
      // Aparelho sem áudio.
    }
  }

  /** Devolve se agora está mudo. */
  toggle(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(KEY, this.muted ? 'mudo' : 'ligado');
    } catch {
      // Sem armazenamento, a escolha vale só até fechar a página.
    }
    if (this.muted) {
      this.hush();
      // Some antes de parar: cortar no meio da onda faz um estalo.
      if (this.graph) glide(this.graph, this.graph.out.gain, 0, 0.01);
      setTimeout(() => this.muted && this.pause(), 60);
    } else this.unlock();
    return this.muted;
  }

  /**
   * Pede a música de um mundo, ou silêncio. Num voo ela entra baixa e sobe com os primeiros pontos;
   * com `loud`, já entra no volume cheio.
   */
  song(world: WorldId | null, loud = false): void {
    this.track = world;
    this.loud = loud;
    if (world) {
      this.world = world;
      this.tune = tuneOf(world);
      if (this.graph) glide(this.graph, this.graph.drone.frequency, this.tune.drone, 0.2);
    }
    this.cue();
  }

  /** Sobe a música que já toca ao volume cheio. */
  swell(): void {
    if (this.loud) return;
    this.loud = true;
    this.mix(0.35);
  }

  /**
   * A pessoa mudou um volume na pausa. Ela ouve na hora: a música já toca, e os outros dois dão uma amostra. A das
   * vozes toma o lugar das boas-vindas que vieram para o voo, que tocam mais baixo e enganariam.
   */
  adjust(volumes: Volumes, channel: Channel): void {
    this.volumes = volumes;
    this.level(0.03);
    this.mix(0.1);
    if (channel === 'efeitos') {
      if (this.live) this.tick();
      else this.owed = true;
    } else if (channel === 'vozes' && volumes.vozes && (!this.speaker.busy || this.aside) && !this.sampleless) void this.sampleVoice();
  }

  private async sampleVoice(): Promise<void> {
    const said = this.voice(SAMPLE, false);
    const turn = (this.sampled = this.turn);
    if (!(await said) && turn === this.turn && this.volumes.vozes) this.sampleless = true;
  }

  /** A pessoa saiu do volume das vozes: cala a amostra, se ainda for ela que toca. */
  settle(): void {
    this.sampleless = false;
    if (this.sampled === this.turn) this.hush();
  }

  /** Abaixa a música até esta fração do volume. Quem pede é a pausa, e nela a amostra de voz tem que estar à mão. */
  duck(level: number): void {
    this.ducked = level;
    this.mix(0.2);
    if (level < 1) void this.speaker.prepare(SAMPLE);
  }

  /**
   * Toca uma fala e resolve quando ela acaba, ou logo se não der para tocar. Calada ou trocada por outra,
   * também resolve: quem chamou confere se ainda é a vez dela. Devolve se ela foi ouvida até o fim. Com `ahead`, já
   * baixa a que vem depois dela na conversa.
   */
  async voice(id: VoiceId, ahead = true): Promise<boolean> {
    this.hush();
    const { turn } = this;
    // Logo depois do gesto o som ainda está destravando, e a fala anterior leva um instante para sumir.
    const waiting = () => turn === this.turn && !this.muted && !(this.live && this.tape.paused);
    for (let i = 0; i < 10 && waiting(); i++) await new Promise((next) => setTimeout(next, 50));
    const g = this.live;
    if (!g || turn !== this.turn) return false;

    glide(g, g.voice.gain, VOLUME.voice, 0.001);
    const said = this.speaker.play(id === 'miau' ? `miau-${this.meow}` : id);
    this.mix(0.12);
    if (ahead) this.foresee(id);
    const whole = await said;
    if (turn === this.turn) this.mix(0.4);
    return whole && this.volumes.vozes > 0;
  }

  /** Cala a fala atual. */
  hush(): void {
    this.turn++;
    this.aside = false;
    this.speaker.stop();
    this.mix(0.4);
    if (!this.graph || this.tape.paused) return;
    glide(this.graph, this.graph.voice.gain, 0, 0.01);
    setTimeout(() => this.tape.pause(), 50);
  }

  /** Um voo novo começou. */
  start(): void {
    this.loud = false;
    this.aside = this.speaker.busy;
    this.duck(1);
    const g = this.graph;
    if (!g) return;
    if (this.aside) glide(g, g.voice.gain, VOLUME.voice * ASIDE.voice, 0.3);
    // Recomeçar rápido não pode deixar a música abafada pela batida anterior.
    glide(g, g.crash.gain, 1, 0.1);
    glide(g, g.muffle.frequency, 20000, 0.1);
  }

  /** Ligou o motor: o arranque do original e, por baixo, o mesmo ronco sem fim. */
  press(): void {
    this.holding = true;
    const g = this.live;
    if (!g) return;
    this.cutThrust(0.02);
    this.thrust = this.sample('impulso', VOLUME.thrust * between(0.9, 1.05), between(0.97, 1.04));
    const buffer = this.samples.get('ronco');
    if (!this.roar && buffer) {
      this.roar = new GainNode(g.ctx, { gain: 0 });
      const source = new AudioBufferSourceNode(g.ctx, { buffer, loop: true });
      source.connect(this.roar).connect(g.effects);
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

  /** Motor e vento. O motor muda com a velocidade vertical. */
  update(vy: number, playing: boolean): void {
    const g = this.live;
    if (!g) return;
    const t = g.ctx.currentTime;
    // 20 ajustes por segundo bastam: o parâmetro desliza sozinho entre eles.
    if (t - this.humAt < 0.05) return;
    this.humAt = t;
    const push = Math.max(-1, Math.min(1, vy / 7));
    g.engine.gain.setTargetAtTime(playing ? VOLUME.engine * (1 + push * 0.3) : 0, t, 0.08);
    g.tone.frequency.setTargetAtTime(300 + push * 140, t, 0.06);
    g.drone.detune.setTargetAtTime(push * 160, t, 0.06);
    blow(g, this.world, playing);
  }

  override gate(score: number): void {
    super.gate(score);
    if (score >= RISE) this.rise();
  }

  override blast(): void {
    super.blast();
    this.rise();
  }

  /** Bateu. Com vida de sobra o voo segue; na última (`last`), a nave explode. */
  hit(last: boolean): void {
    const g = this.live;
    if (last) this.release();
    if (!g) return;
    if (last) this.explode();
    else this.sample('batida', VOLUME.hit, between(0.92, 1.02));
    this.crumble(false);
    // A música afunda com o baque e volta: depressa, se o voo segue.
    const back = last ? 1 : 0.35;
    glide(g, g.crash.gain, 0.45, 0.03);
    glide(g, g.muffle.frequency, 420, 0.03);
    glide(g, g.crash.gain, 1, 0.35, back);
    glide(g, g.muffle.frequency, 20000, 0.5, back);
  }

  /** As letras não competem com a fala gravada. */
  override type(): void {
    if (!this.talking) super.type();
  }

  /** Há uma fala, e ela se ouve. Com o volume das vozes no zero, ela corre calada: nada cede a vez a ela. */
  private get talking(): boolean {
    return this.speaker.busy && this.volumes.vozes > 0;
  }

  protected get live(): Graph | undefined {
    return !this.muted && this.graph?.ctx.state === 'running' ? this.graph : undefined;
  }

  /** O voo engrenou: a música sobe, e a voz do próximo mundo já pode vir. */
  private rise(): void {
    if (this.loud) return;
    this.swell();
    const next = WORLDS[order(this.world) + 1];
    if (next) void this.speaker.prepare(`bem-vindo-${next.id}`);
  }

  /** Na conversa, baixa o que vem depois desta fala: a próxima da NOVA-22 e outro miado, diferente do último. */
  private foresee(id: VoiceId): void {
    if (id.startsWith('bem-vindo')) return;
    const line = Number(id.slice('nova-'.length));
    if (id === 'miau') this.meow = ((this.meow + Math.floor(Math.random() * 2)) % MEOWS) + 1;
    else if (line < LINES) void this.speaker.prepare(`nova-${line + 1}`);
    void this.speaker.prepare(`miau-${this.meow}`);
  }

  /** Põe a faixa pedida para tocar. Entre duas faixas, a primeira some antes de a outra entrar. */
  private cue(): void {
    const { deck } = this;
    if (!this.live) return;
    this.mix(0.15);
    if (this.track && this.track === this.loaded) {
      clearTimeout(this.change);
      this.change = undefined;
      if (deck.paused) deck.play().catch(ignore);
    } else this.change ??= setTimeout(() => this.swap(), deck.paused ? 0 : 700);
  }

  private swap(): void {
    const { deck, track } = this;
    this.change = undefined;
    deck.pause();
    // Sem música pedida, a faixa fica parada onde está.
    if (!track || !this.live) return;
    this.loaded = track;
    deck.src = `${AUDIO}musica/${SONGS[track].file}.mp3`;
    deck.play().catch(ignore);
  }

  /** Passa os volumes da pessoa para o grafo. */
  private level(time: number): void {
    const g = this.graph;
    if (!g) return;
    for (const channel of Object.keys(CHANNELS) as Channel[]) glide(g, g.levels[channel].gain, gainOf(this.volumes[channel]), time);
  }

  /** Junta tudo que mexe no volume da música. */
  private mix(time: number): void {
    const g = this.graph;
    if (!g) return;
    const playing = this.track && this.track === this.loaded && !this.deck.paused;
    const level = VOLUME.music * (this.loud ? 1 : LOW) * this.ducked * (this.talking ? (this.aside ? ASIDE.music : UNDER) : 1);
    glide(g, g.music.gain, playing ? level : 0, time);
  }

  private open(): Graph {
    // No iPhone, 'ambient' respeita a chave de silencioso e não interrompe a música da pessoa.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'ambient';

    const graph = buildGraph(new AudioContext({ latencyHint: 'interactive' }));
    const { ctx } = graph;
    for (const channel of Object.keys(CHANNELS) as Channel[]) graph.levels[channel].gain.value = gainOf(this.volumes[channel]);
    graph.drone.frequency.value = this.tune.drone;
    ctx.createMediaElementSource(this.deck).connect(graph.music);
    ctx.createMediaElementSource(this.tape).connect(graph.voice);
    ctx.onstatechange = () => this.wake();
    return graph;
  }

  /** O som está correndo: retoma o que ficou parado. Chamar de novo não muda nada. */
  private wake(): void {
    const g = this.live;
    if (!g) return;
    this.freed = true;
    glide(g, g.out.gain, OUT, 0.02);
    this.cue();
    if (this.speaker.busy && this.tape.paused) this.tape.play().catch(ignore);
    // O som só destravou agora, com o motor já ligado: entra no meio do aperto.
    if (this.holding && !this.thrust) this.press();
    if (this.owed) this.tick();
    this.owed = false;
  }

  private pause(): void {
    this.deck.pause();
    this.tape.pause();
    this.graph?.ctx.suspend().catch(ignore);
  }

  private cutThrust(time: number): void {
    const g = this.graph;
    if (!g) return;
    if (this.thrust) glide(g, this.thrust.gain, 0, time);
    if (this.roar) glide(g, this.roar.gain, 0, time);
    this.thrust = undefined;
  }
}

const ignore = (): void => {};

function loadMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === 'mudo';
  } catch {
    return false;
  }
}
