import { describe, expect, test } from 'bun:test';
import { FACTS } from '../src/data/facts';
import { TALK, type Talk } from '../src/data/talk';
import { WORLDS } from '../src/data/worlds';
import { Nova, TYPING } from '../src/flow/nova';
import { rng } from '../src/sim/rng';

const wait = (nova: Nova, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) nova.tick(1 / 60);
};
/** Ouve até o balão esvaziar e devolve os textos, na ordem. */
const listen = (nova: Nova): string[] => {
  const heard: string[] = [];
  for (let id = 0; heard.length < 50; nova.tick(1 / 60)) {
    if (!nova.message) return heard;
    if (nova.message.id !== id) heard.push(nova.message.text);
    id = nova.message.id;
  }
  throw new Error('a NOVA-22 não para de falar');
};
const notice = (text: string): Talk => ({ mood: 'normal', text });

describe('balão da NOVA-22', () => {
  test('a fala aparece a 30 letras por segundo e fica na tela conforme o tamanho', () => {
    const nova = new Nova(rng(1));
    const life = (text: string) => {
      nova.scene(notice(text));
      let seconds = 0;
      let complete = 0;
      for (; nova.message; seconds += 1 / 60) {
        if (!complete && nova.message.typed === text.length) complete = seconds;
        nova.tick(1 / 60);
      }
      return { complete, held: seconds - complete };
    };
    const short = life('a'.repeat(30));
    const long = life('a'.repeat(150));
    expect(short.complete).toBeCloseTo(30 / TYPING, 1);
    expect(long.complete).toBeCloseTo(150 / TYPING, 1);
    // Com o tempo de digitar, dá umas 15 letras por segundo e mais um segundo de folga.
    expect(short.held).toBeCloseTo(2, 1);
    expect(long.held).toBeCloseTo(6, 1);
  });

  test('cada fala nova tem um número novo, mesmo com o texto igual', () => {
    const nova = new Nova(rng(1));
    nova.scene(TALK.blast);
    const { id } = nova.message!;
    nova.scene(TALK.blast);
    expect(nova.message!.id).not.toBe(id);
    expect(nova.message!.typed).toBe(0);
  });

  test('cada módulo de dados rende uma curiosidade do mundo, e nenhuma se repete antes de saírem todas', () => {
    for (const { id } of WORLDS) {
      const facts = [...FACTS[id].facts].sort();
      const nova = new Nova(rng(7));
      for (let round = 0; round < 2; round++) {
        const heard = facts.flatMap(() => {
          nova.give(id);
          nova.tick(0);
          expect(nova.message!.mood).toBe('curious');
          return listen(nova);
        });
        expect(heard.sort()).toEqual(facts);
      }
    }
  });

  test('a ordem das curiosidades é sorteada', () => {
    const first = new Set<string>();
    for (let seed = 1; seed <= 150; seed++) {
      const nova = new Nova(rng(seed));
      nova.give('saturno');
      nova.tick(0);
      first.add(nova.message!.text);
    }
    expect(first.size).toBe(FACTS.saturno.facts.length);
  });

  test('perigo interrompe a curiosidade, que volta inteira depois', () => {
    const nova = new Nova(rng(3));
    nova.give('terra');
    nova.tick(0);
    const tip = nova.message!.text;
    wait(nova, 0.5);
    nova.now(TALK.hit(1));
    expect(nova.message!.text).toBe(TALK.hit(1).text);
    expect(listen(nova)).toEqual([TALK.hit(1).text, tip]);
  });

  test('perigo apaga o aviso que esperava: já é notícia velha', () => {
    const nova = new Nova(rng(3));
    nova.say(TALK.life);
    nova.tick(0);
    nova.say(TALK.blast);
    nova.now(TALK.hit(1));
    expect(listen(nova)).toEqual([TALK.hit(1).text]);
  });

  test('curiosidade que já apareceu inteira não volta', () => {
    const nova = new Nova(rng(3));
    nova.give('terra');
    nova.tick(0);
    wait(nova, nova.message!.text.length / TYPING + 0.1);
    nova.now(TALK.hit(2));
    expect(listen(nova)).toEqual([TALK.hit(2).text]);
  });

  test('aviso interrompe curiosidade e espera outro aviso; só o mais novo espera', () => {
    const nova = new Nova(rng(3));
    nova.give('marte');
    nova.tick(0);
    const tip = nova.message!.text;
    nova.say(TALK.life);
    nova.tick(1 / 60);
    expect(nova.message!.text).toBe(TALK.life.text);
    nova.say(TALK.blast);
    nova.say(TALK.unarmed);
    expect(listen(nova)).toEqual([TALK.life.text, TALK.unarmed.text, tip]);
  });

  test('o mesmo aviso não se repete enquanto está na tela', () => {
    const nova = new Nova(rng(3));
    for (let i = 0; i < 5; i++) {
      nova.say(TALK.blast);
      nova.tick(0.1);
    }
    expect(listen(nova)).toEqual([TALK.blast.text]);
  });

  test('uma chuva de módulos de dados não vira uma fila sem fim', () => {
    const nova = new Nova(rng(3));
    for (let i = 0; i < 20; i++) nova.give('jupiter');
    nova.tick(0);
    expect(listen(nova)).toHaveLength(2);
  });

  test('cena nova cala o que esperava, e a curiosidade interrompida continua por contar', () => {
    const nova = new Nova(rng(3));
    nova.give('venus');
    nova.give('venus');
    nova.tick(0);
    const tip = nova.message!.text;
    nova.say(TALK.life);
    nova.scene(TALK.over);
    expect(listen(nova)).toEqual([TALK.over.text]);
    nova.give('venus');
    nova.tick(0);
    expect(nova.message!.text).toBe(tip);
    nova.scene(null);
    expect(nova.message).toBeNull();
  });
});
