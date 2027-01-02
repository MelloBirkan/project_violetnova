import { rng } from '../../sim/rng';
import type { Relief } from '../kit/land';

/** A mesma conta do three.js, que aqui não entra: este arquivo também roda fora da página (`kit/jobs.ts`). */
const smoothstep = (x: number, low: number, high: number) => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};
/** Metade da faixa quase plana por onde a nave passa: ali a altura dela tem que ser fácil de ler. */
export const LANE = 12;
/** Metros até as colinas se repetirem. */
export const PERIOD = 512;

/** Colinas de pasto: ondas largas que sobem para os lados, feitas só de senos que cabem inteiros no período. */
export function makeRelief(n = 256): Relief {
  const h = new Float32Array(n * n);
  // Sorteio escolhido a dedo: um morro de cada lado já na primeira vista do jogo.
  const rand = rng(23);
  const waves = (count: number, low: number, high: number) =>
    Array.from({ length: count }, () => {
      const turn = rand() * Math.PI * 2;
      const k = low + (high - low) * rand();
      const [a, b] = [Math.round(Math.cos(turn) * k), Math.round(Math.sin(turn) * k)];
      return [a, b, rand() * Math.PI * 2, 1 / Math.max(1, Math.hypot(a, b))];
    });
  const sum = (list: number[][], u: number, v: number) => list.reduce((s, [a, b, p, k]) => s + k * Math.sin(a * u + b * v + p), 0);
  const hills = waves(9, 1.5, 4);
  const folds = waves(14, 6, 15);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [u, v] = [(i / n) * 2 * Math.PI, (j / n) * 2 * Math.PI];
      const x = (i / n) * PERIOD - PERIOD / 2;
      const side = Math.abs(x);
      const fold = sum(folds, u, v);
      // Sobem logo depois da faixa da nave e baixam de novo bem ao longe, onde o campo já está entrando na pintura.
      const rise = smoothstep(side, LANE + 2, 78) * (1 - 0.6 * smoothstep(side, 130, 215));
      const near = smoothstep(side, LANE - 2, 40);
      h[j * n + i] = rise * (4.4 + 4.8 * sum(hills, u, v)) + near * (1.5 * fold - 0.2) + 0.1 * fold;
    }
  return { n, period: PERIOD, h };
}
