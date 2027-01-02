import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { Sound } from '../src/audio/sound';
import { Speaker } from '../src/audio/speaker';
import { tuneOf } from '../src/audio/tune';
import { VOLUME } from '../src/audio/volume';
import { Cues } from '../src/cues';
import { SONGS } from '../src/data/songs';
import { type Channel, NORMAL } from '../src/data/volumes';
import { type WorldId, WORLDS } from '../src/data/worlds';
import type { Option, Screen, State, VoiceId } from '../src/flow/types';

/** Um elemento de áudio que só anda quando o teste manda. */
class Tape {
  currentTime = 0;
  private file = '';
  get src() {
    return this.file;
  }
  /** Outra faixa, ou a mesma de novo, começa do começo. */
  set src(file: string) {
    this.file = file;
    this.currentTime = 0;
  }
  paused = true;
  refuses = false;
  onended?: () => void;
  onerror?: () => void;
  onplaying?: () => void;
  load() {}
  pause() {
    this.paused = true;
  }
  play() {
    if (this.refuses) return Promise.reject(new Error('o navegador não deixou'));
    this.paused = false;
    this.onplaying?.();
    return Promise.resolve();
  }
}

/** O mínimo de Web Audio: cada parâmetro guarda o último valor pedido. */
class Param {
  value = 0;
  cancelScheduledValues() {}
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  setTargetAtTime(value: number) {
    this.value = value;
  }
}
class Node {
  /** Todos os que já foram criados, e os que começaram a soar. */
  static all: Node[] = [];
  static started: Node[] = [];
  readonly outputs: Node[] = [];
  gain = new Param();
  frequency = new Param();
  detune = new Param();
  Q = new Param();
  buffer?: unknown;
  constructor(_: unknown, options?: { buffer?: unknown }) {
    this.buffer = options?.buffer;
    Node.all.push(this);
  }
  connect(to: Node) {
    this.outputs.push(to);
    return to;
  }
  start() {
    Node.started.push(this);
  }
  stop() {}
}
class Context {
  state = 'suspended';
  sampleRate = 8000;
  destination = new Node(this);
  onstatechange?: () => void;
  get currentTime() {
    return performance.now() / 1000;
  }
  /** Destravar nunca é na hora. */
  resume = async () => {
    await null;
    this.turn('running');
  };
  suspend = async () => this.turn('suspended');
  createMediaElementSource = () => new Node(this);
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  private turn(state: string) {
    this.state = state;
    this.onstatechange?.();
  }
}
const NODES = ['GainNode', 'BiquadFilterNode', 'DynamicsCompressorNode', 'AudioBufferSourceNode', 'OscillatorNode', 'StereoPannerNode', 'ConvolverNode'];

const page = { hidden: false, turn: () => {}, addEventListener: (_: string, turn: () => void) => (page.turn = turn) };
const world = globalThis as Record<string, unknown>;

/** O tempo passa e as promessas andam junto. */
async function pass(seconds: number): Promise<void> {
  for (let t = 0; t <= seconds; t += 0.01) {
    jest.advanceTimersByTime(10);
    for (let i = 0; i < 8; i++) await null;
  }
}

/** Diz se uma promessa já resolveu. */
/** `whole`: a fala tocou até o fim. */
function watch(promise: Promise<boolean>): { done: boolean; whole?: boolean } {
  const state: ReturnType<typeof watch> = { done: false };
  void promise.then((whole) => Object.assign(state, { done: true, whole }));
  return state;
}

beforeEach(() => {
  jest.useFakeTimers();
  page.hidden = false;
  Node.all = [];
  Node.started = [];
  Object.assign(world, { document: page, Audio: Tape, AudioContext: Context, fetch: () => Promise.reject(new Error('sem rede')) });
  for (const name of NODES) world[name] = Node;
});
afterEach(() => jest.useRealTimers());

