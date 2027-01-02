import { beforeEach, describe, expect, test } from 'bun:test';
import { DIALOGUE } from '../src/data/dialogue';
import { FACTS } from '../src/data/facts';
import { LEVELS, type LevelId } from '../src/data/levels';
import { TALK } from '../src/data/talk';
import { order, type WorldId, worldOf, WORLDS } from '../src/data/worlds';
import { Flow } from '../src/flow/flow';
import { loadSave, storeSave } from '../src/flow/save';
import type { Action, FlowEvent, OptionId, Save, Screen, ScreenId, State, VoiceId } from '../src/flow/types';
import { rng } from '../src/sim/rng';
import type { Item, SimEvent } from '../src/sim/types';

type ScreenOf<K extends ScreenId> = Extract<Screen, { id: K }>;
const FRAME = 1 / 60;
const LEVEL_IDS = Object.keys(LEVELS) as LevelId[];

/** O que fica no aparelho entre uma visita e outra. */
let disk: Record<string, string> = {};
beforeEach(() => {
  disk = {};
  globalThis.localStorage = { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => void (disk[k] = v) } as Storage;
});
const save = (change: Partial<Save>) => storeSave({ ...loadSave(), met: true, ...change });

/** Um estado que a interface consegue desenhar. */
function inspect({ screen, world, nova, save }: State): void {
  const fail = (why: string) => {
    throw new Error(`${why}: ${JSON.stringify(screen)}`);
  };
  const inside = (i: number, size: number) => Number.isInteger(i) && i >= 0 && i < size;
  const between = (n: number, low: number, high: number) => n >= low && n <= high;
  if (order(world) < 0) fail('mundo que não existe');
  if (nova && !(Number.isInteger(nova.typed) && between(nova.typed, 0, nova.text.length) && nova.text)) fail('fala da NOVA-22 quebrada');
  if (order(save.last) > order(save.furthest)) fail('o mais distante ficou para trás');
  if (!Object.values(save.volumes).every((v) => between(v, 0, 1))) fail('volume fora da linha');
  switch (screen.id) {
    case 'menu':
      if (!inside(screen.cursor, screen.options.length)) fail('cursor fora do menu');
      if (new Set(screen.options.map((o) => o.id)).size !== screen.options.length) fail('opção repetida');
      break;
    case 'level':
      if (!inside(screen.cursor, 3)) fail('cursor fora dos níveis');
      break;
    case 'music':
      if (!inside(screen.cursor, screen.unlocked.length)) fail('cursor fora das faixas');
      if (screen.unlocked.length !== order(save.furthest) + 1) fail('faixas erradas');
      if (screen.playing && !screen.unlocked.includes(screen.playing)) fail('toca uma faixa bloqueada');
      break;
    case 'dialogue':
      if (!inside(screen.line, DIALOGUE.length) || !Number.isInteger(screen.typed) || !between(screen.typed, 0, DIALOGUE[screen.line].text.length)) fail('fala fora da conversa');
      break;
    case 'flight':
      if (screen.paused && !inside(screen.paused.cursor, screen.paused.options.length)) fail('cursor fora da pausa');
      break;
    case 'leaving':
      if (order(screen.to) !== order(world) + 1 || !between(screen.time, 0, 4)) fail('saída quebrada');
      if (order(save.furthest) < order(screen.to)) fail('mundo completo sem guardar o seguinte');
      break;
    case 'travel':
      if (screen.to !== world || screen.time < 0) fail('viagem quebrada');
      break;
    case 'over':
      if (!between(screen.score, 0, screen.best) || (screen.isNew && !screen.score) || screen.retry !== LEVELS[save.level].saves) fail('fim de jogo quebrado');
      break;
    case 'victory':
      if (world !== 'netuno' || screen.time < 0) fail('vitória fora de Netuno');
  }
}

interface Habits {
  /** Segundos para um mundo carregar; Infinity quando a rede caiu. */
  load?: number;
  /** Segundos de cada voz; zero com o som que não toca, Infinity se o aviso do fim se perdeu. */
  voice?: number;
  random?: () => number;
  touch?: boolean;
  muted?: () => boolean;
}

/** O resto do jogo, de mentira: guarda o progresso, carrega os mundos, toca as vozes e conta os pontos do voo. */
class Game {
  flow!: Flow;
  /** Todos os pedidos do fluxo, na ordem. */
  log: FlowEvent[] = [];
  song: WorldId | null = null;
  run = { world: 'terra' as WorldId, score: 0, lives: 0 };
  /** Tudo que a NOVA-22 disse no balão, na ordem. */
  said: string[] = [];
  private heard = 0;
  private now = 0;
  private stage: WorldId | null = null;
  /** O mundo que carrega em segundo plano. Cabe um só: o pedido novo joga fora o anterior. */
  private next: { world: WorldId; at: number; ready: boolean } | null = null;
  private voice: number | null = null;
  /** Segundos que restam do escudo. */
  private shield = 0;

  constructor(readonly habits: Habits = {}) {
    this.reload();
  }

  get state(): State {
    return this.flow.state;
  }

  /** Fecha a página e abre de novo. */
  reload(): void {
    const { random = rng(5), touch = false, muted } = this.habits;
    this.flow = new Flow(loadSave(), random, () => touch, muted);
    this.stage = this.next = this.voice = this.song = null;
    this.shield = 0;
    this.settle();
  }

  send(...actions: (Action | Exclude<Action['type'], 'choose' | 'volume'>)[]): this {
    for (const action of actions) {
      this.flow.send(typeof action === 'string' ? { type: action } : action);
      this.settle();
    }
    return this;
  }

  sim(event: SimEvent): void {
    this.flow.sim(event);
    this.settle();
  }

