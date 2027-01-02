import { describe, expect, test } from 'bun:test';
import { along, bodyAt, laneFor, type Box, type Spot } from '../src/scenes/room';

const box = ([left, top, right, bottom]: readonly number[]): Box => ({ left, top, right, bottom }) as Box;
/** Textos e botões medidos no jogo, em pontos, e o lugar da Violet em cada tela. */
const OPENING: [number, number, Spot, number[][]][] = [
  [320, 568, { x: 0.5, y: 0.5, size: 0.96 }, [[20, 508, 214, 552], [266, 7, 310, 51], [20, 5, 253, 79]]],
  [390, 844, { x: 0.5, y: 0.5, size: 0.96 }, [[24, 758, 247, 802], [332, 57, 376, 101], [24, 52, 318, 145]]],
  [844, 390, { x: 0.585, y: 0.5, size: 0.62 }, [[59, 325, 267, 369], [751, 9, 795, 53], [59, 3, 357, 99]]],
  [1280, 720, { x: 0.552, y: 0.569, size: 0.62 }, [[56, 628, 446, 672], [1186, 37, 1230, 81], [55, 18, 599, 191]]],
];
const MENU: typeof OPENING = [
  [320, 568, { x: 0.535, y: 0.352, size: 0.579 }, [[20, 89, 300, 109], [266, 7, 310, 51], [20, 5, 253, 79], [20, 288, 214, 552]]],
  [390, 844, { x: 0.532, y: 0.388, size: 0.84 }, [[24, 152, 366, 172], [332, 57, 376, 101], [24, 52, 318, 145], [24, 538, 247, 802]]],
  [844, 390, { x: 0.71, y: 0.56, size: 0.72 }, [[59, 99, 419, 119], [751, 9, 795, 53], [59, 3, 357, 99], [59, 193, 428, 369]]],
  [1280, 720, { x: 0.735, y: 0.554, size: 0.72 }, [[56, 184, 576, 204], [1186, 37, 1230, 81], [55, 18, 599, 191], [56, 324, 330, 588], [56, 608, 641, 672]]],
];

describe('a nave que passa no fundo', () => {
  const clear = (width: number, height: number, spot: Spot, texts: Box[]) => {
    const violet = bodyAt(spot, width, height);
    const lane = laneFor(texts, violet, width, height);
    if (!lane) return false;
    const [w, h] = [violet.right - violet.left, violet.bottom - violet.top];
    // O capacete ocupa a parte de cima, à direita, da caixa dela.
    const helmet: Box = { left: violet.left + 0.4 * w, top: violet.top, right: violet.right, bottom: violet.top + 0.5 * h };
    for (let k = 0; k <= 1; k += 0.002) {
      const [x, y, size] = along(lane, k);
      const [rx, ry] = [size * height * 0.6, size * height * 0.42];
      for (const b of [helmet, ...texts]) expect(x * width + rx < b.left || x * width - rx > b.right || y * height + ry < b.top || y * height - ry > b.bottom).toBe(true);
    }
    // Começa e acaba fora da tela: ela não aparece nem some à vista.
    const [[x0, , s0], [x1, , s1]] = [along(lane, 0), along(lane, 1)];
    expect(x0 * width - s0 * height * 0.6).toBeGreaterThan(width);
    expect(x1 * width + s1 * height * 0.6).toBeLessThan(0);
    return true;
  };

  for (const [width, height, spot, texts] of OPENING)
    test(`${width}x${height}, abertura: passa, e nunca por trás do rosto nem de texto`, () => expect(clear(width, height, spot, texts.map(box))).toBe(true));

  for (const [width, height, spot, texts] of MENU)
    test(`${width}x${height}, menu: só passa se houver por onde`, () => expect(clear(width, height, spot, texts.map(box))).toBe(height > width));

  test('com texto na tela toda ela não passa', () => {
    const rows = Array.from({ length: 12 }, (_, i) => box([20, i * 48, 300, i * 48 + 30]));
    expect(laneFor(rows, bodyAt({ x: 0.9, y: 0.7, size: 0.25 }, 320, 568), 320, 568)).toBeUndefined();
  });
});