/** Os volumes de quem nunca mexeu neles. */
const FLAT = { musica: NORMAL, efeitos: NORMAL, vozes: NORMAL };
const PAUSE: Option[] = [{ id: 'resume', label: 'Continuar' }, { id: 'musica', label: 'Música', level: NORMAL }, { id: 'vozes', label: 'Vozes', level: NORMAL }];

const files = (folder: string) => readdirSync(new URL(`../public/audio/${folder}`, import.meta.url)).sort();

test('todo som pedido tem arquivo, e não sobra nenhum', () => {
  expect(files('musica')).toEqual(WORLDS.map((w) => `${SONGS[w.id].file}.mp3`).sort());
  const voices = [...WORLDS.map((w) => `bem-vindo-${w.id}`), ...Array.from({ length: 10 }, (_, i) => `nova-${i + 1}`), 'miau-1', 'miau-2', 'miau-3'];
  expect(files('voz')).toEqual(voices.map((v) => `${v}.mp3`).sort());
  expect(files('efeito')).toEqual(['batida.mp3', 'explosao.mp3', 'impulso.mp3']);
});

test('os sininhos usam as notas da música de cada mundo', () => {
  /** A pentatônica de cada faixa, em semitons acima do dó. */
  const notes: Record<WorldId, number[]> = {
    terra: [1, 4, 6, 8, 11],
    mercurio: [0, 2, 4, 7, 9],
    venus: [1, 3, 6, 8, 10],
    marte: [1, 3, 6, 8, 11],
    jupiter: [2, 4, 6, 9, 11],
    saturno: [1, 4, 6, 8, 11],
    lua: [1, 3, 5, 8, 10],
    urano: [1, 4, 6, 8, 11],
    netuno: [1, 4, 6, 9, 11],
  };
  const pitch = (hz: number) => ((Math.round(12 * Math.log2(hz / 440)) % 12) + 21) % 12;
  for (const { id } of WORLDS) {
    const { note, root, drone } = tuneOf(id);
    const bells = Array.from({ length: 10 }, (_, i) => note(i));
    expect(bells.slice(0, 5).map(pitch).sort((a, b) => a - b)).toEqual(notes[id]);
    expect(bells).toEqual([...bells].sort((a, b) => a - b));
    expect(bells[0]).toBeGreaterThanOrEqual(640);
    expect(bells[9]).toBeLessThan(2560);
    for (const hz of [root, drone]) expect(notes[id]).toContain(pitch(hz));
    expect(root).toBeWithin(440, 880);
    expect(drone).toBeWithin(45, 90);
  }
});

describe('falas', () => {
  const open = () => {
    const tape = new Tape();
    return { tape, speaker: new Speaker(tape as unknown as HTMLAudioElement) };
  };

  test('resolve quando a fala acaba', async () => {
    const { tape, speaker } = open();
    const line = watch(speaker.play('nova-1'));
    for (let i = 0; i < 100; i++) {
      tape.currentTime += 0.1;
      await pass(0.1);
    }
    expect(line.done).toBe(false);
    tape.onended!();
    await pass(0);
    expect(line).toEqual({ done: true, whole: true });
    expect(speaker.busy).toBe(false);
  });

  test('resolve se o arquivo falta ou se o navegador recusa', async () => {
    const { tape, speaker } = open();
    const missing = watch(speaker.play('nova-1'));
    tape.onerror!();
    await pass(0);
    expect(missing).toEqual({ done: true, whole: false });
    tape.refuses = true;
    const refused = watch(speaker.play('nova-2'));
    await pass(0);
    expect(refused).toEqual({ done: true, whole: false });
  });

  test('emperrada, resolve em menos de 4 s; com a página escondida, espera a volta', async () => {
    const { tape, speaker } = open();
    const stuck = watch(speaker.play('nova-1'));
    await pass(2.5);
    expect(stuck.done).toBe(false);
    await pass(1.5);
    expect(stuck).toEqual({ done: true, whole: false });
    expect(tape.paused).toBe(true);
    const waiting = watch(speaker.play('nova-2'));
    page.hidden = true;
    await pass(20);
    expect(waiting.done).toBe(false);
    page.hidden = false;
    await pass(4);
    expect(waiting.done).toBe(true);
  });

  test('outra fala no lugar resolve a primeira e não é cortada por ela', async () => {
    const { tape, speaker } = open();
    const first = watch(speaker.play('nova-1'));
    const late = tape.onerror!;
    const second = watch(speaker.play('nova-2'));
    await pass(0);
    expect([first.done, second.done]).toEqual([true, false]);
    late();
    await pass(0);
    expect([second.done, tape.paused]).toEqual([false, false]);
  });
});

