import { Color } from 'three';
import { physicsFor } from '../../config';
import { worldOf } from '../../data/worlds';
import type { Tier } from '../../render/types';
import { Assets } from '../kit/assets';
import { reliefOf } from '../kit/away';
import { Dust } from '../kit/dust';
import type { Relief } from '../kit/land';
import { Air, PlateSky } from '../kit/sky';
import type { MakeWorld } from '../types';
import { Embers } from './embers';
import { Ground } from './ground';
import { PERIOD } from './relief';
import { basaltArches } from './rock';

/** As nuvens correm no alto e quase param perto do horizonte. No computador, rente a ele, o ar quente treme um pouco. */
const drift = (tier: Tier) => /* glsl */ `vec2 drift(vec2 uv) {
  float low = uv.y * 60.0 - 48.0;
  return vec2(0.0009 * (1.0 - smoothstep(0.3, 0.79, uv.y)), ${tier > 1 ? '0.00012 * exp(-low * low) * sin(uv.x * 700.0 + 3.0 * sin(uTime * 1.3)) * sin(uTime * 6.0 + uv.x * 160.0)' : '0.0'});
}`;

/** Metros da câmera em que o ar já engoliu tudo. */
const GONE = 360;

/** Vênus: a luz chega filtrada pelas nuvens, quente e alaranjada, e o ar, com 92 vezes a pressão do nosso, engole o que está longe. */
export const make: MakeWorld = async (tier) => {
  const assets = new Assets('mundos/venus');
  const { gravity } = physicsFor(worldOf('venus'));
  const air = new Air({ clear: 40, gone: GONE, curve: 1.7, mist: { top: 3, amount: 0.16 } });
  // Um ponto por metro: o passo da malha mais fina.
  const ground = new Ground(tier, assets, air, await reliefOf<Relief>('venus', PERIOD));
  const gates = basaltArches({ tier, assets, air, gravity, ground: (x, z) => ground.land.height(x, z), gone: GONE, time: ground.time });
  // O pó sobe devagar, freia logo e fica boiando.
  const dust = new Dust({ tier, gravity, dust: new Color(0.44, 0.21, 0.06), rock: new Color(0.07, 0.05, 0.042), paint: (o) => air.material(o), drag: 3.2, weight: 0.15 });
  const embers = new Embers(tier, gravity, ground.time);
  return {
    look: {
      sun: new Color(6.2, 5.3, 4.1),
      sky: new Color(1.3, 0.85, 0.62),
      ground: new Color(1.5, 0.66, 0.2),
      mirror: { zenith: new Color(0.06, 0.026, 0.012), horizon: new Color(0.85, 0.36, 0.12), ground: new Color(0.3, 0.14, 0.045) },
      fill: new Color(0.24, 0.33, 0.46),
      curved: false,
    },
    assets,
    parts: [ground, gates, dust, embers, new PlateSky(tier, assets, { air, drift: drift(tier) })],
    graze: (ship, side) => dust.graze(ship, side),
    burst: (at) => dust.burst(at),
    shatter: (gate, at) => {
      gates.shatter(gate, at);
      dust.shatter(at);
      embers.spill(at);
    },
  };
};