  /** O tempo passa, quadro a quadro. */
  wait(seconds: number): this {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) this.frame();
    return this;
  }

  /** Espera sem mexer em nada até chegar à tela, e diz quantos segundos levou. */
  waitFor(id: ScreenId, limit = 60): number {
    for (let t = 0; t < limit; t += FRAME) {
      if (this.state.screen.id === id) return t;
      this.frame();
    }
    throw new Error(`${limit} s e nada de ${id}: parou em ${this.state.screen.id}`);
  }

  on<K extends ScreenId>(id: K): ScreenOf<K> {
    expect(this.state.screen.id).toBe(id);
    return this.state.screen as ScreenOf<K>;
  }

  /** As opções do menu ou da pausa. */
  get options() {
    const { screen } = this.state;
    if (screen.id === 'menu') return screen.options;
    if (screen.id === 'flight' && screen.paused) return screen.paused.options;
    throw new Error(`${screen.id} não tem opções`);
  }

  pick(id: OptionId): this {
    return this.send({ type: 'choose', index: this.options.findIndex((o) => o.id === id) });
  }

  /** Do começo até a nave parada no ar, pulando conversa e viagem. */
  play(option: 'play' | 'restart' = 'play'): this {
    if (this.state.screen.id === 'opening') this.send('confirm');
    this.pick(option);
    if (this.state.screen.id === 'dialogue') this.send('back');
    this.waitFor('flight');
    return this;
  }

  /** Passa um portal, ou acerta um tiro. */
  point(kind: 'gate' | 'blast' = 'gate'): this {
    this.run.score += kind === 'gate' ? 1 : 2;
    const { score } = this.run;
    this.sim(kind === 'gate' ? { type: 'gate', score } : { type: 'blast', gate: 1, shot: { id: 1, z: 0, y: 0 }, score });
    if (score >= worldOf(this.run.world).goal) this.sim({ type: 'goal' });
    return this;
  }

  points(count: number): this {
    for (let i = 0; i < count; i++) this.point();
    return this;
  }

  toGoal(): this {
    while (this.state.screen.id === 'flight') this.point();
    return this;
  }

  hit(): this {
    this.sim({ type: 'hit', what: 'top', gate: 1, lives: --this.run.lives });
    if (!this.run.lives) return this;
    this.shield = 1.5;
    this.sim({ type: 'shield', on: true });
    return this;
  }

  /** Bate até perder todas as vidas. */
  die(): ScreenOf<'over'> {
    while (this.state.screen.id === 'flight') this.hit();
    return this.on('over');
  }

  take(kind: Item['kind'], full = false): this {
    if (kind === 'vida' && !full) this.run.lives++;
    this.sim({ type: 'item', item: { id: 1, kind, z: 0, y: 0, taken: true }, lives: this.run.lives, full });
    if (kind === 'arma') this.sim({ type: 'weapon', on: true });
    return this;
  }

  /** O que foi pedido desde a última vez. */
  news(): FlowEvent[] {
    return this.log.splice(0);
  }

  private frame(): void {
    this.now += FRAME;
    if (this.next && !this.next.ready && this.now >= this.next.at) {
      this.next.ready = true;
      this.flow.loaded(this.next.world);
    }
    const { screen } = this.state;
    const flying = screen.id === 'leaving' || (screen.id === 'flight' && !screen.paused);
    if (flying && this.shield > 0 && (this.shield -= FRAME) <= 0) this.sim({ type: 'shield', on: false });
    if (this.voice !== null && this.now >= this.voice) {
      this.voice = null;
      this.flow.spoken();
    }
    this.flow.tick(FRAME);
    this.settle();
  }

  private settle(): void {
    const { events } = this.flow;
    const { load = 0.5, voice = 6 } = this.habits;
    for (const e of events) {
      this.log.push(e);
      switch (e.type) {
        case 'preload':
          this.next = { world: e.world, at: this.now + load, ready: false };
          break;
        case 'launch':
          if (!(e.lives > 0 && e.lives <= LEVELS[this.state.save.level].maxLives)) throw new Error(`partida com ${e.lives} vidas`);
          if (e.world !== this.stage) {
            if (e.world !== this.next?.world || !this.next.ready) throw new Error(`partida em ${e.world}, que não carregou`);
            this.stage = e.world;
            this.next = null;
          }
          this.run = { world: e.world, score: 0, lives: e.lives };
          this.shield = 0;
          break;
        case 'song':
          if (e.world === this.song) throw new Error('pediu a música que já toca');
          this.song = e.world;
          break;
        case 'voice':
          this.voice = this.now + voice;
          break;
        case 'hush':
          this.voice = null;
          break;
        case 'save':
          storeSave(e.save);
      }
    }
    if (events.length > 12) throw new Error('pedidos demais de uma vez');
    events.length = 0;
    const { nova } = this.state;
    if (nova && nova.id !== this.heard) this.said.push(nova.text);
    this.heard = nova ? nova.id : 0;
    inspect(this.state);
  }
}

const voices = (log: FlowEvent[]): VoiceId[] => log.flatMap((e) => (e.type === 'voice' ? [e.voice] : []));
const launches = (log: FlowEvent[]) => log.flatMap((e) => (e.type === 'launch' ? [[e.world, e.lives]] : []));
const preloads = (log: FlowEvent[]) => log.flatMap((e) => (e.type === 'preload' ? [e.world] : []));
const saves = (log: FlowEvent[]) => log.filter((e) => e.type === 'save').length;

/** Quem já chegou a Vênus e vai continuar de Mercúrio. */
const START: Partial<Save> = { last: 'mercurio', furthest: 'venus', best: { mercurio: 3 } };
/** Cada momento do jogo de quem começa em `START`: o caminho até ele e o que mudou no que está guardado. */
const MOMENTS: [string, (game: Game) => unknown, Partial<Save>][] = [
  ['abertura', () => {}, {}],
  ['menu', (g) => g.send('confirm'), {}],
  ['dificuldade', (g) => g.send('confirm').pick('level'), {}],
  ['player de música', (g) => g.send('confirm').pick('music').send('confirm'), {}],
  ['créditos', (g) => g.send('confirm').pick('credits'), {}],
  ['conversa', (g) => g.send('confirm').pick('dialogue').send('confirm', 'confirm'), {}],
  ['viagem', (g) => g.send('confirm').pick('play').wait(1), {}],
  ['nave parada', (g) => g.play(), {}],
  ['meio do voo', (g) => g.play().points(5), { best: { mercurio: 5 } }],
  ['pausa', (g) => g.play().points(2).send('back').pick('control'), { control: 'toque' }],
  ['mundo completo', (g) => g.play().toGoal().wait(0.5), { last: 'venus', best: { mercurio: 7 } }],
  ['viagem seguinte', (g) => g.play().toGoal().wait(1.1).send('confirm'), { last: 'venus', best: { mercurio: 7 } }],
  ['fim de jogo', (g) => g.play().points(4).die(), { best: { mercurio: 4 } }],
  [
    'vitória',
    (g) => {
      save({ last: 'netuno', furthest: 'netuno' });
      g.reload();
      g.play().toGoal().on('victory');
    },
    { last: 'terra', furthest: 'netuno', best: { mercurio: 3, netuno: 14 } },
  ],
];

