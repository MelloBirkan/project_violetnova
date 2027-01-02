import { expect, test } from 'bun:test';
import type { Option, Screen } from '../src/flow/types';
import { keyAction } from '../src/ui/keys';

const options: Option[] = [
  { id: 'resume', label: 'Continuar' },
  { id: 'menu', label: 'Voltar ao menu' },
];
const flight: Screen = { id: 'flight', paused: null };
const all: Screen[] = [
  flight,
  { id: 'flight', paused: { cursor: 0, options } },
  { id: 'leaving', to: 'mercurio', time: 0 },
  { id: 'menu', cursor: 0, options },
  { id: 'opening' }, { id: 'level', cursor: 0 }, { id: 'credits' }, { id: 'dialogue', line: 0, typed: 0 },
  { id: 'music', cursor: 0, unlocked: ['terra', 'mercurio', 'venus', 'marte'], playing: null },
  { id: 'travel', to: 'lua', time: 0, ready: true, again: false },
  { id: 'over', score: 1, best: 1, isNew: false, retry: true },
  { id: 'victory', time: 0 },
];
const volume: Screen = { id: 'flight', paused: { cursor: 1, options: [options[0], { id: 'musica', label: 'Música', level: 0.8 }, options[1]] } };

test('voando, espaço, ENTER e setas são do motor, e W atira', () => {
  for (const code of ['Space', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown', 'Digit1']) expect(keyAction(flight, code)).toBeNull();
  for (const screen of all) expect(keyAction(screen, 'KeyW')).toEqual(screen === flight ? { type: 'fire' } : null);
});

test('ESC, C e M valem em todas as telas', () => {
  for (const screen of all) {
    expect(keyAction(screen, 'Escape')).toEqual({ type: 'back' });
    expect(keyAction(screen, 'KeyC')).toEqual({ type: 'control' });
    expect(keyAction(screen, 'KeyM')).toEqual({ type: 'sound' });
  }
});

test('fora do voo, as setas andam e espaço e ENTER confirmam', () => {
  for (const screen of all.filter((s) => s !== flight)) {
    expect(keyAction(screen, 'ArrowUp')).toEqual({ type: 'up' });
    expect(keyAction(screen, 'ArrowDown')).toEqual({ type: 'down' });
    for (const code of ['Space', 'Enter', 'NumpadEnter']) expect(keyAction(screen, code)).toEqual({ type: 'confirm' });
  }
});

test('as setas para os lados só mexem no volume em que o cursor está', () => {
  expect([keyAction(volume, 'ArrowLeft'), keyAction(volume, 'ArrowRight')]).toEqual([{ type: 'left' }, { type: 'right' }]);
  for (const screen of all) for (const code of ['ArrowLeft', 'ArrowRight']) expect(keyAction(screen, code)).toBeNull();
});

test('os números escolhem só o que existe na lista', () => {
  const choices = (screen: Screen) => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((n) => keyAction(screen, `Digit${n}`)).length;
  expect(all.map(choices)).toEqual([0, 2, 0, 2, 0, 3, 0, 0, 4, 0, 0, 0]);
  const music = all[8];
  expect(keyAction(music, 'Digit4')).toEqual({ type: 'choose', index: 3 });
  expect(keyAction(music, 'Numpad1')).toEqual({ type: 'choose', index: 0 });
  expect(keyAction(music, 'Digit0')).toBeNull();
});

test('o resto do teclado continua do navegador', () => {
  for (const screen of all) for (const code of ['Tab', 'F5', 'KeyR', 'ArrowLeft', '']) expect(keyAction(screen, code)).toBeNull();
});
