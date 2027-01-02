import { Color } from 'three';
import { Assets } from '../kit/assets';
import { reliefOf } from '../kit/away';
import { Air, PlateSky } from '../kit/sky';
import { heightAt, type Relief } from '../kit/land';
import type { MakeWorld } from '../types';
import { Birds } from './birds';
import { Bits } from './bits';
import { Ruins } from './gates';
import { Ground } from './ground';
import { Meadow } from './meadow';
import { Woods } from './woods';

/** Terra: um campo florido numa tarde de sol, sob um céu pintado de nuvens pequenas. */
export const make: MakeWorld = async (tier) => {
  const assets = new Assets('mundos/terra');
  // O ar só engrossa bem depois da última touceira: o capim em pé não precisa saber dele.
  const air = new Air({ clear: 150, gone: 415, curve: 4 });
  const relief = await reliefOf<Relief>('terra', 256);
  const ground = new Ground(tier, assets, relief, air);
  const meadow = new Meadow(tier, assets, relief, ground.maps);
  const woods = new Woods(tier, assets, relief, ground.maps, air);
  const ruins = new Ruins(tier, assets, (x, z) => heightAt(relief, x, z), air);
  const bits = new Bits(tier, assets);
  return {
    look: {
      sun: new Color(12.4, 9.7, 7.1),
      sky: new Color(0.4, 0.45, 0.52),
      ground: new Color(0.3, 0.31, 0.13),
      mirror: { zenith: new Color(0.16, 0.22, 0.34), horizon: new Color(1.65, 1.42, 1.2), ground: new Color(0.2, 0.2, 0.11) },
      fill: new Color(0.28, 0.265, 0.255),
      curved: false,
    },
    assets,
    // Sem suavização de bordas, um pássaro longe é só um ponto piscando: no nível 0 não tem.
    parts: [ground, meadow, woods, ruins, new PlateSky(tier, assets, { air }), bits, ...(tier ? [new Birds()] : [])],
    graze: (ship, side) => bits.graze(ship, side),
    burst: (at) => bits.burst(at),
    shatter: (gate, at) => {
      ruins.shatter(gate, at);
      bits.shatter(at);
    },
  };
};
