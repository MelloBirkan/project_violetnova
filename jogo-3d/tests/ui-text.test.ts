import { expect, test } from 'bun:test';
import { DIALOGUE } from '../src/data/dialogue';
import { FACTS } from '../src/data/facts';
import { WORLDS } from '../src/data/worlds';
import type { Mood } from '../src/flow/types';
import { BEARING, EYES, heft, NIGHT } from '../src/ui/art';

// Fora do navegador não há mouse para perguntar.
Object.assign(globalThis, { matchMedia: () => ({ matches: false }) });
const { glue } = await import('../src/ui/parts');
const { verses } = await import('../src/ui/nova');

test('colar palavras curtas não muda o comprimento da fala nem deixa uma delas sozinha no fim da linha', () => {
  const texts = [...DIALOGUE.flatMap((l) => [l.text, l.action ?? '']), ...Object.values(FACTS).flatMap((f) => [f.arrival, ...f.facts])];
  for (const text of texts) {
    const glued = glue(text);
    // A fala aparece letra por letra, contando no texto original.
    expect(glued.length).toBe(text.length);
    expect(glued.replaceAll('\u00a0', ' ')).toBe(text.replaceAll('\u00a0', ' '));
    expect(glued).not.toMatch(/(^|[\s(])[^\s.,;:!?]{1,2} /);
  }
  expect(glue('gravidade (g = 2,4). É o maior')).toBe('gravidade (g\u00a0=\u00a02,4). É\u00a0o\u00a0maior');
  expect(glue('pode chegar a 3. Obstáculos')).toBe('pode chegar a\u00a03. Obstáculos');
});

test('uma fala curta quebra entre as frases, e a comprida corre', () => {
  expect(verses('Navegação automática engajada! Indo para Mercúrio!')).toBe('Navegação automática engajada!\nIndo para Mercúrio!');
  const long = DIALOGUE.map((l) => l.text).find((text) => text.length > 60 && /[.!?] /.test(text))!;
  expect(verses(long)).not.toContain('\n');
  for (const { text } of DIALOGUE) expect(verses(text).length).toBe(text.length);
});

test('a NOVA-22 tem uma expressão para cada humor', () => {
  const moods: Mood[] = ['normal', 'excited', 'curious', 'surprised', 'warning', 'happy', 'alert'];
  expect(Object.keys(EYES).sort()).toEqual([...moods].sort());
  expect(new Set(Object.values(EYES)).size).toBe(moods.length);
});

test('cada mundo tem a sua noite, e o peso da letra segue a gravidade dele', () => {
  expect(Object.keys(NIGHT).sort()).toEqual(WORLDS.map((w) => w.id).sort());
  const byGravity = [...WORLDS].sort((a, b) => a.factor - b.factor).map(heft);
  expect(byGravity).toEqual([...byGravity].sort((a, b) => a - b));
  // A letra vai de 100 a 900, e o placar ainda engorda 320 a cada ponto.
  expect(byGravity[0]).toBeGreaterThanOrEqual(100);
  expect(Math.max(...byGravity)).toBeLessThanOrEqual(900);
});

test('toda letra grande sabe onde a tinta começa', () => {
  const first = ['VioletNova', 'Dificuldade', 'Músicas', 'Créditos', ...WORLDS.map((w) => w.name), ...'0123456789'].map((text) => text[0]);
  for (const letter of first) expect(BEARING[letter]).toBeNumber();
});
