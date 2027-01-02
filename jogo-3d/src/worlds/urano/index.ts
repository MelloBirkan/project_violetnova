import { Color } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { Assets } from '../kit/assets';
import { CloudBanks, CloudSea, Spray, Weather, type Flock, type Tone } from '../kit/clouds';
import { Air, PlateSky } from '../kit/sky';
import type { Tier } from '../../render/types';
import type { MakeWorld } from '../types';
import { Crystals } from './crystal';
import { Glitter } from './glitter';

/** As cores de Urano, medidas no quadro-alvo: o petróleo das faixas fundas, o verde-azulado do metano, a névoa clara e o branco do gelo. Da sombra à luz cheia. */
const TONES: Tone[] = [
  { at: 0, light: [[0.008, 0.026, 0.034], [0.018, 0.05, 0.06], [0.036, 0.094, 0.108], [0.066, 0.165, 0.178], [0.12, 0.28, 0.3]] },
  { at: 0.4, light: [[0.014, 0.046, 0.057], [0.036, 0.108, 0.12], [0.074, 0.204, 0.21], [0.135, 0.33, 0.332], [0.26, 0.56, 0.55]] },
  { at: 0.7, light: [[0.04, 0.124, 0.155], [0.11, 0.28, 0.315], [0.23, 0.5, 0.505], [0.42, 0.79, 0.785], [0.76, 1.16, 1.12]] },
  { at: 1, light: [[0.09, 0.2, 0.28], [0.25, 0.45, 0.56], [0.55, 0.79, 0.9], [1.05, 1.25, 1.27], [2.1, 2.2, 2.05]] },
];

export const SEED = 12;
/** Metros em que o ar já cobriu tudo de azul, por nível. */
const GONE: Record<Tier, number> = { 0: 330, 1: 410, 2: 410 };
/** O lado esquerdo do voo mostra a face em sombra das nuvens (`-e`), o direito a face ao sol (`-d`). */
const left = (...names: string[]) => ({ left: names.map((n) => `${n}-e`), right: [] });
const right = (...names: string[]) => ({ left: [], right: names.map((n) => `${n}-d`) });
const both = (...names: string[]) => ({ ...left(...names), right: right(...names).right });
/** O tapete fica aberto: os cúmulos de gelo só se levantam ao longe, dos lados. Perto passam fiapos de névoa. */
export const FLOCKS: Flock[] = [
  { ...both('torre-1', 'torre-2'), every: 95, away: [90, 170], width: [30, 48], base: [-5, -2.5], tone: [0.9, 1], light: 1.05, cover: 1, near: [30, 70] },
  { ...both('monte-1', 'monte-2', 'monte-4'), every: 52, away: [80, 190], width: [30, 56], base: [-4, -1.5], tone: [0.88, 1], light: 1.05, cover: 1, near: [24, 60] },
  { ...both('monte-1', 'monte-3'), every: 76, away: [34, 90], width: [12, 26], base: [-2.4, -1], tone: [0.86, 1], light: 1.05, cover: 0.95, near: [12, 34] },
  // Ao longe o tapete se encarneira: bancos baixos e brancos, que somem antes de chegar perto.
  { ...both('monte-3', 'nevoa-1', 'monte-1'), every: 11, away: [26, 230], width: [30, 80], base: [-4.2, -2.4], tone: [0.84, 1], light: 1.1, cover: 0.9, near: [50, 120] },
  { ...both('nevoa-1', 'nevoa-2'), every: 46, away: [7, 60], width: [20, 44], base: [-1.5, -0.6], tone: [0.74, 0.88], light: 1.15, cover: 0.6, near: [8, 26] },
  { left: ['farrapo-1', 'farrapo-2', 'farrapo-3'], right: ['farrapo-1', 'farrapo-2', 'farrapo-3'], every: 34, away: [5.8, 15], width: [7, 15], base: [0.4, 6], tone: [0.95, 0.95], light: 1.5, cover: 0.2, near: [3, 10] },
];

export const make: MakeWorld = (tier) => {
  const assets = new Assets('mundos/urano');
  const air = new Air({ clear: 45, gone: GONE[tier], curve: 1.25 });
  const weather = new Weather(tier, assets, air, TONES, FLOCKS, SEED);
  const sea = new CloudSea(weather, {
    size: [256, 512],
    relief: [-1.2, 1.2],
    detail: [48, 0.45],
    swirl: 0.2,
    veil: { height: 1.3, run: [0.9, 1.3], tone: 0.84, light: 0.62, cover: [0, -0.05] },
    lean: [0.02, -0.03],
    deep: 0.25,
    bleach: [16, 95, 0.86],
  });
  const crystals = new Crystals({ tier, assets, air, weather, sea, gone: GONE[tier], ground: (x, z) => sea.height(x, z), gravity: physicsFor(worldOf('urano')).gravity });
  const spray = new Spray(weather, { puffs: ['tufo-1', 'tufo-2'], tone: [0.55, 0.95] });
  return {
    look: {
      sun: new Color(7.2, 7.4, 7.3),
      sky: new Color(0.42, 0.66, 0.85),
      ground: new Color(0.25, 0.52, 0.53),
      mirror: { zenith: new Color(0.035, 0.085, 0.13), horizon: new Color(0.5, 0.74, 0.85), ground: new Color(0.1, 0.27, 0.28) },
      fill: new Color(0.07, 0.11, 0.13),
      curved: false,
    },
    assets,
    parts: [
      { root: sea.root, load: () => sea.load(), update: (f) => (weather.update(f), sea.update(f)) },
      new CloudBanks(weather),
      crystals,
      spray,
      new Glitter(tier),
      new PlateSky(tier, assets, { air }),
    ],
    graze: (ship, side) => spray.graze(ship, side),
    burst: (at) => spray.burst(at),
    shatter: (gate, at) => crystals.shatter(gate, at),
  };
};
