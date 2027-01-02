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
