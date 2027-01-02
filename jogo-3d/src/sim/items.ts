import { CFG, type Physics } from '../config';
import { gateStream, INSIDE, swing, type Course } from './gates';
import { rng } from './rng';

/** Um colecionável que ainda não nasceu. */
export interface Spot {
  id: number;
  z: number;
  y: number;
  /** 0..1, para sortear a espécie. */
  luck: number;
}

/** Sequência infinita de colecionáveis no ritmo do original, sempre entre duas rochas e ao alcance de quem passa pelas duas. */
export function* itemStream(seed: number, p: Physics, course: Course): Generator<Spot, never> {
  const rand = rng(~seed);
  const gates = gateStream(seed, p, course);
  const { clear, y: [lo, hi] } = CFG.item;
  const most = swing(p, (course.spacing - 2 * INSIDE) / course.speed);
  let a = gates.next().value;
  let b = gates.next().value;
  for (let id = 0; ; id++) {
    const beat = CFG.gate.first + course.spacing / 2 + id * course.items;
    while (b.z < beat) [a, b] = [b, gates.next().value];
    const z = Math.max(a.z + clear, Math.min(b.z - clear, beat));
    // No caminho de um vão ao outro, com um desvio: 1 m, que o tamanho da nave já alcança, e mais o que dá para ir e
    // voltar a tempo.
    const s = (z - a.z) / course.spacing;
    const climb = b.y - a.y;
    const path = a.y + climb * (s < 0.5 ? 2 * s * s : 1 - 2 * (1 - s) ** 2);
    const near = Math.min(z - a.z, b.z - z);
    const room = 1 + 0.7 * Math.max(0, 1 - Math.abs(climb) / most) * swing(p, near / course.speed);
    const from = Math.max(lo, path - room);
    const to = Math.min(hi, path + room);
    yield { id, z, y: from + rand() * (to - from), luck: rand() };
  }
}