describe('primeira visita', () => {
  test('abertura, menu, conversa, viagem para a Terra e a nave parada no ar', () => {
    const game = new Game();
    game.on('opening');
    expect(game.news()).toEqual([]);

    game.send('confirm');
    expect(game.options.map((o) => o.label)).toEqual(['Jogar', 'Dificuldade', 'Player de Música', 'Diálogo', 'Créditos', 'Sair']);
    expect(game.options[1].value).toBe('Fácil');
    // O mundo da partida já vem vindo enquanto a pessoa lê o menu.
    expect(game.news()).toEqual([{ type: 'preload', world: 'terra' }, { type: 'song', world: 'terra' }]);

    game.send('confirm');
    game.on('dialogue');
    expect(game.song).toBeNull();
    while (game.state.screen.id === 'dialogue') game.wait(0.1).send('confirm');
    expect(game.on('travel')).toMatchObject({ to: 'terra', again: false });
    expect(game.state.save.met).toBe(true);
    // A música começa na última fala e segue pela viagem.
    expect(game.song).toBe('terra');

    game.waitFor('flight');
    expect(launches(game.news())).toEqual([['terra', 3]]);
    expect(game.state.nova!.text).toContain('Gravidade na Terra');
    expect(game.on('flight').paused).toBeNull();
  });

  test('da segunda partida em diante não há conversa', () => {
    const game = new Game();
    game.play().send('back').pick('menu').pick('play');
    game.on('travel');
    game.reload();
    game.send('confirm').pick('play');
    game.on('travel');
  });

  test('a primeira missão em qualquer nível abre com a conversa', () => {
    for (const level of LEVEL_IDS) {
      disk = {};
      const game = new Game();
      game.send('confirm').pick('level').send({ type: 'choose', index: LEVEL_IDS.indexOf(level) }).pick('play');
      game.on('dialogue');
    }
  });
});

describe('a viagem completa', () => {
  for (const level of LEVEL_IDS) {
    for (const patient of [true, false]) {
      test(`${level}, ${patient ? 'sem pular nada' : 'pulando tudo'}: da abertura à vitória`, () => {
        const game = new Game({ random: rng(patient ? 11 : 12) });
        game.send('confirm').pick('level').send({ type: 'choose', index: LEVEL_IDS.indexOf(level) });
        expect(game.state.save.level).toBe(level);
        expect(game.options[1]).toMatchObject({ id: 'level', value: LEVELS[level].name });
        game.pick('play');
        if (patient) while (game.state.screen.id === 'dialogue') game.wait(8).send('confirm');
        else game.send('back');

        let { lives } = LEVELS[level];
        for (const [i, world] of WORLDS.entries()) {
          expect(game.on('travel')).toMatchObject({ to: world.id, again: false });
          expect(voices(game.news()).at(-1)).toBe(`bem-vindo-${world.id}`);
          expect(game.state.nova!.text).toBe(TALK.travel(world).text);
          if (patient) expect(game.waitFor('flight')).toBeCloseTo(6, 1);
          else game.wait(1.1).send('confirm').on('flight');

          const news = game.news();
          // As vidas seguem com a pessoa de um mundo para o outro.
          expect(launches(news)).toEqual([[world.id, lives]]);
          // Nem quem pula a viagem cala a voz das boas-vindas.
          expect(news.some((e) => e.type === 'hush')).toBe(false);
          expect(game.song).toBe(world.id);
          expect(game.state.nova!.text).toBe(TALK.gravity(world).text);
          expect(game.state.save.furthest).toBe(world.id);
          expect(game.state.save.last).toBe(LEVELS[level].saves ? world.id : 'terra');

          if (level === 'facil' && lives < 5) {
            game.take('vida');
            lives++;
          }
          game.points(world.goal - 1).on('flight');
          expect(game.news().some((e) => e.type === 'preload')).toBe(false);
          game.point();
          expect(game.state.save.best[world.id]).toBe(world.goal);
          if (i === WORLDS.length - 1) break;

          const next = WORLDS[i + 1];
          expect(preloads(game.news())).toEqual([next.id]);
          expect(game.on('leaving')).toEqual({ id: 'leaving', to: next.id, time: 0 });
          expect(game.state.nova!.text).toBe(TALK.goal(next).text);
          // O mundo seguinte já é da pessoa, e a música deste vai até a viagem.
          expect(loadSave()).toMatchObject({ furthest: next.id, last: LEVELS[level].saves ? next.id : 'terra' });
          expect(game.song).toBe(world.id);
          if (patient) expect(game.waitFor('travel')).toBeCloseTo(4, 1);
          else game.wait(1.1).send('confirm');
          expect(game.song).toBeNull();
        }

        game.on('victory');
        expect(game.state.nova!.text).toContain('Missão completa');
        expect(game.song).toBe('netuno');
        expect(game.wait(2.5).on('victory').time).toBeCloseTo(2.5, 1);
        game.send('confirm');
        // Missão cumprida: a próxima começa da Terra, com tudo que já foi alcançado.
        expect(game.options[0].label).toBe('Jogar');
        expect(game.pick('music').on('music').unlocked).toHaveLength(9);
        expect(loadSave()).toMatchObject({ last: 'terra', furthest: 'netuno', level });
      });
    }
  }
});

