import { afterEach, describe, expect, test } from 'bun:test';
import { loadSave, storeSave } from '../src/flow/save';
import type { Save } from '../src/flow/types';

const KEY = 'violetnova3d.jogo';
const FRESH: Save = { level: 'facil', control: 'segurar', last: 'terra', furthest: 'terra', best: {}, met: false, volumes: { musica: 0.8, efeitos: 0.8, vozes: 0.8 } };
const PLAYED: Save = { level: 'medio', control: 'toque', last: 'marte', furthest: 'saturno', best: { terra: 11, lua: 3 }, met: true, volumes: { musica: 1, efeitos: 0.35, vozes: 0 } };

/** O armazenamento do navegador, de mentira. */
function disk(items: Record<string, string> = {}): Record<string, string> {
  globalThis.localStorage = {
    getItem: (key: string) => items[key] ?? null,
    setItem: (key: string, value: string) => void (items[key] = value),
  } as Storage;
  return items;
}

afterEach(() => Reflect.deleteProperty(globalThis, 'localStorage'));

describe('progresso guardado', () => {
  test('quem nunca jogou começa do zero', () => {
    disk();
    expect(loadSave()).toEqual(FRESH);
  });

  test('o que foi guardado volta igual, numa chave só', () => {
    const items = disk({ 'violetnova3d.recorde': '27', 'violetnova3d.som': 'desligado' });
    storeSave(PLAYED);
    expect(loadSave()).toEqual(PLAYED);
    expect(items['violetnova3d.recorde']).toBe('27');
    expect(items['violetnova3d.som']).toBe('desligado');
    expect(Object.keys(items)).toHaveLength(3);
  });

  test('texto que não é um progresso vira jogo novo', () => {
    for (const text of ['', '{', 'null', 'true', '3', '"terra"', '[]', '[1,2]', '{}', '{"v":"1"}', JSON.stringify({ ...PLAYED, v: 2 }), JSON.stringify(PLAYED)]) {
      disk({ [KEY]: text });
      expect(loadSave()).toEqual(FRESH);
    }
  });

  test('um campo estragado não leva os outros junto', () => {
    const broken: [object, Partial<Save>][] = [
      [{ level: 'impossivel' }, { level: 'facil' }],
      [{ level: 'constructor' }, { level: 'facil' }],
      [{ level: null }, { level: 'facil' }],
      [{ control: 3 }, { control: 'segurar' }],
      [{ last: 'plutao' }, { last: 'terra' }],
      [{ last: undefined }, { last: 'terra' }],
      [{ furthest: 'sol' }, { furthest: 'marte' }],
      // O mais distante nunca fica atrás do mundo em que a partida começa.
      [{ furthest: 'terra' }, { furthest: 'marte' }],
      [{ best: null }, { best: {} }],
      [{ best: 'muito' }, { best: {} }],
      [{ best: [4, 5] }, { best: {} }],
      [{ best: { terra: -1, mercurio: 2.5, venus: '9', marte: null, lua: 3, plutao: 8 } }, { best: { lua: 3 } }],
      [{ met: 'sim' }, { met: false }],
      // Quem jogou antes de haver volumes, e volumes que não existem.
      [{ volumes: undefined }, { volumes: FRESH.volumes }],
      [{ volumes: 'alto' }, { volumes: FRESH.volumes }],
      [{ volumes: { musica: 1.2, efeitos: '1', vozes: null } }, { volumes: FRESH.volumes }],
      [{ volumes: { musica: 0, efeitos: -0.1, apito: 1 } }, { volumes: { musica: 0, efeitos: 0.8, vozes: 0.8 } }],
    ];
    for (const [change, expected] of broken) {
      disk({ [KEY]: JSON.stringify({ v: 1, ...PLAYED, ...change }) });
      expect(loadSave()).toEqual({ ...PLAYED, ...expected });
    }
  });

  test('sem armazenamento, o jogo segue', () => {
    const refuse = () => {
      throw new DOMException('negado', 'SecurityError');
    };
    // Não existe, existe mas recusa, e recusa já ao ser tocado.
    expect(loadSave()).toEqual(FRESH);
    expect(() => storeSave(PLAYED)).not.toThrow();
    globalThis.localStorage = { getItem: refuse, setItem: refuse } as unknown as Storage;
    expect(loadSave()).toEqual(FRESH);
    expect(() => storeSave(PLAYED)).not.toThrow();
    Object.defineProperty(globalThis, 'localStorage', { get: refuse, configurable: true });
    expect(loadSave()).toEqual(FRESH);
    expect(() => storeSave(PLAYED)).not.toThrow();
  });
});
