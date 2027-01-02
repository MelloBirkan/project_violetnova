/** Um pedaço da tela, em pontos de CSS. */
export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Centro, em frações da tela, e tamanho, em frações do maior quadro da Violet que cabe nela. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** Largura do quadro da Violet quando ele tem 1 de altura, e quanto dele o corpo ocupa. O par, W e H, está em scripts/cenas.py. */
export const WIDE = 976 / 848;
const BODY = { x: 0.9, y: 0.9 };
/** Respiro entre ela e o texto, e entre ela e a beirada da tela. */
const GAP = 10;
/** O menor tamanho em que ela ainda é a Violet, e não uma figurinha num canto. */
const LEAST = 0.25;

/** Altura, em pontos, do maior quadro que cabe na tela. */
export const tallest = (width: number, height: number) => Math.min(height, width / WIDE);

export function bodyAt({ x, y, size }: Spot, width: number, height: number): Box {
  const h = (size * tallest(width, height) * BODY.y) / 2;
  const w = (h * WIDE * BODY.x) / BODY.y;
  return { left: x * width - w, right: x * width + w, top: y * height - h, bottom: y * height + h };
}

/**
 * Onde a Violet cabe sem ficar atrás de texto: o lugar pedido ou, se alguma palavra passa por ali, o mais parecido
 * com ele. Perder tamanho pesa mais que andar.
 */
export function roomFor(want: Spot, texts: readonly Box[], width: number, height: number): Spot {
  const free = (spot: Spot) => {
    const b = bodyAt(spot, width, height);
    return texts.every((t) => b.right <= t.left - GAP || b.left >= t.right + GAP || b.bottom <= t.top - GAP || b.top >= t.bottom + GAP);
  };
  if (free(want)) return want;
  // Sem lugar nenhum, ela sai de quadro pela direita.
  let best: Spot = { ...want, x: 1 + (0.6 * WIDE * want.size * tallest(width, height)) / width };
  let least = Infinity;
  for (let size = want.size; size >= LEAST; size *= 0.94) {
    const half = bodyAt({ x: 0, y: 0, size }, width, height);
    const [mx, my] = [Math.min(0.5, (half.right + GAP) / width), Math.min(0.5, (half.bottom + GAP) / height)];
    for (let i = 0; i <= 24; i++) {
      for (let j = 0; j <= 24; j++) {
        const spot = { x: mx + (i / 24) * (1 - 2 * mx), y: my + (j / 24) * (1 - 2 * my), size };
        const cost = (1 - size / want.size) * 1.6 + Math.hypot(spot.x - want.x, spot.y - want.y);
        if (cost < least && free(spot)) [best, least] = [spot, cost];
      }
    }
  }
  return best;
}

/** Um ponto da passagem da nave: o lugar, em frações da tela, e o comprimento dela ali, em frações da altura. */
export type Point = readonly [x: number, y: number, size: number];
export interface Lane {
  readonly from: Point;
  readonly to: Point;
}

/** Onde o capacete fica na caixa da Violet, e onde fica o resto dela, que esconde a nave mas pode ter uma passando por trás. */
const HELMET = [0.36, 0, 1, 0.53] as const;
const BODY_PART = [0.1, 0.4, 1, 1] as const;
/** Quanto a nave ocupa em volta do meio dela, com o jato, em comprimentos. */
const WING = { x: 0.68, y: 0.46 };
/** Respiro entre ela e o resto: de lado é maior, porque o item escolhido anda para a direita. */
const AIR = { x: 44, y: 9 };
/** Comprimento dela na ponta de perto, em partes do lado menor da tela, e quanto disso ela tem na de longe. */
const NEAR = [0.24, 0.2, 0.16, 0.13, 0.105];
const AWAY = 0.6;
/** Parte da passagem em que ela aparece inteira, no mínimo: com menos que isso seria só um bico que entra e sai. */
const LEAST_SEEN = 0.35;
/** Pontos medidos ao longo de uma passagem. */
const STEPS = Array.from({ length: 21 }, (_, i) => i / 20);
/** Alturas em que ela tenta entrar e sair. Lá em cima ficam o relógio e o recorte do telefone. */
const GRID = Array.from({ length: 23 }, (_, i) => 0.1 + i * 0.04);

