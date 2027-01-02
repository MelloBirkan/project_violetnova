import type { Action, Screen } from '../flow/types';

/** O pedido de cada tecla nesta tela; null quando a tecla não é da interface. */
export function keyAction(screen: Screen, code: string): Action | null {
  switch (code) {
    case 'Escape': return { type: 'back' };
    case 'KeyC': return { type: 'control' };
    case 'KeyM': return { type: 'sound' };
  }
  // Voando, espaço, ENTER e seta para cima são do motor.
  if (screen.id === 'flight' && !screen.paused) return code === 'KeyW' ? { type: 'fire' } : null;
  switch (code) {
    case 'ArrowUp': return { type: 'up' };
    case 'ArrowDown': return { type: 'down' };
    case 'Space':
    case 'Enter':
    case 'NumpadEnter': return { type: 'confirm' };
  }
  // Para os lados, só num volume: no resto, a seta continua do navegador.
  if (screen.id === 'flight' && screen.paused!.options[screen.paused!.cursor].level !== undefined) {
    if (code === 'ArrowLeft') return { type: 'left' };
    if (code === 'ArrowRight') return { type: 'right' };
  }
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(code);
  const index = Number(digit?.[1]) - 1;
  return index < count(screen) ? { type: 'choose', index } : null;
}

/** Quantos itens a lista da tela tem. */
function count(screen: Screen): number {
  switch (screen.id) {
    case 'menu': return screen.options.length;
    case 'flight': return screen.paused?.options.length ?? 0;
    case 'level': return 3;
    case 'music': return screen.unlocked.length;
    default: return 0;
  }
}
