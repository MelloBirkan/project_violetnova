import type { WorldId } from '../data/worlds';
import { type Graph } from './graph';
import { VOLUME } from './volume';

/** Uma camada do vento: centro da faixa em Hz, estreiteza e volume. */
type Layer = readonly [hz: number, Q: number, volume: number];

interface Wind {
  readonly body: Layer;
  readonly whistle: Layer;
  /** Quanto as rajadas mexem no vento, de 0 a 1, e de quantos em quantos segundos elas vêm. */
  readonly gust: number;
  readonly every: number;
}

/** O ar de cada mundo. A Lua e Mercúrio não têm atmosfera: lá só se ouve a nave. */
const WINDS: Partial<Record<WorldId, Wind>> = {
  terra: { body: [380, 0.6, 1], whistle: [1500, 2, 0.15], gust: 0.5, every: 7 },
  // Ar denso e parado: um ronco grave, quase sem rajada.
  venus: { body: [110, 0.8, 2.6], whistle: [240, 1.2, 0.7], gust: 0.3, every: 11 },
  // Ar ralo: o sopro é fino e falha.
  marte: { body: [620, 1.1, 0.8], whistle: [1900, 5, 0.4], gust: 0.7, every: 5 },
  jupiter: { body: [210, 0.7, 1.7], whistle: [700, 1.5, 0.5], gust: 0.6, every: 6 },
  saturno: { body: [520, 0.8, 1.1], whistle: [1700, 4, 0.45], gust: 0.25, every: 9 },
  urano: { body: [460, 0.7, 0.8], whistle: [2300, 9, 0.8], gust: 0.45, every: 8 },
  // Os ventos mais fortes do Sistema Solar.
  netuno: { body: [320, 0.6, 1.5], whistle: [1300, 6, 1], gust: 0.8, every: 3.5 },
};

/** Sopra o vento do mundo. Chamado algumas vezes por segundo: os parâmetros deslizam entre uma chamada e outra. */
export function blow({ ctx, air }: Graph, world: WorldId, on: boolean): void {
  const t = ctx.currentTime;
  const wind = on ? WINDS[world] : undefined;
  for (const name of ['body', 'whistle'] as const) {
    const { band, level } = air[name];
    if (!wind) {
      level.gain.setTargetAtTime(0, t, 0.3);
      continue;
    }
    const [hz, Q, volume] = wind[name];
    // Três ondas de ritmos diferentes: a rajada nunca se repete igual. O assobio chega um pouco depois.
    const phase = (2 * Math.PI * t) / wind.every - (name === 'whistle' ? 0.6 : 0);
    const gust = (wind.gust * (Math.sin(phase) + 0.6 * Math.sin(phase * 1.7 + 1) + 0.4 * Math.sin(phase * 2.9 + 2))) / 2;
    band.Q.setTargetAtTime(Q, t, 0.15);
    band.frequency.setTargetAtTime(hz * (1 + gust * 0.4), t, 0.15);
    level.gain.setTargetAtTime(VOLUME.air * volume * (1 + gust), t, 0.15);
  }
}
