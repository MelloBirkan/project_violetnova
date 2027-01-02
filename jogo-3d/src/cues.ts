import type { Sound } from './audio/sound';
import type { Action, Screen, State } from './flow/types';

/** Os sons das telas. Os do voo são com o voo. */
export class Cues {
  private screen?: Screen;
  private typed = 0;
  private level = 1;

  constructor(private readonly sound: Sound) {}

  /** Um pedido da pessoa que mudou alguma coisa na tela. */
  asked({ type }: Action): void {
    // Quem mexe num volume ouve o próprio volume (Sound.adjust).
    if (type === 'left' || type === 'right' || type === 'volume') return;
    if (type === 'up' || type === 'down') this.sound.move();
    else if (type === 'back') this.sound.back();
    else this.sound.choose();
  }

  /** A cada quadro: o que soa sem ninguém ter pedido. */
  listen({ screen, nova }: State): void {
    const { sound } = this;
    if (screen !== this.screen) {
      if (screen.id === 'leaving') sound.goal();
      else if (screen.id === 'victory') sound.victory();
      else if (screen.id === 'over' && screen.isNew) sound.record();
      // A faixa pode ter vindo baixa de um voo que mal começou.
      else if (screen.id === 'menu' || screen.id === 'music') sound.swell();
    }
    this.screen = screen;

    // Só se ouve digitar o que se vê: o balão da NOVA-22 existe no voo e no menu.
    const typed = screen.id === 'dialogue' ? screen.typed : screen.id === 'flight' || screen.id === 'menu' ? (nova?.typed ?? 0) : 0;
    if (typed > this.typed) sound.type();
    this.typed = typed;

    // Na pausa a música continua, mais baixa; com o cursor no volume dela, soa como no voo.
    const paused = screen.id === 'flight' ? screen.paused : null;
    const option = paused?.options[paused.cursor].id;
    const level = option && option !== 'musica' ? 0.5 : 1;
    if (level !== this.level) sound.duck((this.level = level));
    // A amostra de voz é de quem está mexendo nas vozes.
    if (option !== 'vozes') sound.settle();
  }
}