describe('menu', () => {
  test('o cursor dá a volta nos dois sentidos', () => {
    const game = new Game();
    game.send('confirm');
    const { length } = game.options;
    expect(game.send('up').on('menu').cursor).toBe(length - 1);
    expect(game.send('down').on('menu').cursor).toBe(0);
    for (let i = 0; i < length; i++) game.send('down');
    expect(game.on('menu').cursor).toBe(0);
  });

  test('com progresso guardado dá para continuar ou começar de novo', () => {
    save({ last: 'marte', furthest: 'jupiter' });
    const game = new Game();
    game.send('confirm');
    expect(game.options.slice(0, 2).map((o) => o.label)).toEqual(['Continuar em Marte', 'Nova missão']);
    expect(game.state.world).toBe('marte');
    expect(preloads(game.news())).toEqual(['marte']);
    expect(game.play().run).toMatchObject({ world: 'marte', lives: 3 });

    game.send('back').pick('menu').play('restart');
    expect(game.run).toMatchObject({ world: 'terra', lives: 3 });
    // Começar de novo não apaga o que estava guardado até a pessoa conquistar outro mundo.
    expect(loadSave().last).toBe('marte');
    game.toGoal();
    expect(loadSave()).toMatchObject({ last: 'mercurio', furthest: 'jupiter' });
  });

  test('a Lua pede artigo', () => {
    save({ last: 'lua', furthest: 'lua' });
    expect(new Game().send('confirm').options[0].label).toBe('Continuar na Lua');
  });

  test('nível que não guarda progresso começa da Terra, e o do Fácil fica à espera', () => {
    save({ last: 'marte', furthest: 'marte' });
    const game = new Game();
    game.send('confirm').pick('level').send('down', 'confirm');
    expect(game.state.save.level).toBe('medio');
    expect(game.options.map((o) => o.id)).not.toContain('restart');
    expect(preloads(game.news())).toEqual(['marte', 'terra']);
    expect(game.play().run).toMatchObject({ world: 'terra', lives: 1 });
    game.toGoal();
    expect(loadSave()).toMatchObject({ last: 'marte', furthest: 'marte' });

    game.waitFor('flight');
    game.send('back').pick('menu').pick('level').send({ type: 'choose', index: 0 });
    expect(game.options[0].label).toBe('Continuar em Marte');
  });

  test('cada tela volta para o menu com o cursor onde estava', () => {
    const game = new Game();
    game.send('confirm');
    for (const id of ['level', 'music', 'dialogue', 'credits'] as const) {
      game.pick(id).on(id);
      game.send('back');
      expect(game.options[game.on('menu').cursor].id).toBe(id);
    }
    game.pick('credits').send('confirm').on('menu');
    game.pick('quit').on('opening');
    expect(game.song).toBeNull();
    game.send('confirm', 'back').on('opening');
    game.send('back').on('opening');
  });

  test('C troca o controle no menu, e escolher o nível atual não grava nada', () => {
    const game = new Game();
    game.send('confirm');
    game.news();
    game.send('control');
    expect(game.news()).toEqual([expect.objectContaining({ type: 'save' }), { type: 'control', control: 'toque' }]);
    expect(loadSave().control).toBe('toque');
    expect(game.state.nova!.text).toBe('Modo de controle: Toque');
    // A fala é do menu: não segue para as outras telas.
    expect(game.pick('dialogue').state.nova).toBeNull();
    expect(game.send('back', 'control').pick('quit').state.nova).toBeNull();
    game.send('confirm').news();
    game.pick('level').send('confirm');
    expect(saves(game.news())).toBe(0);
  });

  test('dá para abrir direto num mundo, em qualquer nível', () => {
    save({ level: 'dificil' });
    const game = new Game();
    game.flow.mission('jupiter');
    game.waitFor('flight');
    expect(game.run).toEqual({ world: 'jupiter', score: 0, lives: 1 });
  });
});

describe('teclas soltas', () => {
  for (const [name, go] of MOMENTS) {
    test(`${name}: M é do som, C só vale no menu e no voo, e W não é do fluxo`, () => {
      save(START);
      const game = new Game();
      go(game);
      const { screen } = game.state;
      game.news();
      expect(game.send('sound').news()).toEqual([{ type: 'sound' }]);
      expect(game.send('control').news().map((e) => e.type)).toEqual(screen.id === 'menu' || screen.id === 'flight' ? ['save', 'control'] : []);
      expect(game.send('fire').news()).toEqual([]);
      expect(game.state.screen).toBe(screen);
    });
  }
});

describe('conversa', () => {
  test('letra por letra; confirmar completa a fala e, de novo, avança', () => {
    const game = new Game();
    game.send('confirm').pick('dialogue');
    game.wait(1);
    expect(game.on('dialogue')).toMatchObject({ line: 0, typed: 30 });
    expect(game.send('confirm').on('dialogue')).toMatchObject({ line: 0, typed: DIALOGUE[0].text.length });
    expect(game.wait(1).on('dialogue').typed).toBe(DIALOGUE[0].text.length);
    expect(game.send('confirm').on('dialogue')).toMatchObject({ line: 1, typed: 0 });
    // Sem ninguém mexer, a fala completa e espera.
    expect(game.wait(20).on('dialogue')).toMatchObject({ line: 1, typed: DIALOGUE[1].text.length });
  });

  test('cada fala da NOVA-22 pede a sua gravação, e as da Violet, um miado', () => {
    const game = new Game();
    game.send('confirm').pick('dialogue');
    const asked: VoiceId[][] = [];
    while (game.state.screen.id === 'dialogue') {
      asked.push(voices(game.news()));
      game.send('confirm', 'confirm');
    }
    let spoken = 0;
    expect(asked).toEqual(DIALOGUE.map(({ who }) => [who === 'violet' ? 'miau' : `nova-${++spoken}`]));
    // Aberta pelo menu, acaba no menu.
    expect(game.options[game.on('menu').cursor].id).toBe('dialogue');
  });

  test('avançar cala a voz que tocava, e a música da Terra entra na última fala', () => {
    const game = new Game();
    game.send('confirm').pick('play');
    expect(game.song).toBeNull();
    for (let line = 1; line < DIALOGUE.length; line++) {
      game.news();
      game.send('confirm', 'confirm');
      expect(game.news()[0]).toEqual({ type: 'hush' });
      expect(game.on('dialogue').line).toBe(line);
      expect(game.song).toBe(line === DIALOGUE.length - 1 ? 'terra' : null);
    }
    // Também para quem abriu o jogo direto em Marte, sem conhecer a conversa, e agora começa do começo.
    save({ last: 'marte', furthest: 'marte', met: false });
    game.reload();
    game.send('confirm').pick('restart');
    for (let line = 1; line < DIALOGUE.length; line++) game.send('confirm', 'confirm');
    expect(game.song).toBe('terra');
  });

  test('aberta pelo menu, ela fica sem música até o fim, e o menu volta com a do mundo de quem joga', () => {
    save({ last: 'marte', furthest: 'marte' });
    const game = new Game();
    game.send('confirm').pick('dialogue');
    for (let line = 1; line < DIALOGUE.length; line++) expect(game.send('confirm', 'confirm').song).toBeNull();
    game.send('confirm', 'confirm').on('menu');
    expect(game.song).toBe('marte');
  });

  test('voltar pula tudo de uma vez', () => {
    const game = new Game();
    game.send('confirm').pick('play').send('confirm', 'confirm').news();
    game.send('back');
    expect(game.on('travel').to).toBe('terra');
    expect(game.news().map((e) => e.type)).toEqual(['hush', 'save', 'voice']);
    expect(loadSave().met).toBe(true);

    save({ met: false });
    game.reload();
    game.send('confirm').pick('dialogue').send('back').on('menu');
    // Quem já viu pelo menu não precisa ver de novo ao jogar.
    game.pick('play').on('travel');
  });
});

