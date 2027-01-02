import type { Channel } from '../data/volumes';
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
/** Quem pediu menos movimento no sistema. */
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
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
  readonly items: readonly HTMLElement[];
  readonly move = watch<number>((cursor, before) => {
    if (before !== undefined) this.mark(before, false);
    this.mark(cursor, true);
    // A tela abre pelo alto, com o título: só rola se o escolhido estiver fora dela. Depois, rola atrás dele.
    const node = this.items[cursor];
    focusOf(node).focus({ preventScroll: before === undefined && node.getBoundingClientRect().top < innerHeight - 60 });
  });

  /** Cada linha é o conteúdo de um botão, ou uma linha que já vem pronta. */
  constructor(name: string, rows: readonly ((Node | string)[] | HTMLElement)[], choose: (index: number) => void) {
    this.items = rows.map((row, i) => (row instanceof HTMLElement ? row : item(() => choose(i), ...row)));
    for (const node of this.items) focusOf(node).tabIndex = -1;
    this.root = list(name, ...this.items);
  }

  private mark(index: number, here: boolean): void {
    this.items[index].classList.toggle('aqui', here);
    focusOf(this.items[index]).tabIndex = here ? 0 : -1;
  }
}

/** Quem recebe o foco numa linha: ela mesma ou, num volume, o controle que está nela. */
const focusOf = (row: HTMLElement): HTMLElement => row.querySelector('input') ?? row;

/** As opções do menu e da pausa, cada uma com o valor atual, escrito ou numa linha de arrastar. */
export class Options extends List {
  private readonly draw: ((option: Option) => void)[];

  constructor(options: readonly Option[], ctx: Ctx) {
    const draw: ((option: Option) => void)[] = [];
    const choose = (index: number) => ctx.send({ type: 'choose', index });
    const rows = options.map(({ id, label, level }, i) => {
      if (level !== undefined) {
        const { root, show } = slider(label, () => choose(i), (value) => ctx.send({ type: 'volume', channel: id as Channel, value }));
        draw.push((option) => show(option.level!));
        return root;
      }
      const value = el('span', 'valor');
      const write = watch<string>((text) => (value.textContent = text));
      draw.push((option) => write(option.value ?? ''));
      return [aim(label, gap(), value)];
    });
    super('opcoes', rows, choose);
    this.draw = draw;
  }

  update(options: readonly Option[], cursor: number): void {
    this.move(cursor);
    options.forEach((option, i) => this.draw[i](option));
  }
}

/**
 * O nome e uma linha de arrastar. O controle do navegador está nela, invisível, para o foco e o leitor de tela. O dedo
 * e o mouse ficam com a linha desenhada: no iPhone, o do navegador só anda quando se acerta a bolinha.
 */
function slider(label: string, choose: () => void, change: (value: number) => void): { root: HTMLElement; show(value: number): void } {
  const input = el('input');
  Object.assign(input, { type: 'range', min: '0', max: '100' });
  input.setAttribute('aria-label', label);
  input.addEventListener('input', () => change(input.valueAsNumber / 100));
  // O nome já está no controle: lido duas vezes, atrapalha.
  const name = el('span', 'rotulo', label);
  name.setAttribute('aria-hidden', 'true');
  const knob = el('b');
  const rail = el('span', 'trilho', el('i'), knob, input);
  const root = el('div', 'item volume', el('span', 'bloco', aim(name, rail)));
  root.addEventListener('click', choose);

  const follow = ({ clientX }: PointerEvent) => {
    const { left, width } = rail.getBoundingClientRect();
    change((clientX - left - knob.offsetWidth / 2) / (width - knob.offsetWidth));
  };
  rail.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary) return;
    // O dedo sai da linha sem perder o volume.
    rail.setPointerCapture(e.pointerId);
    follow(e);
  });
  rail.addEventListener('pointermove', (e) => rail.hasPointerCapture(e.pointerId) && follow(e));

  const show = watch<number>((value) => {
    const percent = Math.round(value * 100);
    rail.style.setProperty('--v', String(value));
    rail.classList.toggle('nada', !percent);
    input.value = String(percent);
    input.setAttribute('aria-valuetext', percent ? `${percent}%` : 'Desligado');
  });
  return { root, show };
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
