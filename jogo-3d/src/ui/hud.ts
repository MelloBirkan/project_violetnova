const root = document.documentElement;
const find = (selector: string) => document.querySelector<HTMLElement>(selector)!;

/** Um corpo da Jersey 15 tem 27 pixels de desenho; o título inteiro mede 110 de largura. */
const EM = 27;
const TITLE = 110;

const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;

const points = (n: number) => (n === 1 ? '1 ponto' : `${n} pontos`);
/** Sem recorde, a linha some. */
const best = (record: number) => (record ? `Recorde ${record}` : '');

/** Placar, título e botão de som. As posições e animações ficam em style.css. */
export class Hud {
  /** Pedido para ligar ou desligar o som. O estado novo volta por `muted`. */
  onSound?: () => void;
  private readonly title = find('.titulo');
  private readonly hint = find('.dica');
  private readonly again = find('.de-novo');
  private readonly number = find('.pontos');
  private readonly best = find('.recorde');
  private readonly status = find('.aviso');
  private readonly soundButton = find('#som');
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');

  constructor() {
    this.soundButton.addEventListener('click', (e) => {
      this.onSound?.();
      // Depois de um clique, a barra de espaço volta a ser da nave; com o teclado, o foco fica aqui.
      if (e.detail > 0) find('#voar').focus({ preventScroll: true });
    });
    this.soundButton.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
    });

    window.addEventListener('resize', this.fit);
    this.fit();
  }

  ready(record: number): void {
    root.dataset.phase = 'ready';
    this.say(mouse ? 'Segure o clique ou o espaço para subir' : 'Segure para subir');
    this.best.textContent = best(record);
  }

  /** No primeiro voo, a dica ensina a outra metade do comando. */
  playing(first: boolean): void {
    root.dataset.phase = 'playing';
    this.say(first ? 'Solte para descer' : '');
    this.number.textContent = '0';
    this.status.textContent = '';
  }

  score(n: number): void {
    this.number.textContent = String(n);
    this.say('');
    this.flash(120);
  }

  /** O jogo ficou esperando porque a pessoa saiu da página. */
  pause(): void {
    this.say(mouse ? 'Clique ou espaço para continuar' : 'Toque para continuar');
  }

  resume(): void {
    this.say('');
  }

  over(score: number, record: number, isNew: boolean): void {
    root.dataset.phase = 'over';
    root.toggleAttribute('data-novo', isNew);
    this.say('');
    // Quem não passou de nenhuma rocha ainda não entendeu o comando.
    this.again.textContent =
      score === 0
        ? 'Segure para subir, solte para descer'
        : mouse ? 'Clique ou espaço para voar de novo' : 'Toque para voar de novo';
    this.best.textContent = isNew ? 'Novo recorde' : best(record);
    this.status.textContent = `Fim de voo. ${points(score)}. ${this.best.textContent}`;
    if (isNew) this.flash(480);
  }

  muted(muted: boolean): void {
    this.soundButton.setAttribute('aria-pressed', String(!muted));
  }

  private say(text: string): void {
    if (text) this.hint.textContent = text;
    this.hint.classList.toggle('visivel', text !== '');
  }

  /** Âmbar que volta ao branco, com um pulo de um pixel de desenho durante o voo. */
  private flash(duration: number): void {
    const hop = this.calm.matches || root.dataset.phase === 'over' ? {} : { transform: 'translateY(calc(-1 * var(--n)))' };
    this.number.animate([{ color: '#ffd371', ...hop }, {}], { duration, easing: 'steps(2, end)' });
  }

  /** Cada pixel da fonte ocupa um número inteiro de pixels da tela; senão as letras ficam tortas. */
  private readonly fit = (): void => {
    const { innerWidth: w, innerHeight: h, devicePixelRatio: dpr } = window;
    const side = Math.min(w, h);
    const snap = (size: number) => Math.max(1, Math.round((size * dpr) / EM));
    const wide = this.title.clientWidth;
    const title = Math.max(1, Math.min(Math.floor((wide * dpr) / TITLE), snap(w < h ? 135 : h * 0.19)));
    root.style.setProperty('--u', `${snap(Math.max(27, side * 0.055)) / dpr}px`);
    root.style.setProperty('--s', `${snap(side < 480 && w > h ? 54 : Math.max(81, side * 0.1)) / dpr}px`);
    root.style.setProperty('--t', `${title / dpr}px`);
  };
}

/** Troca a tela por uma frase quando o jogo não consegue abrir. */
function showFailure(error: unknown): void {
  const webgl = /webgl/i.test(String(error));
  find('#espera').textContent = webgl
    ? 'Este aparelho não conseguiu abrir o jogo em 3D. Tente em outro navegador.'
    : 'O jogo não carregou. Toque para tentar de novo.';
  root.classList.add('falhou');
}

// Vale só até o jogo ficar pronto: depois disso, um erro não pode esconder a partida.
const fail = (error: unknown) => root.classList.contains('pronto') || showFailure(error);
window.addEventListener('error', (e) => fail(e.error ?? e.message));
window.addEventListener('unhandledrejection', (e) => fail(e.reason));
