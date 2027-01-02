import { describe, expect, test } from 'bun:test';
import { DIALOGUE } from '../src/data/dialogue';
import { FACTS } from '../src/data/facts';
import { at, TALK } from '../src/data/talk';
import { worldOf, WORLDS } from '../src/data/worlds';

/** A chegada aparece na viagem; as curiosidades, no balão da NOVA-22, em pleno voo. */
const texts = WORLDS.flatMap(({ id }) => [FACTS[id].arrival, ...FACTS[id].facts]);

describe('curiosidades e textos de chegada', () => {
  test('cada mundo tem pelo menos sete curiosidades', () => {
    expect(WORLDS.filter(({ id }) => FACTS[id].facts.length < 7)).toEqual([]);
  });

  test('cada texto se entende sozinho: diz de que mundo fala', () => {
    for (const { id, name } of WORLDS) {
      const named = new RegExp(`\\b${name}\\b`, 'i');
      expect([FACTS[id].arrival, ...FACTS[id].facts].filter((text) => !named.test(text))).toEqual([]);
    }
  });

  test('têm até 110 letras, para dar tempo de ler', () => {
    expect(texts.filter((text) => text.length > 110)).toEqual([]);
  });

  test('não se repetem', () => {
    expect(texts.filter((text, i) => texts.indexOf(text) !== i)).toEqual([]);
  });

  // O ₂ de CO₂ e o espaço fino, por exemplo, faltam em muitas fontes.
  test('usam só letras que toda fonte tem', () => {
    expect(texts.filter((text) => !/^[\w À-ÿ\u00a0.,:;!?%°()“”/−-]+$/.test(text))).toEqual([]);
  });

  test('escrevem número como no Brasil e não o separam da unidade', () => {
    expect(texts.filter((text) => /\d\.\d{1,2}(?!\d)/.test(text))).toEqual([]);
    expect(texts.filter((text) => /\d (?:%|°|k?m\b|cm\b|h\b|min\b|mil|horas|dias|anos|vezes|graus)|\u00a0h \d/.test(text))).toEqual([]);
  });

  test('estão em docs/ciencia.md, com a fonte ao lado', async () => {
    const doc = await Bun.file(new URL('../docs/ciencia.md', import.meta.url)).text();
    const rows = doc.split('\n').filter((row) => row.includes('](https://'));
    expect(texts.filter((text) => !rows.some((row) => row.includes(text.replaceAll('\u00a0', ' '))))).toEqual([]);
  });
});

test('a conversa tem uma fala da NOVA-22 para cada uma das dez gravações, e a ação fica fora da fala', () => {
  expect(DIALOGUE.filter(({ who }) => who === 'nova').length).toBe(10);
  for (const { text, action } of DIALOGUE) expect(text + (action ?? '')).not.toMatch(/[[\]]/);
});

describe('falas da NOVA-22', () => {
  const [terra, marte, lua] = [worldOf('terra'), worldOf('marte'), worldOf('lua')];

  test('a preposição combina com o nome do mundo', () => {
    expect([at(marte), at(lua)]).toEqual(['em Marte', 'na Lua']);
    expect([TALK.travel(marte).text, TALK.travel(lua).text]).toEqual(['Entrando na órbita de Marte!', 'Entrando na órbita da Lua!']);
    expect([TALK.goal(marte).text, TALK.goal(lua).text].map((text) => text.split('! ')[1])).toEqual(['Indo para Marte!', 'Indo para a Lua!']);
    expect([TALK.again(marte).text, TALK.again(lua).text]).toEqual(['Reabastecendo e retornando a Marte...', 'Reabastecendo e retornando à Lua...']);
  });

  test('a gravidade é a do mundo', () => {
    expect([terra, lua, worldOf('jupiter')].map((world) => TALK.gravity(world).text)).toEqual([
      'Gravidade na Terra: 100%. É com ela que vamos comparar as outras.',
      'Gravidade na Lua: cerca de 16% da Terra',
      'Gravidade em Júpiter: cerca de 240% da Terra',
    ]);
  });

  test('a batida conta as vidas que restam, e a arma ensina o comando de quem joga', () => {
    expect(TALK.hit(3).text).toBe('Integridade do casco comprometida!');
    expect(TALK.hit(2).text).toEndWith('! Duas vidas restantes!');
    expect(TALK.hit(1).text).toEndWith('! Última vida restante!');
    expect(TALK.weapon(false).text).toEndWith('Pressione W para usar.');
    expect(TALK.weapon(true).text).toEndWith('Toque no botão de atirar.');
  });
});
