import { Color } from 'three';
import { CFG, physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { Assets } from '../kit/assets';
import { reliefOf } from '../kit/away';
import { Dust } from '../kit/dust';
import { moonMaterial } from '../kit/moon';
import type { MakeWorld } from '../types';
import type { Field } from './heightfield';
import { MercuryArches } from './rock';
import { Sky } from './sky';
import { Terrain } from './terrain';

/** Mercúrio: um forno sem ar. Sol branco e duro, céu quase preto, e luz parda que volta do chão. */
export const make: MakeWorld = async (tier) => {
  const assets = new Assets('mundos/mercurio');
  const field = await reliefOf<Field>('mercurio', tier === 0 ? 512 : 1024);
  const gates = new MercuryArches(tier, assets, field);
  const dust = new Dust({ tier, gravity: physicsFor(worldOf('mercurio')).gravity, dust: 0x69615a, rock: 0x38322e, paint: moonMaterial });
  return {
    look: {
      sun: new Color(1, 0.985, 0.955).multiplyScalar(CFG.sun.intensity * 1.08),
      sunSize: 2.6,
      sky: new Color(0.02, 0.024, 0.032),
      ground: new Color(0.6, 0.49, 0.42),
      mirror: { zenith: new Color(0, 0, 0), horizon: new Color(0.004, 0.008, 0.016), ground: new Color(0.16, 0.128, 0.112) },
      fill: new Color(0.1, 0.092, 0.088),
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