describe('viagem', () => {
  /** Segundos de viagem até o voo, sem ninguém mexer. */
  const trip = (habits: Habits, seconds = 0) => {
    save({ last: 'marte', furthest: 'marte' });
    const game = new Game(habits);
    game.send('confirm').wait(seconds).pick('play').on('travel');
    return game.waitFor('flight');
  };

  test('dura o tempo da voz, e nunca menos de 3 segundos', () => {
    expect(trip({ voice: 6.8 })).toBeCloseTo(6.8, 1);
    expect(trip({ voice: 1.5 })).toBeCloseTo(3, 1);
  });

  test('sem voz, dura o tempo de ler o texto de chegada', () => {
    expect(trip({ voice: Infinity })).toBeCloseTo(9, 1);
  });

  test('só chega quando o mundo carregou', () => {
    expect(trip({ load: 20 })).toBeCloseTo(20, 1);
    // O que carregou com o menu aberto já conta.
    expect(trip({ load: 20 }, 16)).toBeCloseTo(6, 1);
    // O aviso atrasado de um mundo que ninguém mais espera, não.
    const game = new Game({ load: 20 });
    game.send('confirm').pick('play').flow.loaded('netuno');
    expect(game.on('travel').ready).toBe(false);
  });

  test('a pessoa pode seguir depois de 1 segundo, se o mundo já está pronto, e a voz termina no voo', () => {
    save({});
    const game = new Game();
    game.send('confirm').wait(1).pick('play');
    expect(game.wait(0.9).send('confirm', 'back').on('travel').time).toBeCloseTo(0.9, 1);
    game.wait(0.2);
    game.news();
    game.send('confirm').on('flight');
    expect(game.news().map((e) => e.type)).toEqual(['launch']);

    const slow = new Game({ load: 5 });
    slow.send('confirm').pick('play').wait(2).send('confirm');
    expect(slow.on('travel').ready).toBe(false);
    // O toque de quem pediu cedo demais vale: a partida começa assim que o mundo chega.
    slow.wait(2.8).on('travel');
    slow.wait(0.3).on('flight');
  });

  test('voltar leva ao menu e cala a voz; no Fácil, a missão continua do mundo para onde a nave ia', () => {
    save({ last: 'marte', furthest: 'marte' });
    const game = new Game();
    game.play().toGoal().waitFor('travel');
    game.wait(1.1).news();
    game.send('back').on('menu');
    expect(game.news()).toEqual([{ type: 'hush' }, { type: 'song', world: 'jupiter' }]);
    expect([game.options[0].label, game.song]).toEqual(['Continuar em Júpiter', 'jupiter']);
    game.play().on('flight');
    expect(game.run.world).toBe('jupiter');
    // Da pausa também, e na última batida.
    game.news();
    game.send('back').pick('menu').on('menu');
    expect(game.news().map((e) => e.type)).toEqual(['hush']);
    game.play().die();
    expect(game.news().map((e) => e.type)).toContain('hush');
  });

  test('na volta curta depois do fim de jogo, desistir vale desde o começo; seguir, não', () => {
    save({});
    const game = new Game();
    game.play().die();
    game.wait(2).send('confirm', 'confirm');
    expect(game.on('travel').again).toBe(true);
    game.send('back').on('menu');
  });

  test('se o mundo não chega, dá para voltar ao menu e pedir de novo', () => {
    save({});
    const game = new Game({ load: Infinity });
    game.send('confirm').pick('play').wait(30).on('travel');
    game.news();
    game.send('back').on('menu');
    expect(game.news()).toEqual([{ type: 'hush' }, { type: 'preload', world: 'terra' }]);
    game.habits.load = 1;
    game.reload();
    game.play().on('flight');
  });

  test('o aviso da última fala da conversa não encurta a viagem', () => {
    const game = new Game({ voice: 6 });
    game.send('confirm').pick('play').send('back');
    expect(game.waitFor('flight')).toBeCloseTo(6, 1);
  });
});

describe('voo', () => {
  test('a NOVA-22 conta o que acontece', () => {
    save({});
    const game = new Game();
    game.play().wait(12);
    /** O que ela diz até calar. */
    const says = (act: () => unknown) => {
      game.said = [];
      act();
      expect(game.wait(15).state.nova).toBeNull();
      return game.said;
    };
    expect(says(() => game.take('vida'))).toEqual(['Vida extra adquirida!']);
    expect(says(() => game.take('vida', true))).toEqual(['Já está com o máximo de vidas!']);
    expect(says(() => game.take('arma'))).toEqual(['Sistemas defensivos ativados! Pressione W para usar.']);
    expect(says(() => game.point('blast'))).toEqual(['Obstáculo destruído!']);
    expect(says(() => game.sim({ type: 'weapon', on: false }))).toEqual(['Sistemas defensivos offline']);
    expect(FACTS.terra.facts).toContain(says(() => game.take('dados'))[0]);
    expect(says(() => game.send('control'))).toEqual(['Modo de controle: Toque']);
    expect(says(() => game.hit())).toEqual(['Integridade do casco comprometida!', 'Sistemas de escudo restaurados']);
    // Dos avisos que esperavam a vez, fica só o mais novo.
    expect(says(() => game.hit().wait(1).point('blast'))).toEqual(['Integridade do casco comprometida! Duas vidas restantes!', 'Sistemas de escudo restaurados']);
    expect(says(() => game.point())).toEqual([]);
  });

  test('o fim do escudo só é notícia para quem ainda pode bater', () => {
    save({});
    const game = new Game();
    const warned = () => game.said.filter((text) => text === TALK.shield.text).length;
    game.play().points(7).hit().wait(6);
    expect(warned()).toBe(1);
    // O escudo desta batida acaba com a Terra já completa.
    game.hit().toGoal().on('leaving');
    game.waitFor('flight');
    expect(game.wait(10).said).toContain(TALK.gravity(worldOf('mercurio')).text);
    expect(warned()).toBe(1);
    // As duas batidas seguem com a nave.
    expect(game.run.lives).toBe(1);
  });

  test('uma vida ganha durante o aviso de última vida o desmente na hora', () => {
    save({});
    const game = new Game();
    game.play().wait(12).hit().wait(8).hit().wait(0.5);
    expect(game.state.nova!.text).toContain('Última vida');
    expect(game.take('vida').state.nova!.text).toBe(TALK.life.text);
  });

  test('no toque, a fala da arma não cita tecla', () => {
    save({});
    const game = new Game({ touch: true });
    game.play().wait(12).take('arma').wait(0.1);
    expect(game.state.nova!.text).toBe(TALK.weapon(true).text);
  });

  test('o recorde do mundo é guardado a cada ponto que o supera, e só então', () => {
    save({ best: { terra: 2 } });
    const game = new Game();
    game.play().news();
    game.points(2).wait(30);
    expect(saves(game.news())).toBe(0);
    game.point();
    expect(saves(game.news())).toBe(1);
    expect(loadSave().best).toEqual({ terra: 3 });
    game.wait(30);
    expect(saves(game.news())).toBe(0);
  });
});

