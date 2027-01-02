import { DIALOGUE } from '../data/dialogue';
import type { State } from '../flow/types';
import { Clip, url } from './clip';
import type { Kit, Scene } from './kit';

/** Os gestos da Violet, na ordem das falas dela, e quais são essas falas. */
export const ACTS = ['capacete.mp4', 'olha.mp4', 'emburra.mp4'];
export const TURNS = DIALOGUE.flatMap(({ who }, i) => (who === 'violet' ? [i] : []));
/** Segundos da fusão, a mesma de scenes.css. */
const FADE = 0.25;

/**
 * A conversa que abre a missão. Os clipes começam e acabam no mesmo quadro: ela ouve em laço enquanto a NOVA-22 fala,
 * e cada gesto entra por cima numa fusão e sai no corte, sem que se veja a emenda.
 */
export class Talk implements Scene {
  private readonly box = document.createElement('div');
  private readonly still = new Image();
  private readonly listen = new Clip(['ouve.mp4'], true);
  private readonly act = new Clip(ACTS);
  private line = -1;
  /** O próximo gesto, já aberto no tocador. */
  private next = 0;
  /** Segundos desde que o gesto cobriu o laço; negativo se ele não está à vista. */
  private cover = -1;

  constructor(private readonly kit: Kit) {
    this.box.className = 'filme';
    const frame = document.createElement('div');
    frame.append(this.still, this.listen.video, this.act.video);
    this.box.append(frame);
    this.act.video.addEventListener('ended', () => this.cut());
  }

  /** Espera só a imagem, que é o primeiro quadro de todos os clipes. */
  async load(): Promise<void> {
    this.still.src = url('conversa.webp');
    void this.bring().catch(() => {});
    await this.still.decode();
  }

  enter(): void {
    this.line = -1;
    this.kit.layer.prepend(this.box);
    this.hide();
    this.listen.play();
    this.listen.onFrame(() => this.listen.video.classList.add('vivo'));
  }

  update({ screen }: State, dt: number): void {
    // Atrás da cortina a tela já é outra: fica o que estava.
    if (screen.id === 'dialogue' && screen.line !== this.line) {
      this.line = screen.line;
      const turn = TURNS.indexOf(this.line);
      if (turn >= 0) this.perform(turn);
      else if (this.cover >= 0) this.interrupt();
      else {
        // O gesto pedido pode não ter aparecido ainda: sem isto ele tocaria escondido, e o fim dele puxaria o laço de volta ao começo.
        const hidden = !this.act.video.paused;
        this.act.pause();
        // Parado, ele ainda está saindo na fusão, e quem abre o seguinte é o fim dela.
        if (hidden) this.queue();
      }
    }
    if (this.cover < 0) return;
    this.cover += dt;
    // Coberto pelo gesto, o laço não gasta bateria. No fim do gesto ele já volta a tocar, ainda por baixo.
    if (this.cover > FADE * 2 && !this.act.video.ended && !this.listen.video.paused) this.listen.pause();
  }

  leave(): void {
    this.listen.pause();
    this.act.pause();
    this.box.remove();
  }

  dispose(): void {
    this.listen.dispose();
    this.act.dispose();
  }

  private async bring(): Promise<void> {
    await this.listen.load();
    this.listen.open();
    await this.kit.quiet();
    await this.act.load();
    this.act.open(this.next);
  }

  private perform(turn: number): void {
    const { act } = this;
    if (this.next !== turn || act.video.currentTime > 0) act.open(turn);
    this.next = turn;
    act.play();
    act.onFrame(() => {
      if (TURNS[turn] !== this.line) return;
      this.cover = 0;
      act.video.classList.add('vivo');
    });
  }

  /** A pessoa passou a fala no meio do gesto: o laço continua de onde parou e aparece por baixo, numa fusão. */
  private interrupt(): void {
    this.cover = -1;
    this.listen.play();
    this.act.pause();
    this.act.video.classList.remove('vivo');
    this.act.video.addEventListener('transitionend', () => this.queue(), { once: true });
  }

  /** O gesto acabou no quadro em que o laço começa. */
  private cut(): void {
    const { listen, act } = this;
    // Sem isto o gesto seguinte começaria a tocar escondido assim que fosse aberto.
    act.pause();
    if (this.cover < 0) return this.queue();
    listen.rewind();
    listen.play();
    listen.onFrame(() => {
      if (this.cover < 0) return;
      this.hide();
      this.queue();
    });
  }

  private hide(): void {
    const { classList } = this.act.video;
    this.cover = -1;
    classList.add('corte');
    classList.remove('vivo');
    // Obriga a página a aceitar o corte antes de a fusão voltar a valer.
    void this.act.video.offsetWidth;
    classList.remove('corte');
  }

  /** Abre o gesto da próxima fala da Violet, para ele entrar sem espera; se a pessoa passou as falas depressa, ele já está tocando. */
  private queue(): void {
    const { act, line } = this;
    const turn = TURNS.findIndex((t) => t > line);
    if (turn < 0 || !act.video.paused || (turn === this.next && !act.video.currentTime)) return;
    act.open((this.next = turn));
  }
}
