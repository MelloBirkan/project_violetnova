import { Color } from 'three';
import { CFG, physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { Assets } from '../kit/assets';
import { reliefOf } from '../kit/away';
import { Dust } from '../kit/dust';
import { moonMaterial } from '../kit/moon';
import type { MakeWorld } from '../types';
import type { Heightfield } from './heightfield';
import { moonArches } from './rock';
import { Sky } from './sky';
import { Terrain } from './terrain';

const BLACK = new Color(0, 0, 0);

/** Lua: sol forte, céu preto e sombra quase preta. Só volta a luz do chão claro em volta, de baixo para cima. */
export const make: MakeWorld = async (tier) => {
  const assets = new Assets('mundos/lua');
  const field = await reliefOf<Heightfield>('lua', tier === 0 ? 512 : 1024);
  const gates = moonArches(tier, assets, field);
  const dust = new Dust({ tier, gravity: physicsFor(worldOf('lua')).gravity, dust: 0x767677, rock: 0x6c6c6d, paint: moonMaterial });
  return {
    look: {
      sun: new Color(0xfffaf2).multiplyScalar(CFG.sun.intensity),
      sky: new Color(0.03, 0.03, 0.032),
      ground: new Color(0.56, 0.53, 0.49),
      mirror: { zenith: BLACK, horizon: BLACK, ground: new Color(0.2, 0.192, 0.18) },
      // A luz da Terra, exagerada.
      fill: new Color(0.085, 0.095, 0.11),
      curved: true,
    },
    assets,
    parts: [new Terrain(tier, assets, field), gates, new Sky(assets), dust],
    graze: (ship, side) => dust.graze(ship, side),
    burst: (at) => dust.burst(at),
    shatter: (gate, at) => {
      gates.shatter(gate, at);
      dust.shatter(at);
    },
  };
};