/** O ponto em que a nave está, com `k` de 0 a 1. De longe para perto, ela anda cada vez mais depressa na tela. */
export function along({ from, to }: Lane, k: number): Point {
  const size = 1 / ((1 - k) / from[2] + k / to[2]);
  const w = (k * size) / to[2];
  return [from[0] + (to[0] - from[0]) * w, from[1] + (to[1] - from[1]) * w, size];
}

/**
 * Por onde a nave pode passar sem ficar atrás de palavra, de botão nem do rosto da Violet: entra pela direita, de longe,
 * e sai pela esquerda, mais perto. Entre as que servem, aquela em que ela mais aparece. Se nenhuma serve, ela não passa.
 */
export function laneFor(texts: readonly Box[], violet: Box, width: number, height: number): Lane | undefined {
  const [w, h] = [violet.right - violet.left, violet.bottom - violet.top];
  const part = ([l, t, r, b]: readonly number[]): Box => ({ left: violet.left + l * w, top: violet.top + t * h, right: violet.left + r * w, bottom: violet.top + b * h });
  const body = part(BODY_PART);
  // Fora da tela não há o que esconder.
  const walls = [part(HELMET), ...texts].filter((b) => b.right > 0 && b.left < width && b.bottom > 0 && b.top < height);
  const shows = ([x, y, size]: Point) => x > 0 && x < 1 && y > WING.y * size && y < 1 - WING.y * size && !(x * width > body.left && x * width < body.right && y * height > body.top && y * height < body.bottom);
  /** O espaço, em pontos, entre a nave em `point` e o que estiver mais perto. Negativo quando encosta. */
  const room = ([x, y, size]: Point) => {
    const [cx, cy, l] = [x * width, y * height, size * height];
    return walls.reduce((least, b) => Math.min(least, Math.max(Math.max(b.left - cx, cx - b.right) - WING.x * l - AIR.x, Math.max(b.top - cy, cy - b.bottom) - WING.y * l - AIR.y)), 60);
  };
  let best: Lane | undefined;
  let most = 0;
  for (const length of NEAR) {
    const near = (length * Math.min(width, height)) / height;
    const far = near * AWAY;
    const out = (size: number) => (WING.x * size * height) / width;
    for (const start of GRID) {
      const from: Point = [1 + out(far), start, far];
      for (const end of GRID) {
        const to: Point = [-out(near), end, near];
        // Ela só sobe, e pouco: descendo, pareceria cair, e muito inclinada, pegar um elevador.
        const climb = ((from[1] - to[1]) * height) / ((from[0] - to[0]) * width);
        if (climb < -0.02 || climb > 0.3) continue;
        const points = STEPS.map((k) => along({ from, to }, k));
        const seen = points.filter(shows).length / points.length;
        const worth = seen * Math.sqrt(length);
        if (seen < LEAST_SEEN || worth + 0.06 <= most) continue;
        let clear = 60;
        for (const point of points) if ((clear = Math.min(clear, room(point))) < 0) break;
        if (clear >= 0 && worth + 0.001 * clear > most) [best, most] = [{ from, to }, worth + 0.001 * clear];
      }
    }
  }
  return best;
}

/** Onde a interface tem um texto, um botão ou um desenho agora. */
export function textBoxes(): Box[] {
  const ui = document.getElementById('ui');
  if (!ui) return [];
  // O botão de seguir em frente cobre a tela toda e não esconde nada.
  const boxes: Box[] = Array.from(ui.querySelectorAll('button, [role=img]'), (b) => b.getBoundingClientRect()).filter((b) => b.width < innerWidth);
  // Os traços dos lados do escolhido são do CSS: não aparecem como texto.
  for (const e of ui.querySelectorAll('.aqui .alvo')) {
    const { left, top, right, bottom } = e.getBoundingClientRect();
    const reach = -parseFloat(getComputedStyle(e, '::after').right);
    boxes.push({ left: left - reach, top, right: right + reach, bottom });
  }
  const range = document.createRange();
  const walk = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    // Texto só para o leitor de tela mora numa caixa de um ponto.
    if (!node.textContent!.trim() || node.parentElement!.offsetWidth < 2) continue;
    range.selectNodeContents(node);
    boxes.push(range.getBoundingClientRect());
  }
  // Com a letra do aparelho grande a tela pode rolar, e o texto passa por qualquer altura.
  const screen = ui.firstElementChild;
  return screen && screen.scrollHeight > screen.clientHeight + 1 ? boxes.map(({ left, right }) => ({ left, right, top: -Infinity, bottom: Infinity })) : boxes;
}