describe('o som inteiro', () => {
  /** O que o teste precisa ver por dentro. */
  interface Inside {
    deck: Tape;
    tape: Tape;
    samples: Map<string, unknown>;
    graph: { ctx: Context; music: Node; voice: Node; out: Node; levels: Record<Channel, Node> };
  }
  const open = () => {
    const sound = new Sound(FLAT);
    return { sound, inside: sound as unknown as Inside };
  };
  const level = ({ graph }: Inside) => graph.music.gain.value / VOLUME.music;

  test('a música espera o gesto, começa baixa, sobe com 2 pontos e cede à pausa', async () => {
    const { sound, inside } = open();
    sound.song('marte');
    await pass(1);
    expect(inside.deck.src).toBe('');
    sound.unlock();
    await pass(0.1);
    expect(inside.deck.src).toEndWith('musica/melancholia.mp3');
    sound.start();
    sound.gate(1);
    expect(level(inside)).toBeCloseTo(0.8);
    sound.gate(2);
    expect(level(inside)).toBe(1);
    sound.duck(0.5);
    expect(level(inside)).toBeCloseTo(0.5);
    sound.song(null);
    await pass(1);
    expect([level(inside), inside.deck.paused]).toEqual([0, true]);
  });

  test('pausar cedo e voltar ao menu não deixa a música baixa', async () => {
    const { sound, inside } = open();
    const cues = new Cues(sound);
    const see = async (screen: Screen) => {
      cues.listen({ screen } as State);
      await pass(0.1);
      return level(inside);
    };
    sound.unlock();
    sound.song('marte');
    await pass(0.1);
    sound.start();
    expect(await see({ id: 'flight' } as Screen)).toBeCloseTo(0.8);
    expect(await see({ id: 'flight', paused: { cursor: 0, options: PAUSE } } as Screen)).toBeCloseTo(0.4);
    // Com o cursor no volume da música, ela soa como no voo.
    expect(await see({ id: 'flight', paused: { cursor: 1, options: PAUSE } } as Screen)).toBeCloseTo(0.8);
    expect(await see({ id: 'flight', paused: { cursor: 0, options: PAUSE } } as Screen)).toBeCloseTo(0.4);
    expect(await see({ id: 'menu' } as Screen)).toBe(1);
    sound.start();
    expect(await see({ id: 'flight' } as Screen)).toBeCloseTo(0.8);
  });

  test('pedidos em rajada param na última faixa, e apertar sem parar não adia a troca', async () => {
    const { sound, inside } = open();
    sound.unlock();
    sound.song('terra');
    await pass(0.1);
    sound.song('venus');
    await pass(0.2);
    sound.song('lua');
    for (let i = 0; i < 6; i++) {
      sound.unlock();
      await pass(0.1);
    }
    expect(inside.deck.src).toEndWith('musica/lunar-tides.mp3');
    expect(inside.deck.paused).toBe(false);
  });

  test('no fim da faixa, a mesma recomeça', async () => {
    const { sound, inside } = open();
    sound.unlock();
    sound.song('terra', true);
    await pass(0.1);
    inside.deck.paused = true;
    inside.deck.onended!();
    await pass(0.2);
    expect([inside.deck.src.split('/').pop(), inside.deck.paused]).toEqual(['cosmic-dreams.mp3', false]);
  });

  test('a fala abaixa a música e resolve ao ser calada, trocada ou emudecida', async () => {
    const { sound, inside } = open();
    sound.unlock();
    sound.song('lua', true);
    await pass(0.1);
    const ends: [string, () => void][] = [
      ['calada', () => sound.hush()],
      ['trocada', () => void sound.voice('miau')],
      ['muda', () => sound.toggle()],
    ];
    for (const [how, cut] of ends) {
      const line = watch(sound.voice('bem-vindo-lua'));
      await pass(0.1);
      expect(level(inside)).toBeCloseTo(0.18);
      expect(line.done).toBe(false);
      cut();
      await pass(0);
      expect([how, line.done]).toEqual([how, true]);
      sound.hush();
      await pass(0.1);
      if (how !== 'muda') expect(level(inside)).toBe(1);
    }
    expect([inside.graph.ctx.state, inside.deck.paused]).toEqual(['suspended', true]);
    sound.toggle();
    await pass(0.1);
    expect([inside.graph.ctx.state, inside.deck.paused, level(inside)]).toEqual(['running', false, 1]);
  });

  test('quem pula a viagem leva a voz para o voo: ela baixa, a música desce menos, e as duas se acertam no fim', async () => {
    const { sound, inside } = open();
    const voice = () => inside.graph.voice.gain.value / VOLUME.voice;
    sound.unlock();
    sound.song('lua', true);
    await pass(0.1);
    const line = watch(sound.voice('bem-vindo-lua'));
    await pass(0.1);
    expect(voice()).toBeCloseTo(1);
    sound.start();
    sound.swell();
    await pass(0.1);
    expect([line.done, inside.tape.paused]).toEqual([false, false]);
    expect([voice(), level(inside)]).toEqual([0.5, 0.5]);
    inside.tape.onended!();
    await pass(0.1);
    expect([line.whole, level(inside)]).toEqual([true, 1]);
    // A fala seguinte volta à frente.
    void sound.voice('nova-1');
    await pass(0.1);
    expect([voice(), level(inside)]).toEqual([1, expect.closeTo(0.18)]);
  });

  test('com as boas-vindas ainda no voo, mexer no volume das vozes toca a amostra, no volume de verdade', async () => {
    const { sound, inside } = open();
    sound.unlock();
    void sound.voice('bem-vindo-lua');
    await pass(0.1);
    sound.start();
    sound.adjust({ ...FLAT, vozes: 0.6 }, 'vozes');
    await pass(0.1);
    expect([inside.tape.src.split('/').pop(), inside.graph.voice.gain.value]).toEqual(['nova-9.mp3', VOLUME.voice]);
    // Os passos seguintes não a recomeçam.
    inside.tape.currentTime = 1;
    sound.adjust({ ...FLAT, vozes: 0.5 }, 'vozes');
    await pass(0.1);
    expect(inside.tape.currentTime).toBe(1);
  });

  test('cada volume da pausa muda só o que é dele, e vale desde o começo', async () => {
    const { sound, inside } = open();
    const gains = () => Object.values(inside.graph.levels).map((node) => node.gain.value);
    const start = { ...FLAT, efeitos: 0 };
    sound.adjust(start, 'efeitos');
    sound.unlock();
    sound.song('lua', true);
    await pass(0.1);
    // No ponto de partida, o som é o da mixagem.
    expect(gains()).toEqual([1, 0, 1]);
    sound.adjust({ ...start, musica: 1 }, 'musica');
    expect(20 * Math.log10(gains()[0])).toBeWithin(2.5, 3.5);
    expect(inside.tape.src).toBe('');
    sound.adjust({ ...start, musica: 0.4 }, 'musica');
    expect(gains()[0]).toBeWithin(0.2, 0.5);
    expect(gains().slice(1)).toEqual([0, 1]);
  });

  test('todo som passa por um dos três volumes, e só por ele', async () => {
    const { sound, inside } = open();
    for (const name of ['impulso', 'ronco', 'batida', 'explosao']) inside.samples.set(name, { duration: 1, getChannelData: () => new Float32Array(1).fill(1) });
    sound.unlock();
    await pass(0.1);
    const { levels, ctx } = inside.graph;
    const paths = (node: Node): string[] => {
      const own = (Object.keys(levels) as Channel[]).find((channel) => levels[channel] === node);
      if (own) return [own];
      // A saída, sem ter passado por volume nenhum.
      if (node === ctx.destination) return ['escapou'];
      return [...new Set(node.outputs.flatMap(paths))];
    };
    // Os elementos de áudio entram no grafo nesta ordem: a música, depois a fala.
    const [music, voice] = Node.all.filter((node) => node.outputs.includes(inside.graph.music) || node.outputs.includes((inside.graph as unknown as { voice: Node }).voice));
    expect([paths(music), paths(voice)]).toEqual([['musica'], ['vozes']]);
    const before = Node.started.length;
    every(sound);
    sound.press();
    await pass(1);
    expect(Node.started.length).toBeGreaterThan(before + 40);
    for (const node of Node.started) expect(paths(node)).toEqual(['efeitos']);
  });

  test('mexer no volume dos efeitos toca um sininho, no máximo sete por segundo, e espera o som destravar', async () => {
    const { sound } = open();
    sound.unlock();
    await pass(0.1);
    const count = () => Node.started.splice(0).length;
    count();
    const drag = (value: number) => sound.adjust({ ...FLAT, efeitos: value }, 'efeitos');
    drag(0.5);
    const bell = count();
    expect(bell).toBeGreaterThan(0);
    for (const value of [0.51, 0.52, 0.53]) drag(value);
    expect(count()).toBe(0);
    await pass(0.2);
    drag(0.54);
    expect(count()).toBe(bell);
    await pass(0.2);
    // Desligado, o mesmo toque liga o som e ainda se ouve.
    sound.toggle();
    await pass(0.1);
    sound.toggle();
    drag(0.6);
    await pass(0.1);
    expect(count()).toBe(bell);
  });

  test('a amostra de voz cala quando o cursor sai das vozes, e mexer num volume não faz o som de escolher', async () => {
    const { sound, inside } = open();
    const cues = new Cues(sound);
    const see = (cursor: number | null) => cues.listen({ screen: { id: 'flight', paused: cursor === null ? null : { cursor, options: PAUSE } } } as State);
    sound.unlock();
    await pass(0.1);
    for (const leave of [0, 1, null]) {
      see(2);
      sound.adjust({ ...FLAT, vozes: 0.5 }, 'vozes');
      await pass(0.1);
      see(2);
      await pass(0.1);
      expect(inside.tape.paused).toBe(false);
      see(leave);
      await pass(0.1);
      expect([leave, inside.tape.paused]).toEqual([leave, true]);
    }
    Node.started = [];
    for (const type of ['left', 'right'] as const) cues.asked({ type });
    cues.asked({ type: 'volume', channel: 'musica', value: 0.3 });
    expect(Node.started).toHaveLength(0);
    cues.asked({ type: 'up' });
    expect(Node.started.length).toBeGreaterThan(0);
  });

  test('a amostra que não vem é pedida uma vez só, até a pessoa sair das vozes', async () => {
    const { sound, inside } = open();
    sound.unlock();
    await pass(0.1);
    let asked = 0;
    const play = inside.tape.play.bind(inside.tape);
    inside.tape.play = () => (asked++, play());
    inside.tape.refuses = true;
    const drag = async () => {
      for (const vozes of [0.3, 0.4, 0.5]) {
        sound.adjust({ ...FLAT, vozes }, 'vozes');
        await pass(0.1);
      }
    };
    await drag();
    expect(asked).toBe(1);
    sound.settle();
    await drag();
    expect(asked).toBe(2);
  });

  test('com as vozes no zero, as letras voltam a soar e a fala não conta como ouvida', async () => {
    const { sound, inside } = open();
    sound.unlock();
    await pass(0.1);
    const say = async (vozes: number) => {
      sound.adjust({ ...FLAT, vozes }, 'musica');
      const line = watch(sound.voice('nova-1'));
      await pass(0.1);
      Node.started = [];
      sound.type();
      const typed = Node.started.length > 0;
      inside.tape.onended!();
      await pass(0);
      return { typed, heard: line.whole };
    };
    expect(await say(0.5)).toEqual({ typed: false, heard: true });
    expect(await say(0)).toEqual({ typed: true, heard: false });
  });

  test('o volume das vozes dá uma amostra, uma de cada vez, e ela não volta para o voo', async () => {
    const { sound, inside } = open();
    sound.unlock();
    sound.song('lua', true);
    await pass(0.1);
    sound.adjust({ ...FLAT, vozes: 0.5 }, 'vozes');
    await pass(0.1);
    expect(inside.tape.src).toEndWith('voz/nova-9.mp3');
    expect(level(inside)).toBeCloseTo(0.18);
    inside.tape.currentTime = 1;
    sound.adjust({ ...FLAT, vozes: 0.6 }, 'vozes');
    await pass(0.1);
    expect([inside.tape.currentTime, inside.tape.paused]).toEqual([1, false]);
    // O cursor saiu das vozes, ou o voo voltou.
    sound.settle();
    await pass(0.1);
    expect([inside.tape.paused, level(inside)]).toEqual([true, 1]);
    // Uma fala que não é a amostra continua.
    void sound.voice('bem-vindo-lua');
    await pass(0.1);
    sound.settle();
    await pass(0.1);
    expect(inside.tape.paused).toBe(false);
    // Com as vozes no zero, a fala corre calada e a música não abaixa para ela.
    sound.adjust({ ...FLAT, vozes: 0 }, 'vozes');
    expect(level(inside)).toBe(1);
  });

  test('página escondida: tudo para, e a volta retoma a música e a fala', async () => {
    const { sound, inside } = open();
    sound.unlock();
    sound.song('netuno');
    const line = watch(sound.voice('bem-vindo-netuno'));
    await pass(0.2);
    page.hidden = true;
    page.turn();
    await pass(8);
    expect([inside.graph.ctx.state, inside.deck.paused, inside.tape.paused, line.done]).toEqual(['suspended', true, true, false]);
    page.hidden = false;
    page.turn();
    await pass(0.1);
    expect([inside.graph.ctx.state, inside.deck.paused, inside.tape.paused, line.done]).toEqual(['running', false, false, false]);
    inside.tape.onended!();
    await pass(0);
    expect(line.done).toBe(true);
  });

  /** Tudo que faz barulho, menos a música e as falas. */
  const every = (sound: Sound) => {
    for (const run of ['start', 'press', 'release', 'shot', 'blast', 'warn', 'move', 'choose', 'back', 'type', 'goal', 'record', 'victory', 'hush'] as const) sound[run]();
    for (const on of [true, false]) {
      sound.hit(on);
      sound.shield(on);
      sound.weapon(on);
      sound.update(3, on);
    }
    for (const kind of ['dados', 'vida', 'arma'] as const) sound.item(kind);
    sound.near('up');
    sound.gate(7);
  };

  test('travado, mudo ou num aparelho sem áudio: nada quebra e toda fala resolve', async () => {
    const all = async (sound: Sound) => {
      await sound.load();
      every(sound);
      sound.duck(0.5);
      sound.song('terra');
      for (const id of ['bem-vindo-terra', 'nova-10', 'miau'] satisfies VoiceId[]) {
        const line = watch(sound.voice(id));
        await pass(1);
        expect(line.done).toBe(true);
      }
    };
    await all(new Sound(FLAT));
    const silent = new Sound(FLAT);
    silent.toggle();
    await all(silent);
    world.AudioContext = undefined;
    const deaf = new Sound(FLAT);
    deaf.unlock();
    await all(deaf);
  });
});
