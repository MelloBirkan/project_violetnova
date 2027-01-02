import type { Message } from '../flow/types';
import { face } from './art';
import { el, watch } from './dom';
import { type Ctx, glue } from './parts';

/** Uma fala curta quebra entre as frases. O comprimento do texto não muda. */
export const verses = (text: string): string => glue(text.length > 60 ? text : text.replace(/([.!?]) /g, '$1\n'));

/** Quem fala e o que diz, letra por letra. O resto da fala já está no lugar, escondido, para nenhuma linha pular. */
export class Speech {
  face: Element = el('i');
  private readonly shown = new Text();
  private readonly rest = new Text();
  readonly words = el('p', 'fala', this.shown, el('span', 'resto', this.rest));
  private text = '';
  private talking = false;

  constructor() {
    // O leitor de tela recebe a fala inteira de uma vez, por `say`.
    this.words.setAttribute('aria-hidden', 'true');
  }

  set(face: Element, text: string): void {
    this.face.replaceWith(face);
    this.face = face;
    this.talking = false;
    this.text = this.rest.data = verses(text);
    this.shown.data = '';
  }

  /** `voice`: a gravação ainda está tocando. Quem fala pisca ao começar e, de vez em quando, até acabar. */
  type(typed: number, voice = false): void {
    const talking = voice || typed < this.text.length;
    if (talking !== this.talking) this.face.classList.toggle('falando', (this.talking = talking));
    if (typed === this.shown.length) return;
    this.shown.data = this.text.slice(0, typed);
    this.rest.data = this.text.slice(typed);
  }
}

/** A fala da NOVA-22 de agora. Ela aparece no voo e no menu; nas outras telas, que já dizem o mesmo, só o leitor de tela a recebe. */
export class Bubble {
  private readonly speech = new Speech();
  readonly root = el('div', 'balao', this.speech.face, this.speech.words);
  private message: Message | null = null;
  private readonly change = watch<number | undefined>(() => {
    const { message, root } = this;
    root.hidden = !message;
    if (!message) return;
    this.speech.set(face(message.mood), message.text);
    this.ctx.say(`NOVA-22: ${message.text}`);
  });

  constructor(private readonly ctx: Ctx) {
    this.root.hidden = true;
  }

  update(message: Message | null): void {
    this.message = message;
    this.change(message?.id);
    if (message) this.speech.type(message.typed);
  }
}
