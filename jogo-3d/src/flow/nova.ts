import { FACTS } from '../data/facts';
import { TALK, type Talk } from '../data/talk';
import type { WorldId } from '../data/worlds';
import type { Message } from './types';

/** Letras por segundo, no balão e na conversa. */
export const TYPING = 30;
/** Depois de completa, a fala fica este tanto de segundos para ser lida. */
const hold = (text: string) => 1 + text.length / TYPING;
/** Curiosidades que esperam a vez. Com mais que isto a NOVA-22 não pararia de falar. */
const OWED = 2;

/**
 * O que a NOVA-22 diz no balão durante o jogo, uma fala por vez, letra por letra. Perigo e troca de cena
 * interrompem qualquer fala; aviso interrompe só curiosidade, que volta a ser contada depois.
 */
export class Nova {
  /** A fala no balão; null com ele vazio. */
  message: Message | null = null;
  private spoken = 0;
  /** Segundos desde o começo da fala. */
  private age = 0;
  /** O aviso que espera a vez. É um só, o mais novo: os outros já ficaram velhos. */
  private next: Talk | null = null;
  /** A curiosidade que está no balão. */
  private tip: Talk | null = null;
  /** Curiosidades que a pessoa ganhou com módulos de dados e ainda não ouviu. */
  private owed = 0;
  private world: WorldId = 'terra';
  /** O que falta contar de cada mundo, do fim para o começo. */
  private readonly untold = new Map<WorldId, Talk[]>();

  constructor(private readonly random: () => number) {}

  /** Cena nova: o que esperava a vez não serve mais. Sem fala, só esvazia o balão. */
  scene(talk: Talk | null): void {
    this.show(talk);
    this.next = null;
    this.owed = 0;
  }

  /** Passa na frente de tudo: perigo, ou resposta ao que a pessoa acabou de pedir. */
  now(talk: Talk): void {
    this.show(talk);
    this.next = null;
  }

  /** Um aviso: espera só outro aviso acabar. */
  say(talk: Talk): void {
    if (talk.text !== this.message?.text) this.next = talk;
  }

  /** A pessoa pegou um módulo de dados: ganha uma curiosidade deste mundo. */
  give(world: WorldId): void {
    this.world = world;
    this.owed = Math.min(OWED, this.owed + 1);
  }

  tick(dt: number): void {
    if (this.message) {
      const { text } = this.message;
      this.age += dt;
      this.message.typed = Math.min(text.length, Math.floor(this.age * TYPING));
      const done = this.age >= text.length / TYPING + hold(text);
      if (!done && !(this.tip && this.next)) return;
    }
    if (this.next || !this.owed) this.show(this.next);
    else this.tell();
    this.next = null;
  }

  private show(talk: Talk | null): void {
    // Curiosidade interrompida no meio volta para a fila.
    if (this.tip && this.message!.typed < this.tip.text.length) {
      this.untold.get(this.world)!.push(this.tip);
      this.owed = Math.min(OWED, this.owed + 1);
    }
    this.tip = null;
    this.age = 0;
    this.message = talk && { id: ++this.spoken, text: talk.text, mood: talk.mood, typed: 0 };
  }

  /** Conta a próxima curiosidade do mundo. Depois da última, começa de novo. */
  private tell(): void {
    let untold = this.untold.get(this.world);
    if (!untold?.length) this.untold.set(this.world, (untold = this.shuffle(FACTS[this.world].facts.map(TALK.fact))));
    const tip = untold.pop()!;
    this.show(tip);
    this.tip = tip;
    this.owed--;
  }

  private shuffle(list: Talk[]): Talk[] {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }
}
