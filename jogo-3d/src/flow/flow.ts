import { DIALOGUE } from '../data/dialogue';
import { LEVELS, type LevelId } from '../data/levels';
import { at, TALK } from '../data/talk';
import { type Channel, CHANNELS } from '../data/volumes';
import { order, type WorldId, worldOf, WORLDS } from '../data/worlds';
import type { SimEvent } from '../sim/types';
import { Nova, TYPING } from './nova';
import type { Action, FlowEvent, Option, OptionId, Save, Screen, ScreenId, State, VoiceId } from './types';

type ScreenOf<K extends ScreenId> = Extract<Screen, { id: K }>;

/** Tempos do fluxo, em segundos. */
export const TIME = {
  /** Mundo completo: o voo fica à vista por isto antes da viagem. */
  leaving: 4,
  /** A viagem dura no mínimo isto e a voz de boas-vindas. */
  travel: 3,
  /** Viagem sem voz (som desligado, arquivo que não tocou): dá para ler a chegada. A voz mais longa dura uns 8. */
  silent: 9,
  /** Volta ao mesmo mundo depois de perder. */
  again: 1,
  /** Depois disto, a pessoa pode adiantar a saída e a viagem. */
  skip: 1,
  /** O toque que ainda era do voo não vale na tela que acabou de abrir. */
  guard: { over: 1, victory: 2 },
} as const;

/** Quanto cada seta muda o volume. */
const STEP = 0.1;

const LEVEL_IDS = Object.keys(LEVELS) as LevelId[];

/** O mundo em que a próxima partida começa. */
const startOf = ({ level, last }: Save): WorldId => (LEVELS[level].saves ? last : 'terra');

/** A gravação de uma fala da conversa. As da NOVA-22 são numeradas na ordem em que ela fala. */
const voiceOf = (line: number): VoiceId =>
  DIALOGUE[line].who === 'violet' ? 'miau' : `nova-${DIALOGUE.slice(0, line + 1).filter(({ who }) => who === 'nova').length}`;

/**
 * O jogo inteiro menos o voo: telas, conversa, viagens, vidas e progresso. Não conhece desenho, som nem
 * relógio. Recebe o que aconteceu, muda `state` e deixa em `events` o que o resto do jogo tem que fazer; quem
 * chama esvazia a fila.
 */
export class Flow {
  readonly state: State;
  readonly events: FlowEvent[] = [];
  private readonly nova: Nova;
  /** Segundos desde que a tela abriu. Antes de `guard`, ela não aceita seguir. */
  private clock = 0;
  private guard = 0;
  /** O mundo em cena e o último pedido em segundo plano, que pode ainda não ter chegado. */
  private stage: WorldId | null = null;
  private wanted: WorldId | null = null;
  private arrived = false;
  /** A música que toca agora. */
  private playing: WorldId | null = null;
  /** A conversa foi aberta pelo menu: no fim, volta para lá. */
  private demo = false;
  /** A viagem acaba sozinha neste tempo. */
  private until = 0;
  private lives = 0;
  private score = 0;
  /** O recorde deste mundo quando a partida começou. */
  private record = 0;

  /** `touch`: a pessoa joga no toque, sem teclado. `muted`: o som está desligado. */
  constructor(
    save: Save,
    random: () => number = Math.random,
    private readonly touch: () => boolean = () => false,
    private readonly muted: () => boolean = () => false,
  ) {
    const nova = (this.nova = new Nova(random));
    this.state = { screen: { id: 'opening' }, world: startOf(save), get nova() { return nova.message; }, save };
  }

  /** Missão nova, com as vidas do nível. A primeira de todas, na Terra, abre com a conversa. */
  mission(from: WorldId): void {
    this.lives = this.level.lives;
    if (from === 'terra' && !this.state.save.met) this.dialogue(false);
    else this.travel(from);
  }

  /** Um pedido da pessoa. O que não faz sentido na tela atual não muda nada. */
  send(action: Action): void {
    switch (action.type) {
      case 'up': return this.move(-1);
      case 'down': return this.move(1);
      case 'left': return this.nudge(-STEP);
      case 'right': return this.nudge(STEP);
      case 'volume': return this.setVolume(action.channel, action.value);
      case 'control': return this.switchControl();
      case 'sound': this.events.push({ type: 'sound' }); return;
    }
    if (this.clock < this.guard) return;
    switch (action.type) {
      case 'confirm': return this.confirm();
      case 'back': return this.back();
      case 'choose': return this.choose(action.index);
    }
  }

