import { type WorldId, WORLDS, worldOf } from '../data/worlds';
import type { Action, Option, Run, Screen, ScreenId, State } from '../flow/types';
import { BEARING, jet } from './art';
import { button, el, watch } from './dom';

/** O que uma tela pode pedir à interface. */
export interface Ctx {
  send(action: Action): void;
  /** Fala para o leitor de tela. */
  say(text: string): void;
  /** Uma voz gravada está tocando. */
  readonly speaking: boolean;
}

export type ScreenOf<K extends ScreenId> = Extract<Screen, { id: K }>;

/** Uma tela aberta. Ela nasce quando entra e some inteira quando sai. */
export interface View<S extends Screen> {
  readonly root: HTMLElement;
  /** Recebe o foco na entrada. As listas cuidam do próprio foco. */
  readonly main?: HTMLElement;
  /** Onde a fala da NOVA-22 aparece. Sem lugar, ela cala nesta tela. */
  readonly voice?: HTMLElement;
  update?(screen: S, state: State, run: Run): void;
}
export type Open<K extends ScreenId> = (ctx: Ctx, screen: ScreenOf<K>, state: State) => View<ScreenOf<K>>;

/** Há um mouse: as dicas falam de teclas e cliques, não de toque. */
export const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const NEXT_HINT = mouse ? 'Aperte espaço para continuar' : 'Toque para continuar';

/** Letra grande: o que encosta na margem é a tinta, não a caixa. */
export function write(node: HTMLElement, text: string): void {
  node.textContent = node.dataset.texto = text;
  node.style.setProperty('--folga', String(BEARING[text[0]]));
}
export function big<K extends 'h1' | 'h2' | 'b'>(tag: K, name: string, text: string): HTMLElementTagNameMap[K] {
  const node = el(tag, name);
  write(node, text);
  return node;
}

/** O que fica na mira: o nome e, ao lado, o que mais houver, entre os dois traços. */
export const aim = (...content: (Node | string)[]): HTMLElement => el('span', 'alvo', ...content);

/** O espaço entre o nome e o valor. */
export const gap = (): HTMLElement => el('span', 'vao', ' ');

export const item = (act: () => void, ...content: (Node | string)[]): HTMLButtonElement => button('item', act, el('span', 'bloco', ...content));
export const list = (name: string, ...items: HTMLElement[]): HTMLElement => el('ul', `lista ${name}`, ...items.map((node) => el('li', '', node)));

/** Lista com um cursor só, que vem do estado. O foco do teclado anda junto com ele; passar o mouse só mostra os traços, apagados. */
export class List {
  readonly root: HTMLElement;
  readonly items: readonly HTMLButtonElement[];
  readonly move = watch<number>((cursor, before) => {
    if (before !== undefined) this.mark(before, false);
    this.mark(cursor, true);
    this.items[cursor].focus();
  });

  constructor(name: string, items: readonly (Node | string)[][], choose: (index: number) => void) {
    this.items = items.map((content, i) => item(() => choose(i), ...content));
    for (const node of this.items) node.tabIndex = -1;
    this.root = list(name, ...this.items);
  }

  private mark(index: number, here: boolean): void {
    this.items[index].classList.toggle('aqui', here);
    this.items[index].tabIndex = here ? 0 : -1;
  }
}

/** As opções do menu e da pausa, cada uma com o valor atual. */
export class Options extends List {
  private readonly values: HTMLElement[];
  private readonly shown: string[] = [];

  constructor(options: readonly Option[], choose: (index: number) => void) {
    const values = options.map(() => el('span', 'valor'));
    super('opcoes', options.map((o, i) => [aim(o.label, gap(), values[i])]), choose);
    this.values = values;
  }

  update(options: readonly Option[], cursor: number): void {
    this.move(cursor);
    for (let i = 0; i < options.length; i++) {
      const { value = '' } = options[i];
      if (value !== this.shown[i]) this.values[i].textContent = this.shown[i] = value;
    }
  }
}

/** Palavra de uma ou duas letras não fica sozinha no fim da linha, a não ser que feche a frase. O comprimento do texto não muda. */
export function glue(text: string): string {
  // Duas passadas: numa sequência de palavras curtas, a primeira só pega uma sim, outra não.
  const pass = (t: string) => t.replace(/(^|[\s(])([^\s.,;:!?]{1,2}) /g, '$1$2\u00a0');
  return pass(pass(text));
}

export const back = (ctx: Ctx, label = 'Voltar'): HTMLButtonElement => button('voltar', () => ctx.send({ type: 'back' }), label);

/** Segue em frente. O botão é a dica, mas tocar em qualquer lugar da tela vale. */
export function onward(ctx: Ctx, ...hint: (Node | string)[]): HTMLButtonElement {
  const node = button('seguir', () => ctx.send({ type: 'confirm' }), ...hint);
  if (!hint.length) node.setAttribute('aria-label', 'Continuar');
  return node;
}

/** Uma tela com nome: o leitor de tela diz qual é quando o foco entra nela. */
export function stage(name: string, label: string, ...children: (Node | string)[]): HTMLElement {
  const root = el('section', `tela ${name}`, ...children);
  root.setAttribute('aria-label', label);
  return root;
}

export const gravity = (id: WorldId): string => `Gravidade: cerca de ${Math.round(worldOf(id).factor * 100)}% da Terra`;

/**
 * A linha da viagem: nove paradas e a nave. `at` vai de 0, na Terra, a 8, em Netuno, e a fração é o caminho entre duas.
 * As paradas que faltam são anéis vazios.
 */
export function route(at: number): HTMLElement {
  const last = WORLDS.length - 1;
  const stops = WORLDS.map((_, i) => el('i', i > at ? 'falta' : i === at ? 'aqui' : ''));
  stops.forEach((stop, i) => stop.style.setProperty('--i', String(i / last)));
  const node = el('div', 'rota', el('div', 'caminho'), ...stops, el('div', 'vai', jet()));
  node.style.setProperty('--onde', String(at / last));
  node.setAttribute('role', 'img');
  // São oito planetas e a Lua: por isso, parada.
  node.setAttribute('aria-label', `Parada ${Math.ceil(at) + 1} de ${WORLDS.length}`);
  return node;
}
