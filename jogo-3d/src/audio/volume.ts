import { NORMAL } from '../data/volumes';

/**
 * Volume de cada som, medido com todos juntos. A música fica bem à frente do motor; o que acontece no voo (batida, tiro,
 * item) passa um pouco por cima dela, e os sons do menu e as letras ficam abaixo.
 */
export const VOLUME = {
  music: 1.22,
  voice: 0.83,
  thrust: 0.28,
  engine: 0.1,
  air: 0.08,
  hit: 0.44,
  explosion: 1.02,
  drop: 0.3,
  chips: 3.4,
  crumble: 2,
  bell: 0.35,
  item: 0.28,
  weapon: 0.2,
  shot: 0.4,
  shield: 0.12,
  warn: 0.35,
  menu: 0.2,
  type: 0.06,
};

/** O ganho de um volume da pausa. O ouvido não é uma régua: com esta curva, metade da linha soa perto da metade. Cheio, são 3 dB a mais. */
export const gainOf = (volume: number): number => (volume / NORMAL) ** 1.6;
