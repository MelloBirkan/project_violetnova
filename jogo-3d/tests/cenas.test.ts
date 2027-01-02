import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { DIALOGUE } from '../src/data/dialogue';
import { WORLDS } from '../src/data/worlds';
import type { Screen } from '../src/flow/types';
import { openAt, planetAt, visorAt } from '../src/scenes/cabin';
import { ARC } from '../src/scenes/planet';
import { BODIES } from '../src/scenes/planets';
import { bodyAt, roomFor, WIDE, type Box } from '../src/scenes/room';
import { keyOf, type Moment, neededBy, paceOf } from '../src/scenes/scenes';
import { ACTS, TURNS } from '../src/scenes/talk';
import { arrival } from '../src/scenes/travel';

const FOLDER = `${import.meta.dir}/../public/cenas/`;
const kilobytes = (...files: string[]) => files.reduce((sum, f) => sum + statSync(FOLDER + f).size, 0) / 1024;
const SCREENS = [[320, 568], [390, 844], [667, 375], [844, 390], [1024, 768], [1280, 720], [1920, 1080], [2560, 1440]] as const;

describe('a cena de cada tela', () => {
  const calm: Moment = { met: false, ending: false, resting: false };
  test('o voo não tem cena e não guarda nenhuma na memória', () => {
    expect(keyOf('flight', 'marte')).toBeUndefined();
    expect(keyOf('over', 'marte')).toBeUndefined();
    expect(neededBy({ id: 'flight', paused: null }, 'marte', calm)).toEqual([]);
    expect(neededBy({ id: 'flight', paused: null }, 'marte', { ...calm, ending: true })).toEqual([]);
  });

  test('a viagem começa a chegar antes de a cabine aparecer', () => {
    const leaving = { id: 'leaving', to: 'jupiter', time: 0 } as unknown as Screen;
    expect(neededBy(leaving, 'marte', calm)).toEqual(['travel:jupiter']);
    expect(neededBy({ id: 'dialogue', line: 0, typed: 0 }, 'terra', calm)).toContain('travel:terra');
    expect(neededBy({ id: 'over', score: 0, best: 0, isNew: false, retry: true }, 'lua', calm)).toContain('travel:lua');
  });

  test('a vitória só ocupa a memória quando o voo de Netuno está acabando', () => {
    expect(neededBy({ id: 'flight', paused: null }, 'netuno', calm)).toEqual([]);
    expect(neededBy({ id: 'flight', paused: null }, 'netuno', { ...calm, ending: true })).toEqual(['victory:']);
  });

  test('uma pausa curta não traz a cena do menu', () => {
    const pause = { id: 'flight', paused: { cursor: 0, options: [] } } as const;
    expect(neededBy(pause, 'lua', calm)).toEqual([]);
    expect(neededBy(pause, 'lua', { ...calm, resting: true })).toEqual(['space:']);
  });

  test('só as cenas paradas andam mais devagar, e a vitória só depois da volta da nave', () => {
    expect([0, 5, 30, 90].map((quiet) => paceOf('space:', quiet))).toEqual([0, 1 / 30, 1 / 30, 1 / 15]);
    expect([5, 16, 18, 90].map((quiet) => paceOf('victory:', quiet))).toEqual([0, 0, 1 / 30, 1 / 15]);
    for (const key of ['travel:marte', 'talk:', undefined] as const) expect(paceOf(key, 90)).toBe(0);
  });

  test('os filmes da conversa só vêm para quem ainda não a viu, ou pediu para ver', () => {
    const menu = { id: 'menu', cursor: 0, options: [] } as const;
    expect(neededBy({ id: 'opening' }, 'terra', calm)).toContain('talk:');
    expect(neededBy({ id: 'opening' }, 'marte', { ...calm, met: true })).not.toContain('talk:');
    expect(neededBy(menu, 'marte', { ...calm, met: true })).not.toContain('talk:');
    expect(neededBy({ id: 'dialogue', line: 0, typed: 0 }, 'marte', { ...calm, met: true })).toContain('talk:');
  });
});

