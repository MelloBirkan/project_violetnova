import { Color, Vector3 } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import { Assets } from '../kit/assets';
import { reliefOf } from '../kit/away';
import { Dust } from '../kit/dust';
import type { Relief } from '../kit/land';
import { Air, PlateSky } from '../kit/sky';
import type { MakeWorld } from '../types';
import { sandstone } from './rock';
import { GONE, Terrain } from './terrain';
import { DustDevil } from './wind';

/** Marte: ar ralo cheio de poeira fina. O céu cor de caramelo clareia a sombra, e o longe desbota para o salmão. */
export const make: MakeWorld = async (tier) => {
  const assets = new Assets('mundos/marte');
  const air = new Air({ clear: 35, gone: GONE, curve: 1.15 });
  const terrain = new Terrain(tier, assets, air, await reliefOf<Relief>('marte', tier === 0 ? 512 : 1024));
  const gates = sandstone(tier, assets, terrain.land, air);
  const dust = new Dust({
    tier,
    gravity: physicsFor(worldOf('marte')).gravity,
    dust: new Color(0.3, 0.106, 0.055),
    rock: 0x5e3f34,
    paint: (o) => air.material(o),
    drag: 2.5,
    cloud: 0.4,
  });
  const wake = new Vector3();
  return {
    look: {
      sun: new Color(7, 6.4, 5.5),
      sky: new Color(0.85, 0.66, 0.58),
      ground: new Color(0.3, 0.17, 0.12),
      mirror: { zenith: new Color(0.3, 0.2, 0.2), horizon: new Color(0.9, 0.7, 0.6), ground: new Color(0.3, 0.13, 0.08) },
      fill: new Color(0.1, 0.1, 0.1),
      curved: false,
    },
    assets,
    parts: [terrain, gates, dust, new DustDevil(air, terrain.maps.uManchas), new PlateSky(tier, assets, { air, drift: CLOUDS })],
    graze: (ship, side) => dust.graze(ship, side),
    burst: (at) => dust.burst(at.y < LOW ? wake.copy(at).setZ(at.z + BEHIND) : at),
    shatter: (gate, at) => {
      gates.shatter(gate, at);
      dust.shatter(at);
    },
  };
};

/** Com o meio da nave abaixo desta altura a batida foi no chão, e o pó se levanta estes metros atrás dela: em volta, a nuvem a esconderia inteira. */
const LOW = 1.6;
const BEHIND = 2.2;

/** As nuvens ralas passam devagar; as mesas pintadas, mais embaixo, ficam no lugar. */
const CLOUDS = 'vec2 drift(vec2 uv) { return vec2(0.0011, 0.0) * smoothstep(0.66, 0.4, uv.y); }';