describe('pausa', () => {
  /** Um minuto parado não pode mudar nada do que a interface mostra. */
  const frozen = (game: Game) => {
    const before = JSON.stringify(game.state);
    game.news();
    game.wait(60);
    expect(JSON.stringify(game.state)).toBe(before);
    expect(game.news()).toEqual([]);
  };
  const resume = (game: Game) => {
    expect(game.pick('resume').on('flight').paused).toBeNull();
    game.send('back');
    expect(game.on('flight').paused).not.toBeNull();
    expect(game.send('back').on('flight').paused).toBeNull();
  };

  test('em qualquer momento do voo, e a partida continua de onde parou', () => {
    save({});
    const moments: ((game: Game) => void)[] = [
      // Parada no ar, antes do primeiro aperto.
      () => {},
      (game) => game.sim({ type: 'start' }),
      (game) => game.points(3),
      (game) => game.hit(),
      (game) => game.take('arma'),
      (game) => game.take('dados').wait(0.5),
    ];
    for (const act of moments) {
      const game = new Game();
      game.play();
      act(game);
      game.news();
      game.send('back');
      expect(game.options.map((o) => o.label)).toEqual(['Continuar', 'Modo de controle', 'Música', 'Efeitos', 'Vozes', 'Voltar ao menu']);
      frozen(game);
      resume(game);
      expect(launches(game.news())).toEqual([]);
      const { score } = game.run;
      game.point();
      expect(game.state.save.best.terra).toBeGreaterThanOrEqual(score + 1);
    }
  });

  test('o modo de controle muda sem fechar a pausa', () => {
    save({});
    const game = new Game();
    game.play().send('back');
    const value = (id: OptionId) => game.options.find((o) => o.id === id)!.value;
    expect(value('control')).toBe('Segurar');
    const { nova } = game.state;
    game.news();
    game.pick('control');
    expect(game.news()).toEqual([expect.objectContaining({ type: 'save' }), { type: 'control', control: 'toque' }]);
    expect(value('control')).toBe('Toque');
    // A pausa já mostra o modo: a NOVA-22 não repete.
    expect(game.state.nova).toBe(nova);
    expect(game.on('flight').paused!.cursor).toBe(1);
    expect(loadSave().control).toBe('toque');
  });

  test('cada volume muda com o dedo ou com as setas, fica guardado e não mexe nos outros', () => {
    save({});
    const game = new Game();
    game.play().send('back');
    const shown = () => Object.fromEntries(game.options.filter((o) => o.level !== undefined).map((o) => [o.id, o.level!]));
    expect(shown()).toEqual({ musica: 0.8, efeitos: 0.8, vozes: 0.8 });
    game.news();
    // O dedo escolhe o volume em que encosta, e passar da ponta da linha é ficar nela.
    game.send({ type: 'volume', channel: 'vozes', value: 0.333 });
    expect(game.news()).toEqual([expect.objectContaining({ type: 'save' }), { type: 'volume', channel: 'vozes' }]);
    expect(game.on('flight').paused!.cursor).toBe(4);
    game.send({ type: 'volume', channel: 'vozes', value: -0.2 }, { type: 'volume', channel: 'efeitos', value: 7 });
    expect(shown()).toEqual({ musica: 0.8, efeitos: 1, vozes: 0 });
    // As setas valem para o volume do cursor, param nas pontas e, paradas nelas, não pedem nada.
    game.send('up', 'left', 'left', 'left');
    expect(shown()).toEqual({ musica: 0.5, efeitos: 1, vozes: 0 });
    game.send('down').news();
    game.send('right');
    expect(game.news()).toEqual([]);
    expect(loadSave().volumes).toEqual({ musica: 0.5, efeitos: 1, vozes: 0 });
    game.reload();
    expect(game.state.save.volumes).toEqual({ musica: 0.5, efeitos: 1, vozes: 0 });
  });

  test('fora da pausa e fora de um volume, as setas para os lados e o dedo não mudam nada', () => {
    save({});
    const game = new Game();
    const touch = (): Game => game.send('left', 'right', { type: 'volume', channel: 'musica', value: 0.1 });
    touch().play();
    touch().send('back').news();
    game.send('left', 'right', { type: 'volume', channel: 'musica', value: NaN });
    expect(game.news()).toEqual([]);
    expect(game.on('flight').paused!.cursor).toBe(0);
    // Escolher um volume com espaço ou no nome dele só leva o cursor.
    game.pick('efeitos');
    expect(game.news()).toEqual([]);
    expect(game.on('flight').paused!.cursor).toBe(3);
    expect(game.state.save.volumes).toEqual({ musica: 0.8, efeitos: 0.8, vozes: 0.8 });
  });

  test('mexer num volume com o som desligado liga o som', () => {
    save({});
    let muted = true;
    const game = new Game({ muted: () => muted });
    game.play().send('back').news();
    game.send({ type: 'volume', channel: 'musica', value: 0.6 });
    expect(game.news()).toEqual([expect.objectContaining({ type: 'save' }), { type: 'sound' }, { type: 'volume', channel: 'musica' }]);
    // Pedir mais com a linha já cheia também liga; levar ao zero, não.
    game.send({ type: 'volume', channel: 'musica', value: 1 }).news();
    game.send('right');
    expect(game.news()).toEqual([{ type: 'sound' }, { type: 'volume', channel: 'musica' }]);
    game.send({ type: 'volume', channel: 'musica', value: 0 }, { type: 'volume', channel: 'musica', value: 0 });
    expect(game.news().map((e) => e.type)).toEqual(['save', 'volume']);
    muted = false;
    game.send({ type: 'volume', channel: 'musica', value: 0.7 });
    expect(game.news().map((e) => e.type)).toEqual(['save', 'volume']);
  });

  test('voltar ao menu abandona o voo e deixa a música tocando', () => {
    save({ last: 'venus', furthest: 'venus' });
    const game = new Game();
    game.play().points(3).send('back').pick('menu');
    expect(game.options[0].label).toBe('Continuar em Vênus');
    expect(game.song).toBe('venus');
    expect(game.state.nova).toBeNull();
    // O que sobrou da partida não conta mais.
    game.sim({ type: 'hit', what: 'ground', gate: null, lives: 0 });
    game.sim({ type: 'goal' });
    game.on('menu');
    game.news();
    game.play();
    expect(launches(game.news())).toEqual([['venus', 3]]);
  });

  test('só existe no voo', () => {
    const game = new Game();
    game.send('confirm').pick('play').send('back').wait(0.1).send('back');
    game.on('travel');
  });
});

