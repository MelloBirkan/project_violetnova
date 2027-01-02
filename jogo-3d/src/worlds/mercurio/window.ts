import { MathUtils } from 'three';
import type { Gate } from '../../sim/gates';

/** Metros antes de um portal em que o seguinte começa a escurecer: com a moldura que se cruza ainda na tela. */
const START = 8;

/**
 * Metros depois de um portal em que o seguinte, a `gap` metros dele, já escureceu. No Difícil, 7: não há tempo a perder. No Fácil, uns 30,
 * quase dois segundos de voo: ele escurece devagar, como o que chega mais perto, e enquanto a nave está na sombra do portal que cruzou a
 * rocha atrás dela ainda é clara.
 */
const dark = (gap: number) => (gap - 24) * 0.55;

/** Metros além de tudo o que se vê. */
const NEVER = 1e5;

/** Que portais desbotam. As distâncias são percorridas, como em `Gate.z`. */
export interface Window {
  /** Até aqui a rocha é escura; daqui a `far`, desbota por `pale`, de 0 a 1; além de `far`, por inteiro. */
  near: number;
  far: number;
  pale: number;
}

/**
 * O próximo portal é sempre uma moldura escura, e o que se vê pelo vão dele, rocha clara. Quem decide é o portal inteiro, não a
 * distância: assim o vão se lê igual no Fácil, com 70 m entre um e outro, e no Difícil, com a metade. Cada portal só muda
 * devagar, a partir de quando a nave cruza o anterior, e os limites caem no meio do caminho, onde não há rocha: nada muda de tom de repente.
 */
export function windowOf(gates: readonly Gate[], ship: number): Window {
  const at = gates.reduce((best, g, i) => (Math.abs(g.z - ship) < Math.abs(gates[best].z - ship) ? i : best), 0);
  const [here, next, after] = [gates[at], gates[at + 1], gates[at + 2]];
  if (!next) return { near: NEVER, far: NEVER, pale: 0 };
  const end = here.z + dark(next.z - here.z);
  return {
    near: (here.z + next.z) / 2,
    far: after ? (next.z + after.z) / 2 : NEVER,
    pale: 1 - MathUtils.smoothstep(ship, here.z - START, end),
  };
}
