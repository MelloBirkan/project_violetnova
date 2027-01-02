import { Color, Vector3 } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { Assets } from '../kit/assets';
import { CloudBanks, CloudSea, Spray, Weather, type Flock, type Tone } from '../kit/clouds';
import { Air, PlateSky } from '../kit/sky';
import type { MakeWorld } from '../types';
import { iceArches } from './ice';
import { Mist } from './mist';
import { Wind } from './wind';

/** Da sombra à luz cheia. */
const TONES: Tone[] = [
  // O metano congelado, branco, fica na ponta: dele para o mar a cor passa por azuis apagados, e nunca pela luz elétrica.
  { at: 0, light: [[0.024, 0.042, 0.088], [0.055, 0.09, 0.17], [0.125, 0.2, 0.34], [0.25, 0.39, 0.6], [0.6, 0.85, 1.18]] },
  // O mar: das faixas azul-noite à meia-noite da Grande Mancha.
  { at: 0.18, light: [[0.005, 0.01, 0.024], [0.01, 0.02, 0.048], [0.022, 0.046, 0.1], [0.05, 0.1, 0.2], [0.13, 0.23, 0.42]] },
  { at: 0.3, light: [[0.003, 0.007, 0.02], [0.006, 0.014, 0.04], [0.012, 0.03, 0.08], [0.028, 0.065, 0.155], [0.07, 0.15, 0.3]] },
  // As correntes de luz: a mesma cor em toda luz, para parecerem acesas por dentro. Do mar até elas a cor só clareia.
  { at: 0.4, light: [[0.01, 0.045, 0.15], [0.03, 0.095, 0.26]] },
  { at: 0.5, light: [[0.03, 0.17, 0.5], [0.06, 0.24, 0.62]] },
  { at: 0.64, light: [[0.28, 0.88, 1.7], [0.35, 1, 1.85]] },
  // Os cúmulos: azul-carvão, com a beirada acesa pelo horizonte.
  { at: 0.7, light: [[0.006, 0.01, 0.024], [0.013, 0.023, 0.052], [0.03, 0.052, 0.11], [0.075, 0.13, 0.26], [0.2, 0.35, 0.66]] },
  { at: 0.86, light: [[0.009, 0.015, 0.034], [0.02, 0.035, 0.074], [0.05, 0.082, 0.16], [0.13, 0.2, 0.37], [0.36, 0.55, 0.9]] },
  { at: 1, light: [[0.03, 0.05, 0.1], [0.07, 0.11, 0.2], [0.17, 0.26, 0.42], [0.34, 0.5, 0.74], [0.7, 0.96, 1.3]] },
];

export const SEED = 7;
const left = (...names: string[]) => ({ left: names.map((n) => `${n}-e`), right: [] });
const right = (...names: string[]) => ({ left: [], right: names.map((n) => `${n}-d`) });
const both = (...names: string[]) => ({ ...left(...names), right: right(...names).right });
const METHANE = ['fiapo-1', 'fiapo-2', 'fiapo-3'];
export const FLOCKS: Flock[] = [
  { ...both('torre-2'), every: 150, away: [52, 130], width: [40, 84], base: [-9, -4], tone: [0.7, 0.84], light: 0.72, cover: 1, near: [20, 50] },
  { ...both('monte-1', 'monte-2', 'monte-4'), every: 46, away: [34, 120], width: [34, 66], base: [-4, -1.5], tone: [0.7, 0.82], light: 0.72, cover: 1, near: [12, 34] },
  { ...both('monte-1', 'monte-2'), every: 46, away: [10, 34], width: [15, 28], base: [-2.2, -0.9], tone: [0.7, 0.82], light: 0.72, cover: 0.97, near: [6, 24] },
  { ...both('nevoa-1', 'nevoa-2'), every: 30, away: [5.6, 50], width: [20, 42], base: [-1.5, -0.5], tone: [0.72, 0.86], light: 0.75, cover: 0.75, near: [8, 26] },
  // Metano congelado: fiapos compridos e paralelos, bem acima de tudo. A sombra dos que estão mais baixos vem pintada no mar.
  { left: METHANE, right: METHANE, every: 105, away: [5.6, 60], width: [60, 110], base: [20, 54], tone: [0.02, 0.02], light: 0.7, cover: 0.42, near: [16, 60] },
];

export const make: MakeWorld = (tier) => {
  const assets = new Assets('mundos/netuno');
  const air = new Air({ clear: 40, gone: 400, curve: 1.35 });
  const weather = new Weather(tier, assets, air, TONES, FLOCKS, SEED);
  const sea = new CloudSea(weather, {
    size: [256, 512],
    relief: [-2, 4],
    detail: [24, 0.7],
    swirl: 0.6,
    // Os gomos recortariam os fios de luz em manchas.
    calm: 0.95,
    veil: { height: 1.1, run: [1.2, 3], tone: 0.74, cover: [0.3, 0.24] },
    // O desenho inteiro é escuro: isto devolve o que a cor da região, feita para um desenho de tom médio, tira dele.
    lean: [0.084, 0.084],
    deep: 0.3,
  });
  const banks = new CloudBanks(weather);
  const mirror = { zenith: new Color(0.012, 0.018, 0.035), horizon: new Color(0.13, 0.3, 0.66), ground: new Color(0.016, 0.03, 0.07) };
  const fire = { value: new Vector3() };
  const arches = iceArches({ tier, assets, air, gravity: physicsFor(worldOf('netuno')).gravity, weather, sea, mirror, fire });
  const mist = new Mist(weather, (x, z) => sea.height(x, z));
  const wind = new Wind(tier);
  const spray = new Spray(weather, { puffs: ['tufo-1', 'tufo-2'], tone: [0.86, 0.96] });
  return {
    look: {
      sun: new Color(2.3, 2.4, 2.55),
      sky: new Color(0.11, 0.2, 0.4),
      ground: new Color(0.04, 0.1, 0.22),
      // A nave é fosca e escura, e o mar também: ela se destaca porque a chapa, vista quase de lado, devolve o clarão do horizonte.
      mirror: { zenith: new Color(0.05, 0.085, 0.16), horizon: new Color(0.75, 1.45, 2.6), ground: new Color(0.02, 0.06, 0.16) },
      fill: new Color(0.04, 0.07, 0.13),
      curved: false,
    },
    assets,
    parts: [
      { root: sea.root, load: () => sea.load(), update: (f) => (weather.update(f), sea.update(f), fire.value.set(f.ship.x, f.ship.y, f.ship.z + 2.6)) },
      banks,
      arches,
      mist,
      spray,
      wind,
      new PlateSky(tier, assets, { air }),
    ],
    graze: (ship, side) => spray.graze(ship, side),
    burst: (at) => spray.burst(at),
    shatter: (gate, at) => (arches.shatter(gate, at), wind.spill(at), spray.burst(at)),
  };
};