  /** O que aconteceu na simulação. Fora da partida não vale nada. */
  sim(event: SimEvent): void {
    if (this.state.screen.id !== 'flight') return;
    switch (event.type) {
      case 'gate': return this.point(event.score);
      case 'blast':
        this.nova.say(TALK.blast);
        return this.point(event.score);
      case 'hit':
        this.lives = event.lives;
        return event.lives ? this.nova.now(TALK.hit(event.lives)) : this.over();
      case 'shield':
        if (!event.on) this.nova.say(TALK.shield);
        return;
      case 'item': {
        const last = this.lives === 1;
        this.lives = event.lives;
        if (event.item.kind === 'dados') this.nova.give(this.state.world);
        else if (event.item.kind === 'arma') this.nova.say(TALK.weapon(this.touch()));
        // Com mais uma vida, o aviso de última vida que ainda estiver no balão já não vale.
        else this.nova[last ? 'now' : 'say'](event.full ? TALK.full : TALK.life);
        return;
      }
      case 'weapon':
        if (!event.on) this.nova.say(TALK.unarmed);
        return;
      case 'goal': return this.goal();
    }
  }

  /** Um mundo pedido com `preload` ficou pronto. */
  loaded(world: WorldId): void {
    if (world !== this.wanted) return;
    this.arrived = true;
    const { screen } = this.state;
    if (screen.id === 'travel') screen.ready = this.has(screen.to);
  }

  /** A voz pedida foi ouvida até o fim, e a viagem já pode acabar. Se ela falhou, foi calada ou está no zero, fica o tempo de ler. */
  spoken(): void {
    if (this.state.screen.id !== 'travel') return;
    this.until = Math.min(this.until, Math.max(TIME.travel, this.clock));
  }

  /** A faixa tocou até o fim. No Player de Música vem a seguinte, e depois da última a primeira. */
  played(): void {
    const { screen } = this.state;
    if (screen.id !== 'music' || !screen.playing) return;
    const { unlocked } = screen;
    this.playing = null;
    this.song((screen.playing = unlocked[(unlocked.indexOf(screen.playing) + 1) % unlocked.length]));
  }

  /** O tempo passou. Na pausa ele não passa. */
  tick(dt: number): void {
    const { screen } = this.state;
    if (screen.id === 'flight' && screen.paused) return;
    this.clock += dt;
    this.nova.tick(dt);
    switch (screen.id) {
      case 'dialogue':
        screen.typed = Math.max(screen.typed, Math.min(DIALOGUE[screen.line].text.length, Math.floor(this.clock * TYPING)));
        return;
      case 'leaving':
        screen.time = this.clock;
        if (this.clock >= TIME.leaving) this.travel(screen.to);
        return;
      case 'travel':
        screen.time = this.clock;
        if (screen.ready && this.clock >= this.until) this.launch(screen);
        return;
      case 'victory':
        screen.time = this.clock;
    }
  }

  private show(screen: Screen, guard = 0): void {
    this.state.screen = screen;
    this.clock = 0;
    this.guard = guard;
  }

  /** O cursor desta tela e quantos itens a lista dele tem. */
  private list(): [{ cursor: number }, number] | null {
    const { screen } = this.state;
    switch (screen.id) {
      case 'menu': return [screen, screen.options.length];
      case 'level': return [screen, LEVEL_IDS.length];
      case 'music': return [screen, screen.unlocked.length];
      case 'flight': return screen.paused && [screen.paused, screen.paused.options.length];
      default: return null;
    }
  }

  /** O cursor anda e dá a volta. */
  private move(step: 1 | -1): void {
    const list = this.list();
    if (!list) return;
    const [at, size] = list;
    at.cursor = (at.cursor + step + size) % size;
  }

  private choose(index: number): void {
    const list = this.list();
    if (!list || !Number.isInteger(index) || index < 0 || index >= list[1]) return;
    list[0].cursor = index;
    this.confirm();
  }

  private confirm(): void {
    const { screen } = this.state;
    switch (screen.id) {
      case 'opening': return this.menu();
      case 'menu': return this.pick(screen.options[screen.cursor].id);
      case 'level': return this.setLevel(LEVEL_IDS[screen.cursor]);
      case 'music': {
        const track = screen.unlocked[screen.cursor];
        return this.song((screen.playing = track === screen.playing ? null : track));
      }
      case 'credits': return this.menu(screen.id);
      case 'dialogue': return this.nextLine(screen);
      case 'flight':
        if (screen.paused) this.pick(screen.paused.options[screen.paused.cursor].id);
        return;
      case 'leaving': return this.travel(screen.to);
      case 'travel':
        this.events.push({ type: 'hush' });
        if (screen.ready) return this.launch(screen);
        // O pedido fica: a partida começa assim que o mundo chegar.
        this.until = 0;
        return;
      case 'over':
        if (!screen.retry) return this.mission('terra');
        this.lives = this.level.lives;
        return this.travel(this.state.world, true);
      case 'victory': return this.menu();
    }
  }

