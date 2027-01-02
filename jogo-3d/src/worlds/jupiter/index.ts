import { Color } from 'three';
import type { MakeWorld } from '../types';
import { Assets } from '../kit/assets';
import { CloudBanks, CloudSea, Spray, Weather, type Flock, type Tone } from '../kit/clouds';
import { Air, PlateSky } from '../kit/sky';
import { AMONG, Towers } from './gates';
import { HI } from './volume';

/** As cores de Júpiter, medidas no quadro-alvo: do vinho fundo à laranja, ao ocre e ao creme. Da sombra à luz cheia. */
const TONES: Tone[] = [
  { at: 0, light: [[0.022, 0.007, 0.007], [0.075, 0.02, 0.013], [0.24, 0.063, 0.025], [0.46, 0.13, 0.048], [0.75, 0.24, 0.085]] },
  { at: 0.36, light: [[0.04, 0.013, 0.01], [0.14, 0.041, 0.018], [0.48, 0.145, 0.042], [0.98, 0.345, 0.1], [1.6, 0.66, 0.21]] },
  { at: 0.6, light: [[0.05, 0.019, 0.013], [0.17, 0.064, 0.033], [0.57, 0.225, 0.09], [1.2, 0.56, 0.22], [2.1, 1.12, 0.5]] },
  { at: 1, light: [[0.055, 0.027, 0.021], [0.2, 0.096, 0.067], [0.56, 0.29, 0.172], [1.5, 0.87, 0.51], [3.5, 2.35, 1.5]] },
];

/** De 400 que tentei, uma das que deixam mais redemoinhos à mostra entre as nuvens. */
export const SEED = 296;
/** O lado esquerdo do voo mostra a face em sombra das nuvens (`-e`), o direito a face ao sol (`-d`). */
const left = (...names: string[]) => ({ left: names.map((n) => `${n}-e`), right: [] });
const right = (...names: string[]) => ({ left: [], right: names.map((n) => `${n}-d`) });
const both = (...names: string[]) => ({ ...left(...names), right: right(...names).right });
/** À esquerda as nuvens se amontoam; à direita o tapete fica aberto, com os redemoinhos à mostra, e elas voltam mais longe. */
export const FLOCKS: Flock[] = [
  // Torres de cúmulo, longe. De vez em quando um relâmpago acende uma delas por dentro.
  { ...both('torre-1', 'torre-2'), every: 90, away: [45, 130], width: [42, 74], base: [-9, -4], tone: [0.7, 1], light: 1.08, cover: 1, near: [20, 50], storm: [3.8, 4.4, 6.8] },
  // Montes grandes, afastados, e menores ladeando o voo.
  { ...left('monte-1', 'monte-2', 'monte-4'), every: 34, away: [32, 110], width: [34, 66], base: [-4, -1.5], tone: [0.62, 0.98], light: 1.05, cover: 1, near: [12, 34] },
  { ...right('monte-1', 'monte-2', 'monte-4'), every: 34, away: [62, 130], width: [34, 66], base: [-4, -1.5], tone: [0.62, 0.98], light: 1.05, cover: 1, near: [12, 34] },
  { ...left('monte-1', 'monte-2', 'monte-3'), every: 26, away: [8, 30], width: [15, 30], base: [-2.2, -0.9], tone: [0.55, 0.97], light: 1.08, cover: 0.97, near: [6, 24] },
  { ...right('monte-1', 'monte-2', 'monte-3'), every: 58, away: [9, 40], width: [14, 26], base: [-2.2, -0.9], tone: [0.55, 0.97], light: 1.08, cover: 0.97, near: [6, 24] },
  // Brotos de couve-flor da cor do tapete, baixos e espalhados.
  { ...both('monte-2', 'monte-3', 'monte-4'), every: 21, away: [5.8, 48], width: [5, 12], base: [-1.3, -0.7], tone: [0.3, 0.55], light: 0.95, cover: 1, near: [4, 14] },
  // Bancos de névoa dos lados.
  { ...left('nevoa-1', 'nevoa-2'), every: 20, away: [5.6, 45], width: [20, 42], base: [-1.5, -0.5], tone: [0.8, 0.94], light: 1.3, cover: 0.75, near: [8, 26] },
  { ...right('nevoa-1', 'nevoa-2'), every: 48, away: [5.6, 60], width: [20, 42], base: [-1.5, -0.5], tone: [0.8, 0.94], light: 1.3, cover: 0.75, near: [8, 26] },
  // Bancos macios que passam rente à câmera, embaixo e dos lados.
  { ...both('nevoa-1', 'monte-3'), every: 14, away: [6, 15], width: [15, 30], base: [-1.4, 0], tone: [0.8, 0.98], light: 1.2, cover: 0.85, near: [4, 15] },
  // Farrapos que passam perto e dão a velocidade.
  { left: ['farrapo-1', 'farrapo-2', 'farrapo-3'], right: ['farrapo-1', 'farrapo-2', 'farrapo-3'], every: 17, away: [5.6, 13], width: [6, 13], base: [0.5, 9], tone: [0.95, 0.95], light: 1.6, cover: 0.3, near: [3, 10] },
];

export const make: MakeWorld = (tier) => {
  const assets = new Assets('mundos/jupiter');
  const air = new Air({ clear: 40, gone: 400, curve: 1.2 });
  const weather = new Weather(tier, assets, air, TONES, FLOCKS, SEED);
  const sea = new CloudSea(weather, {
    size: [256, 512],
    relief: [-2, 4],
    detail: [24, 0.5],
    swirl: 0.4,
    veil: { height: 1.1, run: [0.8, 1.5], tone: 0.97, light: 0.72, cover: [-0.02, -0.14] },
    lean: [0.16, 0.1],
  });
  const banks = new CloudBanks(weather, AMONG, HI[2]);
  const towers = new Towers({ tier, assets, air, ground: (x, z) => sea.height(x, z) });
  const spray = new Spray(weather, { puffs: ['tufo-1', 'tufo-2'], tone: [0.5, 0.95] });
  return {
    look: {
      sun: new Color(8.4, 6.9, 5.1),
      sky: new Color(0.6, 0.5, 0.48),
      ground: new Color(0.62, 0.36, 0.25),
      mirror: { zenith: new Color(0.14, 0.06, 0.05), horizon: new Color(0.7, 0.5, 0.4), ground: new Color(0.4, 0.18, 0.1) },
      fill: new Color(0.13, 0.09, 0.08),
      curved: false,
    },
    assets,
    parts: [
      { root: sea.root, load: () => sea.load(), update: (f) => (weather.update(f), sea.update(f)) },
      banks,
      towers,
      spray,
      new PlateSky(tier, assets, { air }),
    ],
    graze: (ship, side) => spray.graze(ship, side),
    burst: (at) => (towers.bare(at), spray.burst(at)),
    shatter: (gate, at) => towers.shatter(gate, at),
  };
};
