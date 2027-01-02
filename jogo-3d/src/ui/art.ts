import type { World, WorldId } from '../data/worlds';
import type { Mood } from '../flow/types';
import { el, svg } from './dom';

/** O peso da letra grande é o peso das coisas naquele mundo: fina na Lua, normal na Terra, grossa em Júpiter. */
export const heft = ({ factor }: World): number => Math.round(200 + 200 * factor);

/** O céu de cada mundo, quase preto, em RGB. É só com ele que se escurece em volta da letra. */
export const NIGHT: Record<WorldId, string> = {
  terra: '3 14 32',
  mercurio: '0 0 0',
  venus: '28 11 1',
  marte: '34 11 6',
  jupiter: '29 8 5',
  saturno: '26 16 4',
  lua: '0 0 0',
  urano: '1 25 35',
  netuno: '2 10 28',
};

/**
 * Folga entre a caixa da letra grande e a tinta dela, em partes do corpo: é a tinta que encosta na margem. O gancho do
 * J passa da caixa para a esquerda, e a folga dele é negativa: a medida é a do peso de Júpiter, o único nome com ele.
 */
export const BEARING: Record<string, number> = {
  0: 0.04, 1: 0.12, 2: 0.03, 3: 0.07, 4: 0.02, 5: 0.045, 6: 0.055, 7: 0.055, 8: 0.075, 9: 0.055,
  C: 0.045, D: 0.085, J: -0.17, L: 0.086, M: 0.049, N: 0.08, S: 0.038, T: 0.01, U: 0.076, V: 0.006,
};

/** A NOVA-22 vista de cima, com o nariz para o alto. Serve de vida no placar e de lugar na linha da viagem. */
const JET = 'M12 .5 13.6 6.5 14.1 9.2 21.6 15.4V18H15V19L18 21.4V23.2L12 22.4 6 23.2V21.4L9 19V18H2.4V15.4L9.9 9.2 10.4 6.5Z';
export const jet = (name = ''): SVGSVGElement => svg(name, '0 0 24 24', `<path class="cheio" d="${JET}"/>`);
/** Uma vida. São dois desenhos: o casco cai, enche e respira por cima do contorno, que fica parado com a sombra. */
const life = () => el('span', 'vida', svg('contorno', '0 0 24 24', `<path d="${JET}"/>`), jet('casco'));
/** As vidas: cheias as que restam e, das outras, só o contorno. */
export const fleet = (lives: number, max: number): HTMLElement[] =>
  Array.from({ length: max }, (_, i) => {
    const node = life();
    node.classList.toggle('vazia', i >= lives);
    return node;
  });

/** O botão de pausa. A largura das barras e a do vão vêm do estilo. */
export function bars(): SVGSVGElement {
  const node = svg('barras', '0 0 11 18', '<path class="cheio" d="M0 0H3V18H0ZM8 0H11V18H8Z"/>');
  node.setAttribute('preserveAspectRatio', 'none');
  return node;
}

/** A volta ao voo, no lugar das barras. */
export const play = (): SVGSVGElement => svg('', '0 0 14 18', '<path class="cheio" d="M0 0 14 9 0 18Z"/>');
/** A faixa que toca: as mesmas duas barras, no tamanho do texto. */
export const playing = (): SVGSVGElement => svg('toca', '0 0 24 24', '<path stroke-width="3" stroke-linecap="butt" d="M8 6V18M16 6V18"/>');

const SPEAKER = 'M3 9.5V14.5H7L12 19V5L7 9.5Z';
export const speaker = (): SVGSVGElement =>
  svg('', '0 0 24 24', `<path d="${SPEAKER}"/><path class="ligado" d="M15.8 9.2a4.2 4.2 0 0 1 0 5.6M18.6 6.4a8.2 8.2 0 0 1 0 11.2"/><path class="mudo" d="M16 9.5 21 14.5M21 9.5 16 14.5"/>`);

/** Arcos em volta do botão de tiro, um para cada segundo de arma. */
export const ARCS = 10;
export function ring(): SVGSVGElement {
  const at = (degrees: number) => {
    const turn = (degrees * Math.PI) / 180;
    return `${(38 * Math.sin(turn)).toFixed(2)} ${(-38 * Math.cos(turn)).toFixed(2)}`;
  };
  const arcs = Array.from({ length: ARCS }, (_, i) => `<path d="M${at(36 * i + 4)}A38 38 0 0 1 ${at(36 * i + 32)}"/>`);
  return svg('', '-40 -40 80 80', `<g stroke-width="3">${arcs.join('')}</g>`);
}

/** Os olhos da NOVA-22 em cada humor. */
export const EYES: Record<Mood, string> = {
  normal: '<path stroke-width="3.6" d="M-5.5-4V2M5.5-4V2"/>',
  excited: '<path stroke-width="2.7" d="M-9-5-4-1-9 3M9-5 4-1 9 3"/>',
  curious: '<path stroke-width="3.6" d="M-4-6.5V1"/><circle cx="6.5" cy="-3" r="3.9" stroke-width="2.3"/>',
  surprised: '<g stroke-width="2.3"><circle cx="-6.2" cy="-1.5" r="3.9"/><circle cx="6.2" cy="-1.5" r="3.9"/></g>',
  warning: '<path stroke-width="3.4" d="M-9.2-1H-3.7M3.7-1H9.2"/>',
  happy: '<path stroke-width="2.8" d="M-9.6.8a3.5 4 0 0 1 7 0M2.6.8a3.5 4 0 0 1 7 0"/>',
  alert: '<path stroke-width="3.4" d="M-5-8.5V0M5-8.5V0M-5 5.9V6M5 5.9V6"/>',
};
/** O rosto da NOVA-22: um anel e dois olhos. Curiosa, ela inclina a cabeça. */
export const face = (mood: Mood): SVGSVGElement =>
  svg('nova', '-20 -20 40 40', `<g${mood === 'curious' ? ' transform="rotate(12)"' : ''}><circle r="17"/><g class="olhos">${EYES[mood]}</g></g>`);
/** A Violet: o mesmo anel, com orelhas de gata. */
export const cat = (): SVGSVGElement =>
  svg('nova', '-20 -20 40 40', '<path d="M-12-12-13.5-20.5-5.5-16.1A17 17 0 0 1 5.5-16.1L13.5-20.5 12-12A17 17 0 1 1-12-12Z"/><path stroke-width="3.6" d="M-5.5-3V1M5.5-3V1"/>');