describe('saída do mundo', () => {
  const leaving = (habits?: Habits) => {
    save({});
    const game = new Game(habits);
    game.play().toGoal().on('leaving');
    game.news();
    return game;
  };

  test('o voo segue à vista por 4 segundos, e a viagem começa sozinha', () => {
    const game = leaving();
    expect(game.wait(3.9).on('leaving')).toMatchObject({ to: 'mercurio', time: expect.closeTo(3.9, 1) });
    expect(game.state.world).toBe('terra');
    expect(game.wait(0.2).on('travel')).toMatchObject({ to: 'mercurio', ready: true, again: false });
  });

  test('a pessoa pode seguir depois de 1 segundo; quem ainda apertava o motor não pula nada', () => {
    for (const go of ['confirm', 'back'] as const) {
      const game = leaving();
      for (let i = 0; i < 9; i++) game.wait(0.1).send('confirm', 'back', { type: 'choose', index: 0 });
      game.on('leaving');
      game.wait(0.2).send(go).on('travel');
      // O mesmo toque, ou o seguinte, também não pula a viagem.
      game.send(go).wait(0.8).send(go).on('travel');
    }
  });

  test('nada que ainda venha da partida muda alguma coisa', () => {
    const game = leaving();
    const before = JSON.stringify(game.state);
    for (const event of [
      { type: 'press' },
      { type: 'gate', score: 10 },
      { type: 'blast', gate: 3, shot: { id: 1, z: 0, y: 0 }, score: 12 },
      { type: 'shield', on: false },
      { type: 'weapon', on: false },
      { type: 'hit', what: 'ground', gate: null, lives: 0 },
      { type: 'goal' },
    ] as SimEvent[]) game.sim(event);
    expect(JSON.stringify(game.state)).toBe(before);
    expect(game.news()).toEqual([]);
    game.waitFor('flight');
    expect(game.run).toEqual({ world: 'mercurio', score: 0, lives: 3 });
  });

  test('sem pausa: soltar o jogo aqui não perde nada, e a viagem espera o mundo que demora', () => {
    const game = leaving({ load: 12 });
    expect(game.waitFor('travel')).toBeCloseTo(4, 1);
    expect(game.wait(7.9).send('confirm').on('travel')).toMatchObject({ ready: false });
    expect(game.waitFor('flight')).toBeLessThan(0.3);
    expect(game.run.world).toBe('mercurio');
  });
});

describe('fim de jogo', () => {
  test('no Fácil a missão continua no mesmo mundo, com 3 vidas e sem pontos', () => {
    save({ last: 'marte', furthest: 'marte', best: { marte: 4 } });
    const game = new Game();
    game.play().points(3);
    expect(game.die()).toEqual({ id: 'over', score: 3, best: 4, isNew: false, retry: true });
    expect(game.state.nova!.text).toBe('Dano crítico! Fim de jogo!');
    expect(game.song).toBeNull();

    // O dedo que ainda apertava o motor não pula o resultado.
    game.wait(0.5).send('confirm', 'back').on('over');
    game.wait(0.6);
    game.news();
    game.send('confirm');
    expect(game.on('travel')).toMatchObject({ to: 'marte', ready: true, again: true });
    expect(game.state.nova!.text).toBe('Reabastecendo e retornando a Marte...');
    expect(game.song).toBe('marte');
    expect(game.waitFor('flight')).toBeCloseTo(1, 1);
    const news = game.news();
    expect(launches(news)).toEqual([['marte', 3]]);
    expect([...voices(news), ...preloads(news)]).toEqual([]);

    game.points(5);
    expect(game.die()).toMatchObject({ score: 5, best: 5, isNew: true });
  });

  test('o mundo em cena não é pedido de novo, nem o que já vem vindo', () => {
    save({});
    const game = new Game({ load: 20 });
    game.play().toGoal();
    // Mercúrio não chega. De volta ao menu, a pessoa recomeça na Terra, que ainda está montada.
    game.waitFor('travel');
    game.wait(3.1).send('back').news();
    expect(game.pick('restart').on('travel')).toMatchObject({ to: 'terra', ready: true });
    game.waitFor('flight');
    game.toGoal();
    expect(preloads(game.news())).toEqual([]);
    game.waitFor('flight');
    expect(game.run.world).toBe('mercurio');
  });

  for (const level of ['medio', 'dificil'] as const) {
    test(`no ${LEVELS[level].name} a missão recomeça da Terra`, () => {
      save({ level, best: { mercurio: 1 } });
      const game = new Game();
      game.play().toGoal().waitFor('travel');
      game.waitFor('flight');
      game.points(2);
      game.news();
      expect(game.die()).toEqual({ id: 'over', score: 2, best: 2, isNew: true, retry: false });
      expect(preloads(game.news())).toEqual(['terra']);
      game.wait(1.1).send('confirm');
      expect(game.on('travel')).toMatchObject({ to: 'terra', again: false });
      game.waitFor('flight');
      expect(game.run).toMatchObject({ world: 'terra', lives: 1 });
      expect(loadSave()).toMatchObject({ last: 'terra', furthest: 'mercurio' });
    });
  }

  test('sem nenhum ponto não há recorde', () => {
    save({});
    const game = new Game();
    expect(game.play().die()).toMatchObject({ score: 0, best: 0, isNew: false });
  });

  test('dá para voltar ao menu, e a música do menu volta', () => {
    save({});
    const game = new Game();
    game.play().die();
    game.wait(1.1).send('back').on('menu');
    expect(game.song).toBe('terra');
  });

  test('a vitória também espera um instante antes de aceitar sair', () => {
    save({ last: 'netuno', furthest: 'netuno' });
    const game = new Game();
    game.play().toGoal().on('victory');
    game.wait(1.8).send('confirm', 'back').on('victory');
    game.wait(0.4).send('back').on('menu');
  });
});

describe('player de música', () => {
  const player = (furthest: WorldId) => {
    save({ last: 'terra', furthest });
    const game = new Game();
    game.send('confirm').pick('music');
    return game;
  };

  test('só as faixas dos mundos alcançados, e nada toca ao entrar', () => {
    const game = player('venus');
    expect(game.on('music')).toEqual({ id: 'music', cursor: 0, unlocked: ['terra', 'mercurio', 'venus'], playing: null });
    expect(game.song).toBeNull();
  });

  test('toca, troca e para', () => {
    const game = player('venus');
    expect(game.send({ type: 'choose', index: 1 }).on('music').playing).toBe('mercurio');
    expect(game.song).toBe('mercurio');
    expect(game.send('down', 'confirm').on('music')).toMatchObject({ cursor: 2, playing: 'venus' });
    expect(game.song).toBe('venus');
    expect(game.send('confirm').on('music').playing).toBeNull();
    expect(game.song).toBeNull();
  });

  test('ao sair, fica a faixa que tocava; em silêncio, volta a música do menu', () => {
    const game = player('venus');
    game.send({ type: 'choose', index: 2 }, 'back').on('menu');
    expect(game.song).toBe('venus');
    game.pick('music').send('back').on('menu');
    expect(game.song).toBe('terra');
  });
});