  private back(): void {
    const { screen } = this.state;
    switch (screen.id) {
      case 'menu': return this.quit();
      case 'level':
      case 'music':
      case 'credits': return this.menu(screen.id);
      case 'dialogue': return this.endDialogue();
      case 'flight':
        screen.paused = screen.paused ? null : this.pause();
        return;
      case 'leaving': return this.confirm();
      case 'travel':
        if (screen.ready) return this.confirm();
        // O mundo não chega. Do menu, a pessoa pode tentar de novo.
        if (this.clock < TIME.travel) return;
        this.wanted = null;
        this.events.push({ type: 'hush' });
        return this.menu();
      case 'over':
      case 'victory': return this.menu();
    }
  }

  private pick(option: OptionId): void {
    const { screen, save } = this.state;
    switch (option) {
      case 'play': return this.mission(startOf(save));
      case 'restart': return this.mission('terra');
      case 'level': return this.show({ id: 'level', cursor: LEVEL_IDS.indexOf(save.level) });
      case 'music':
        this.song(null);
        return this.show({ id: 'music', cursor: 0, unlocked: WORLDS.slice(0, order(save.furthest) + 1).map((w) => w.id), playing: null });
      case 'dialogue': return this.dialogue(true);
      case 'credits': return this.show({ id: 'credits' });
      case 'quit': return this.quit();
      case 'resume':
        if (screen.id === 'flight') screen.paused = null;
        return;
      case 'control': return this.switchControl();
      case 'menu': return this.menu();
    }
  }

  private get level() {
    return LEVELS[this.state.save.level];
  }

  /** O menu, com o cursor na opção de onde a pessoa volta. Continua a música que toca ou começa a da partida. */
  private menu(from?: OptionId): void {
    const world = (this.state.world = startOf(this.state.save));
    const options: Option[] = [
      { id: 'play', label: world === 'terra' ? 'Jogar' : `Continuar ${at(worldOf(world))}` },
      { id: 'level', label: 'Dificuldade', value: this.level.name },
      { id: 'music', label: 'Player de Música' },
      { id: 'dialogue', label: 'Diálogo' },
      { id: 'credits', label: 'Créditos' },
      { id: 'quit', label: 'Sair' },
    ];
    if (world !== 'terra') options.splice(1, 0, { id: 'restart', label: 'Nova missão' });
    this.nova.scene(null);
    this.show({ id: 'menu', options, cursor: Math.max(0, options.findIndex((o) => o.id === from)) });
    this.want(world);
    this.song(this.playing ?? world);
  }

  private quit(): void {
    this.nova.scene(null);
    this.song(null);
    this.show({ id: 'opening' });
  }

  /** As opções da pausa. Os valores são lidos na hora, porque mudam com ela aberta. */
  private pause(): { cursor: number; options: readonly Option[] } {
    const { state } = this;
    const volumes = (Object.keys(CHANNELS) as Channel[]).map((id): Option => ({ id, label: CHANNELS[id], get level() { return state.save.volumes[id]; } }));
    return {
      cursor: 0,
      options: [
        { id: 'resume', label: 'Continuar' },
        { id: 'control', label: 'Modo de controle', get value() { return state.save.control === 'segurar' ? 'Segurar' : 'Toque'; } },
        ...volumes,
        { id: 'menu', label: 'Voltar ao menu' },
      ],
    };
  }

  /** A seta vale para o volume em que o cursor está. */
  private nudge(by: number): void {
    const { screen } = this.state;
    const option = screen.id === 'flight' && screen.paused?.options[screen.paused.cursor];
    if (option && option.level !== undefined) this.setVolume(option.id as Channel, option.level + by);
  }

  /** Só na pausa, onde os volumes aparecem. O cursor vai para o que a pessoa mexeu, e pedir volume com o som desligado o liga. */
  private setVolume(channel: Channel, value: number): void {
    const { screen, save } = this.state;
    if (screen.id !== 'flight' || !screen.paused || !Number.isFinite(value)) return;
    screen.paused.cursor = screen.paused.options.findIndex((o) => o.id === channel);
    const volume = Math.round(Math.max(0, Math.min(1, value)) * 100) / 100;
    const wake = volume > 0 && this.muted();
    if (volume !== save.volumes[channel]) this.keep({ volumes: { ...save.volumes, [channel]: volume } });
    else if (!wake) return;
    if (wake) this.events.push({ type: 'sound' });
    this.events.push({ type: 'volume', channel });
  }

  private setLevel(level: LevelId): void {
    if (level !== this.state.save.level) this.keep({ level });
    this.menu('level');
  }