describe('a tela central da cabine', () => {
  for (const [width, height] of SCREENS)
    test(`${width}x${height}: cabe inteira, e o texto cabe nela`, () => {
      const { left, top, right, bottom } = visorAt(width, height);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(top).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width);
      expect(bottom).toBeLessThanOrEqual(height);
      expect(right - left).toBeGreaterThan(230);
      // A fala da chegada mais comprida dá quatro linhas na menor letra da interface, 15 px com entrelinha de 1,34.
      expect(bottom - top).toBeGreaterThan(4 * 15 * 1.34);
    });
});

describe('o planeta na janela da cabine', () => {
  for (const [width, height] of [...SCREENS, [844, 330], [3440, 1440]] as const)
    test(`${width}x${height}: o disco inteiro cabe no vão, nos nove destinos`, () => {
      const open = openAt(width, height);
      for (const { id } of WORLDS) {
        const { size, flat = 1 } = BODIES[id];
        const { x, y, radius } = planetAt(width, height, size);
        // O raio de polo a polo é o que conta na altura, e sobra um fio de céu entre ele e o arco, que treme.
        expect(y - radius * flat).toBeGreaterThan(open.top + 1.5);
        expect(y + radius * flat).toBeLessThan(open.bottom - 1.5);
        expect(x - radius).toBeGreaterThan(open.left);
        expect(x + radius).toBeLessThan(open.right);
        // E não vira uma bolinha.
        expect(radius).toBeGreaterThan(0.25 * Math.min(open.bottom - open.top, width));
      }
    });

  test('ele só cresce, e nunca passa do tamanho da chegada', () => {
    for (let t = 0; t < 120; t += 0.5) {
      expect(arrival(t + 0.5)).toBeGreaterThan(arrival(t));
      expect(arrival(t)).toBeLessThan(1);
    }
    expect(arrival(2)).toBeGreaterThan(0.8);
  });
});

describe('a Violet e o texto', () => {
  const crosses = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  for (const [width, height] of SCREENS)
    test(`${width}x${height}: ela sai de trás das palavras e continua inteira na tela`, () => {
      // Deitada, a interface é uma coluna à esquerda; em pé, um título em cima e as opções embaixo.
      const texts: Box[] =
        width > height
          ? [{ left: 0.03 * width, top: 0.1 * height, right: 0.45 * width, bottom: 0.95 * height }]
          : [{ left: 0.05 * width, top: 0.04 * height, right: 0.9 * width, bottom: 0.2 * height }, { left: 0.05 * width, top: 0.6 * height, right: 0.7 * width, bottom: 0.95 * height }];
      const spot = roomFor({ x: 0.5, y: 0.5, size: 0.9 }, texts, width, height);
      const body = bodyAt(spot, width, height);
      for (const text of texts) expect(crosses(body, text)).toBe(false);
      // O laço e o respiro da câmera mexem com ela: encostada na beirada, o capacete sairia da tela.
      expect(Math.min(body.left, body.top, width - body.right, height - body.bottom)).toBeGreaterThan(9.5);
      expect(body.bottom - body.top).toBeGreaterThan(height * 0.24);
    });

  test('com o texto de ponta a ponta na metade de baixo, ela sobe para o lado do título', () => {
    const [width, height] = [844, 390];
    const texts: Box[] = [{ left: 59, top: 15, right: 352, bottom: 80 }, { left: 740, top: 8, right: 784, bottom: 52 }, { left: 59, top: 155, right: 784, bottom: 325 }];
    const body = bodyAt(roomFor({ x: 0.78, y: 0.56, size: 0.56 }, texts, width, height), width, height);
    for (const text of texts) expect(crosses(body, text)).toBe(false);
    expect(body.top).toBeGreaterThan(9.5);
    expect(body.bottom - body.top).toBeGreaterThan(110);
  });

  test('se as palavras ocupam a tela, ela sai de quadro em vez de encolher num canto', () => {
    for (const [width, height] of SCREENS) {
      const texts: Box[] = [{ left: 0.05 * width, top: 0.04 * height, right: 0.9 * width, bottom: 0.9 * height }];
      expect(bodyAt(roomFor({ x: 0.68, y: 0.25, size: 0.56 }, texts, width, height), width, height).left).toBeGreaterThan(width);
    }
  });

  test('sem texto por perto, ela fica onde a tela pediu', () => {
    const want = { x: 0.7, y: 0.5, size: 0.6 };
    expect(roomFor(want, [{ left: 0, top: 0, right: 200, bottom: 700 }], 1280, 720)).toEqual(want);
  });
});