describe('recarregar a página', () => {
  for (const [name, go, expected] of MOMENTS) {
    test(`${name}: nada do que já era da pessoa se perde`, () => {
      save(START);
      const game = new Game();
      go(game);
      const kept = loadSave();
      expect(kept).toEqual({ level: 'facil', control: 'segurar', met: true, volumes: { musica: 0.8, efeitos: 0.8, vozes: 0.8 }, ...START, ...expected } as Save);
      game.reload();
      game.on('opening');
      expect(game.state.save).toEqual(kept);
      expect(game.play().run).toEqual({ world: kept.last, score: 0, lives: 3 });
    });
  }

  test('no meio da primeira conversa, ela volta inteira', () => {
    const game = new Game();
    game.send('confirm').pick('play').send('confirm', 'confirm');
    game.reload();
    expect(game.send('confirm').pick('play').on('dialogue').line).toBe(0);
  });

  test('sem armazenamento, a visita inteira funciona', () => {
    Reflect.deleteProperty(globalThis, 'localStorage');
    const game = new Game();
    game.play().toGoal();
    expect(game.waitFor('flight')).toBeGreaterThan(0);
    game.send('back').pick('menu');
    expect(game.options[0].label).toBe('Continuar em Mercúrio');
    game.reload();
    expect(game.send('confirm').options[0].label).toBe('Jogar');
  });
});

describe('qualquer coisa em qualquer ordem', () => {
  const EPISODES = 60;
  const STEPS = 1200;
  const pickFrom = <T,>(random: () => number, list: readonly T[]) => list[Math.floor(random() * list.length)];

  /** Um pedido qualquer, com números que nenhuma lista tem. */
  const action = (random: () => number): Action =>
    pickFrom<() => Action>(random, [
      () => ({ type: 'up' }),
      () => ({ type: 'down' }),
      () => ({ type: 'confirm' }),
      () => ({ type: 'confirm' }),
      () => ({ type: 'back' }),
      () => ({ type: 'control' }),
      () => ({ type: 'sound' }),
      () => ({ type: 'fire' }),
      () => ({ type: 'left' }),
      () => ({ type: 'right' }),
      () => ({ type: 'volume', channel: pickFrom(random, ['musica', 'efeitos', 'vozes'] as const), value: pickFrom(random, [random(), -1, 2, NaN, Infinity]) }),
      () => ({ type: 'choose', index: Math.floor(random() * 10) }),
      () => ({ type: 'choose', index: pickFrom(random, [-1, 0.5, NaN, Infinity, 99]) }),
    ])();

  /** Um evento de simulação qualquer, mesmo fora de hora. */
  const event = (random: () => number): SimEvent =>
    pickFrom<() => SimEvent>(random, [
      () => ({ type: 'start' }),
      () => ({ type: 'press' }),
      () => ({ type: 'near', side: 'up' }),
      () => ({ type: 'shield', on: random() < 0.5 }),
      () => ({ type: 'weapon', on: random() < 0.5 }),
      () => ({ type: 'shot', shot: { id: 1, z: 0, y: 0 } }),
      () => ({ type: 'goal' }),
    ])();

  /** O que uma pessoa que quer jogar faria nesta tela. */
  function sensible(game: Game, random: () => number): void {
    const { screen } = game.state;
    switch (screen.id) {
      case 'menu': return void game.pick('play');
      case 'flight':
        if (screen.paused) return void game.pick('resume');
        if (random() < 0.04) return void game.hit();
        if (random() < 0.15) return void game.take(pickFrom(random, ['dados', 'vida', 'arma'] as const), game.run.lives >= LEVELS[game.state.save.level].maxLives);
        return void game.point(random() < 0.1 ? 'blast' : 'gate');
      case 'level':
      case 'music': return void game.send('back');
      default: return void game.send('confirm');
    }
  }

  test(`${(EPISODES * STEPS).toLocaleString('pt-BR')} passos sorteados nunca quebram o estado nem prendem a pessoa`, () => {
    const seen = new Map<ScreenId, number>();
    let actions = 0;
    for (let seed = 1; seed <= EPISODES; seed++) {
      const random = rng(seed * 7919);
      disk = {};
      const level = LEVEL_IDS[seed % 3];
      save({ level, met: seed % 2 === 0 });
      const game = new Game({ random, load: pickFrom(random, [0, 0.5, 4, 15]), voice: pickFrom(random, [0, 2, 6, Infinity]) });
      // Umas visitas são de quem quer jogar; outras, de um gato no teclado.
      const sense = pickFrom(random, [0.1, 0.6, 0.95]);
      for (let step = 0; step < STEPS; step++) {
        const dice = random();
        if (dice < 0.5) {
          actions++;
          if (random() < sense) sensible(game, random);
          else game.send(action(random));
        } else if (dice < 0.96) game.wait(random() ** 3 * 2);
        else if (dice < 0.985) game.sim(event(random));
        else if (dice < 0.995) game.flow.spoken();
        else if (random() < 0.3) game.reload();
        else game.flow.tick(random() * 100);
        seen.set(game.state.screen.id, (seen.get(game.state.screen.id) ?? 0) + 1);
      }

      // Seja onde for que parou, quem quer jogar chega ao voo.
      for (let i = 0; game.state.screen.id !== 'flight' || game.state.screen.paused; i++) {
        if (i > 200) throw new Error(`semente ${seed}: preso em ${game.state.screen.id}`);
        sensible(game, random);
        game.wait(1);
      }
      // E o que ficou guardado abre um jogo igual.
      expect(loadSave()).toEqual(game.state.save);
    }
    expect(actions).toBeGreaterThan(30_000);
    // O sorteio passou por todas as telas, e até pela vitória.
    const all: ScreenId[] = ['opening', 'menu', 'level', 'music', 'credits', 'dialogue', 'flight', 'leaving', 'travel', 'over', 'victory'];
    for (const id of all) expect(seen.get(id) ?? 0).toBeGreaterThan(20);
  }, 60_000);

  test('sem ninguém mexer, a saída e a viagem acabam sozinhas no voo', () => {
    for (let seed = 1; seed <= 12; seed++) {
      save({ last: WORLDS[seed % 8].id, furthest: 'netuno' });
      // Sem voz, ninguém avisa que ela acabou.
      const voice = [6, Infinity][seed % 2];
      const game = new Game({ random: rng(seed), voice });
      game.play().toGoal().on('leaving');
      expect(game.waitFor('flight')).toBeCloseTo(4 + (voice === 6 ? 6 : 9), 0);
    }
  });
});