  /** Segurar ou toque. Vale no menu e no voo, também na pausa, que já mostra o modo atual. */
  private switchControl(): void {
    const { screen, save } = this.state;
    if (screen.id !== 'menu' && screen.id !== 'flight') return;
    const control = save.control === 'segurar' ? 'toque' : 'segurar';
    this.keep({ control });
    this.events.push({ type: 'control', control });
    if (screen.id === 'menu' || !screen.paused) this.nova.now(TALK.control(control));
  }

  private keep(change: Partial<Save>): void {
    const save = (this.state.save = { ...this.state.save, ...change });
    this.events.push({ type: 'save', save });
  }

  private song(world: WorldId | null): void {
    if (world === this.playing) return;
    this.playing = world;
    this.events.push({ type: 'song', world });
  }

  private want(world: WorldId): void {
    if (world === this.stage || world === this.wanted) return;
    this.wanted = world;
    this.arrived = false;
    this.events.push({ type: 'preload', world });
  }

  private has(world: WorldId): boolean {
    return world === this.stage || (world === this.wanted && this.arrived);
  }

  private dialogue(demo: boolean): void {
    this.demo = demo;
    this.nova.scene(null);
    this.song(null);
    this.line(0);
  }

  /** A última fala já traz a música da Terra, para onde a missão vai. Aberta pelo menu, quem traz a música é ele, na volta. */
  private line(line: number): void {
    this.show({ id: 'dialogue', line, typed: 0 });
    this.events.push({ type: 'voice', voice: voiceOf(line) });
    if (line === DIALOGUE.length - 1 && !this.demo) this.song('terra');
  }

  private nextLine(screen: ScreenOf<'dialogue'>): void {
    const { length } = DIALOGUE[screen.line].text;
    if (screen.typed < length) {
      screen.typed = length;
      return;
    }
    if (screen.line === DIALOGUE.length - 1) return this.endDialogue();
    this.events.push({ type: 'hush' });
    this.line(screen.line + 1);
  }

  private endDialogue(): void {
    this.events.push({ type: 'hush' });
    if (!this.state.save.met) this.keep({ met: true });
    if (this.demo) this.menu('dialogue');
    else this.travel('terra');
  }

  /** A viagem na cabine. `again`: volta curta e sem voz ao mundo em que a pessoa perdeu. */
  private travel(to: WorldId, again = false): void {
    this.state.world = to;
    this.want(to);
    this.until = again ? TIME.again : TIME.silent;
    this.nova.scene(again ? TALK.again(worldOf(to)) : TALK.travel(worldOf(to)));
    this.song(again || to === this.playing ? to : null);
    if (!again) this.events.push({ type: 'voice', voice: `bem-vindo-${to}` });
    this.show({ id: 'travel', to, time: 0, ready: this.has(to), again }, TIME.skip);
  }

  private launch({ to, again }: ScreenOf<'travel'>): void {
    this.stage = to;
    this.score = 0;
    this.record = this.state.save.best[to] ?? 0;
    this.events.push({ type: 'launch', world: to, lives: this.lives });
    this.song(to);
    if (!again) this.nova.scene(TALK.gravity(worldOf(to)));
    this.show({ id: 'flight', paused: null });
  }

  /** O recorde do mundo é guardado a cada ponto: a pessoa pode fechar a página no meio do voo. */
  private point(score: number): void {
    const { save, world } = this.state;
    this.score = score;
    if (score > (save.best[world] ?? 0)) this.keep({ best: { ...save.best, [world]: score } });
  }

  /** Os pontos do mundo chegaram: o seguinte já fica guardado, e a nave parte para lá. Em Netuno, a vitória. */
  private goal(): void {
    const { save, world } = this.state;
    const next = WORLDS[order(world) + 1];
    if (!next) return this.victory();
    this.keep({ furthest: order(next.id) > order(save.furthest) ? next.id : save.furthest, last: this.level.saves ? next.id : save.last });
    this.want(next.id);
    this.nova.scene(TALK.goal(next));
    this.show({ id: 'leaving', to: next.id, time: 0 }, TIME.skip);
  }

  private over(): void {
    const { save, world } = this.state;
    const retry = this.level.saves;
    this.nova.scene(TALK.over);
    this.song(null);
    this.show({ id: 'over', score: this.score, best: save.best[world] ?? 0, isNew: this.score > this.record, retry }, TIME.guard.over);
    if (!retry) this.want('terra');
  }

  /** Fim da viagem: a próxima missão começa de novo na Terra. */
  private victory(): void {
    this.nova.scene(TALK.victory);
    this.show({ id: 'victory', time: 0 }, TIME.guard.victory);
    if (this.level.saves) this.keep({ last: 'terra' });
  }
}
