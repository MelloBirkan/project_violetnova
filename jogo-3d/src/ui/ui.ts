import { type WorldId, worldOf } from '../data/worlds';
import type { Action, Run, Screen, ScreenId, State } from '../flow/types';
import { heft, NIGHT, speaker } from './art';
import { button, el, watch } from './dom';
import { flight } from './flight';
import { keyAction } from './keys';
import { credits, level, menu, music, opening } from './menus';
import { Bubble } from './nova';
import { over } from './over';
import type { Ctx, Open, View } from './parts';
import { dialogue, travel, victory } from './scenes';

const page = document.documentElement;
const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;

const SCREENS: { [K in ScreenId]: Open<K> } = { opening, menu, level, music, credits, dialogue, flight, leaving: flight, travel, over, victory };

/** Tudo que fica por cima da cena 3D. Desenha o estado do fluxo e devolve os pedidos da pessoa. */
export class Ui implements Ctx {
  /** Uma voz gravada está tocando. */
  speaking = false;
  private readonly root = find('#ui');
  private readonly status = el('p', 'aviso');
  private readonly nova = new Bubble(this);
  private readonly sound = button('canto som', () => this.send({ type: 'sound' }), speaker());
  /** O estilo sabe por aqui em que tela está; `pause` é o voo pausado. */
  private readonly name = watch<ScreenId | 'pause'>((name) => (page.dataset.screen = name));
  private readonly world = watch<WorldId>((id) => {
    page.style.setProperty('--peso', String(heft(worldOf(id))));
    page.style.setProperty('--noite', NIGHT[id]);
  });
  private view: View<Screen> | null = null;
  private screen: Screen | null = null;
  /** O que falta contar ao leitor de tela. */
  private words = '';

  constructor(readonly send: (action: Action) => void) {
    this.status.setAttribute('role', 'status');
    this.sound.setAttribute('aria-label', 'Som');
    this.root.append(this.sound, this.status);
    // O navegador mostra o foco que o código move mesmo a quem só usa o dedo: aqui quem decide é a última coisa usada.
    window.addEventListener('keydown', () => page.classList.add('teclado'), true);
    window.addEventListener('pointerdown', () => page.classList.remove('teclado'), true);
    // Na captura: durante as outras telas, espaço e ENTER não chegam ao motor.
    window.addEventListener('keydown', this.key, true);
    // Mouse e dedo não levam o foco: ele anda com o cursor do estado, e o espaço vale sempre para o que está aceso.
    this.root.addEventListener('mousedown', (e) => e.preventDefault());
    // O Firefox só clica no botão quando o espaço sobe.
    this.root.addEventListener('keyup', (e) => e.code === 'Space' && e.preventDefault());
  }

  /** A cada quadro. Só mexe na página quando alguma coisa mudou. */
  update(state: State, run: Run): void {
    const { screen } = state;
    this.name(screen.id === 'flight' && screen.paused ? 'pause' : screen.id);
    this.world(state.world);
    // A saída do mundo ainda é o voo: o painel continua o mesmo.
    if (!this.screen || SCREENS[screen.id] !== SCREENS[this.screen.id]) this.open(screen, state);
    this.screen = screen;
    this.view!.update?.(screen, state, run);
    this.nova.update(state.nova);
    if (this.words) this.status.textContent = this.words;
    this.words = '';
  }

  set muted(muted: boolean) {
    this.sound.setAttribute('aria-pressed', String(!muted));
  }

  /** O que se diz no mesmo quadro sai junto: uma frase não apaga a outra. */
  say(text: string): void {
    this.words += this.words ? ` ${text}` : text;
  }

  private open(screen: Screen, state: State): void {
    const view = (SCREENS[screen.id] as Open<ScreenId>)(this, screen, state);
    if (this.view) this.view.root.replaceWith(view.root);
    else this.root.prepend(view.root);
    this.view = view;
    if (view.voice) view.voice.append(this.nova.root);
    else this.nova.root.remove();
    // Com o texto grande, uma tela comprida abre pelo começo, não pelo botão.
    view.main?.focus({ preventScroll: true });
  }

  private readonly key = (e: KeyboardEvent): void => {
    if (!this.screen || e.ctrlKey || e.metaKey || e.altKey) return;
    const own = this.root.querySelector<HTMLElement>(':focus');
    // O botão com foco responde ele mesmo. Nas listas vale o cursor do estado: depois da seta, o foco só chega lá no quadro seguinte.
    const click = own && !own.classList.contains('aqui') && /^(Space|Enter|NumpadEnter)$/.test(e.code);
    const action = click ? null : keyAction(this.screen, e.code);
    if (!click && !action) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && action?.type !== 'up' && action?.type !== 'down') return;
    if (click) own.click();
    else if (this.screen.id === 'over' && (action!.type === 'up' || action!.type === 'down')) this.other(own);
    else this.send(action!);
  };

  /** O fim de jogo tem dois botões e nenhum cursor no estado: a seta leva o foco ao outro. */
  private other(own: HTMLElement | null): void {
    const [first, second] = this.view!.root.querySelectorAll('button');
    (own === first ? second : first).focus();
  }
}

/** Troca a tela por uma frase e o botão de tentar de novo. */
function showFailure(error: unknown, text: string): void {
  const webgl = /webgl/i.test(String(error));
  find('#espera p').textContent = webgl
    ? 'Este aparelho não conseguiu abrir o jogo em 3D. Tente em outro navegador.'
    : text;
  page.classList.add('falhou');
  find('#espera button').focus();
}

/** O jogo parou no meio. */
export function crash(error: unknown): void {
  page.classList.remove('pronto');
  showFailure(error, 'O jogo parou.');
}

// Vale só até o jogo ficar pronto: depois disso, um erro não pode esconder a partida.
const fail = (error: unknown) => /pronto|falhou/.test(page.className) || showFailure(error, 'O jogo não carregou.');
window.addEventListener('error', (e) => fail(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => fail(e.reason));
