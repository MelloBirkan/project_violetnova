import { Color } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { MakeWorld } from '../types';
import { Assets } from '../kit/assets';
import { CloudBanks, CloudSea, Spray, Weather, type Flock, type Tone } from '../kit/clouds';
import { Air, PlateSky } from '../kit/sky';
import { AmberGates } from './gates';
import { SEA_SHADE } from './rings';

/** As cores de Saturno, medidas no quadro-alvo: pardo, mel, ouro e creme. Da sombra à luz cheia. */
const TONES: Tone[] = [
  { at: 0, light: [[0.034, 0.018, 0.012], [0.09, 0.047, 0.027], [0.19, 0.1, 0.053], [0.34, 0.182, 0.088], [0.64, 0.34, 0.15]] },
  { at: 0.36, light: [[0.048, 0.025, 0.015], [0.135, 0.069, 0.035], [0.31, 0.159, 0.073], [0.62, 0.308, 0.12], [1.15, 0.55, 0.2]] },
  { at: 0.66, light: [[0.062, 0.034, 0.018], [0.19, 0.098, 0.042], [0.49, 0.245, 0.088], [1.05, 0.49, 0.17], [1.9, 0.86, 0.3]] },
  { at: 1, light: [[0.082, 0.049, 0.03], [0.27, 0.152, 0.075], [0.74, 0.4, 0.175], [1.65, 0.81, 0.33], [3.3, 1.5, 0.62]] },
];

export const SEED = 296;
/** O lado esquerdo do voo mostra a face em sombra das nuvens (`-e`), o direito a face ao sol (`-d`). */
const both = (...names: string[]) => ({ left: names.map((n) => `${n}-e`), right: names.map((n) => `${n}-d`) });
const veils = { left: ['veu-1', 'veu-2', 'veu-3'], right: ['veu-1', 'veu-2', 'veu-3'] };
/** Poucas nuvens, baixas e compridas: o céu e as faixas do mar têm que aparecer. */
export const FLOCKS: Flock[] = [
  // Bancos longos ao fundo.
  { ...both('banco-1', 'banco-2', 'banco-3'), every: 82, away: [40, 120], width: [62, 110], base: [-4, -1.5], tone: [0.66, 1], light: 1, cover: 1, near: [20, 50] },
  // Alguns mais perto, dos lados do voo.
  { ...both('banco-1', 'banco-2', 'banco-3'), every: 74, away: [9, 36], width: [24, 46], base: [-2, -1], tone: [0.6, 1], light: 1.04, cover: 0.97, near: [6, 26] },
  // Névoa rasteira.
  { ...both('nevoa-1', 'nevoa-2'), every: 40, away: [5.8, 55], width: [30, 62], base: [-1.5, -0.5], tone: [0.78, 0.96], light: 1.2, cover: 0.6, near: [8, 28] },
  // Véus compridos no alto.
  { ...veils, every: 96, away: [6, 70], width: [60, 120], base: [17, 36], tone: [0.95, 1], light: 1.3, cover: 0.34, near: [20, 60] },
  // Fiapos que passam perto e dão a velocidade.
  { ...veils, every: 30, away: [5.8, 14], width: [9, 18], base: [0.6, 9], tone: [0.97, 0.97], light: 1.4, cover: 0.24, near: [3, 10] },
  // Novelos baixos que brotam do mar bem ao lado do voo: é neles que se vê, de perto, que o mar é de nuvem.
  { ...both('banco-1', 'banco-2', 'banco-3'), every: 17, away: [5.8, 32], width: [9, 19], base: [-0.9, 0.1], tone: [0.64, 1], light: 1.04, cover: 0.92, near: [5, 20] },
];

export const make: MakeWorld = (tier) => {
  const assets = new Assets('mundos/saturno');
  // No nível 0, que desenha menos portais, o ar se fecha antes: nenhum surge no meio do céu.
  const gone = tier ? 400 : 300;
  const air = new Air({ clear: 34, gone, curve: 0.65 });
  const weather = new Weather(tier, assets, air, TONES, FLOCKS, SEED);
  const sea = new CloudSea(weather, {
    size: [256, 512],
    relief: [-2, 3],
    detail: [30, 0.55],
    swirl: 0.3,
    veil: { height: 1.1, run: [1.6, 0.5], tone: 0.86, cover: [-0.42, -0.55] },
    lean: [0.06, -0.04],
    shade: SEA_SHADE,
  });
  const mirror = { zenith: new Color(0.14, 0.082, 0.035), horizon: new Color(0.9, 0.52, 0.26), ground: new Color(0.42, 0.22, 0.095) };
  const gates = new AmberGates({ weather, sea, gravity: physicsFor(worldOf('saturno')).gravity, ground: (x, z) => sea.height(x, z), gone, mirror });
  const spray = new Spray(weather, { puffs: ['tufo-1', 'tufo-2'], tone: [0.55, 1] });
  return {
    look: {
      sun: new Color(10.2, 7.6, 5),
      sky: new Color(0.76, 0.57, 0.4),
      ground: new Color(0.66, 0.39, 0.21),
      mirror,
      fill: new Color(0.16, 0.115, 0.082),
      curved: false,
    },
    assets,
    parts: [
      { root: sea.root, load: () => sea.load(), update: (f) => (weather.update(f), sea.update(f)) },
      new CloudBanks(weather),
      gates,
      spray,
      new PlateSky(tier, assets, { air }),
    ],
    graze: (ship, side) => (spray.graze(ship, side), gates.graze(ship, side)),
    burst(at) {
      spray.burst(at);
      if (at.y > 1.6) gates.chip(at);
    },
    shatter: (gate, at) => gates.shatter(gate, at),
  };
};