test('cada fala da Violet tem o gesto dela', () => {
  expect(TURNS.map((i) => DIALOGUE[i].who)).toEqual(ACTS.map(() => 'violet'));
  expect(TURNS).toHaveLength(DIALOGUE.filter((line) => line.who === 'violet').length);
});

describe('os arquivos', () => {
  /** As caixas de um MP4, com o começo de cada uma. */
  function boxes(data: Buffer, from = 0, to = data.length): Map<string, number> {
    const found = new Map<string, number>();
    for (let at = from; at < to; at += data.readUInt32BE(at)) found.set(data.toString('latin1', at + 4, at + 8), at);
    return found;
  }

  for (const film of ['violet.mp4', 'ouve.mp4', ...ACTS])
    test(`${film}: mudo, H.264 e com o índice na frente, para o iPhone tocar sozinho`, () => {
      const data = readFileSync(FOLDER + film);
      const top = boxes(data);
      const index = data.subarray(top.get('moov')!, top.get('mdat')!).toString('latin1');
      expect(top.get('moov')!).toBeLessThan(top.get('mdat')!);
      expect(index).toContain('avc1');
      expect(index).toContain('vide');
      expect(index).not.toContain('soun');
    });

  test('todo mundo tem planeta, inteiro e leve, e os anéis de quem tem', () => {
    for (const { id } of WORLDS) {
      for (const file of [`${id}.webp`, `${id}-leve.webp`]) expect(existsSync(FOLDER + file)).toBe(true);
      expect(existsSync(`${FOLDER}${id}-aneis.webp`)).toBe(!!BODIES[id].ring);
    }
  });

  test('nenhuma cena passa do que pode baixar', () => {
    expect(kilobytes('violet.mp4', 'violet.webp', 'carmesim.webp', 'carmesim-leve.webp', 'carmesim-aneis.webp')).toBeLessThan(1250);
    expect(kilobytes('conversa.webp', 'ouve.mp4', ...ACTS)).toBeLessThan(3100);
    for (const { id } of WORLDS) {
      const night = id === 'terra' ? ['terra-noite.webp'] : [];
      expect(kilobytes('cabine.webp', `${id}.webp`, ...night)).toBeLessThan(900);
      expect(kilobytes('cabine-pe-leve.webp', `${id}-leve.webp`, ...night)).toBeLessThan(450);
    }
  });

  test('os números que também estão em scripts/cenas.py são os mesmos', () => {
    const script = readFileSync(`${import.meta.dir}/../scripts/cenas.py`, 'utf8');
    const numbers = (name: string) => script.match(new RegExp(`^${name} = (.+?)(?:  #.*)?$`, 'm'))![1].split(', ').map(Number);
    const [, , wide, high] = numbers('X, Y, W, H');
    expect(WIDE).toBe(wide / high);
    expect(numbers('ARC')).toEqual([ARC]);
    expect(numbers('URANUS_RING')).toEqual([...BODIES.urano.ring!]);
    // As células do mapa da vitória, na ordem da viagem; Netuno tem o dele.
    const cells = script.match(/cells = \[\]\n\s+for name in \((.+)\):/)![1].replaceAll("'", '').split(', ');
    expect(cells).toEqual(WORLDS.map((w) => w.id as string).filter((id) => id !== 'netuno'));
  });
});
