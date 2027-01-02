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
    // O alcance em volta do caminho de um vão ao outro: 1,2 m, que o tamanho da nave já cobre, e mais o que dá para ir
    // e voltar a tempo.
    const s = (z - a.z) / course.spacing;
    const climb = b.y - a.y;
    const path = a.y + climb * (s < 0.5 ? 2 * s * s : 1 - 2 * (1 - s) ** 2);
    const near = Math.min(z - a.z, b.z - z);
    const room = 1.2 + 0.8 * Math.max(0, 1 - Math.abs(climb) / most) * swing(p, near / course.speed);
    // Como no original, a altura é qualquer uma do céu, com a mesma chance. A que não daria tempo de buscar vem para a
    // beira do alcance: assim, mais da metade deles pede um desvio.
    const y = Math.max(path - room, Math.min(path + room, lo + rand() * (hi - lo)));
    yield { id, z, y, luck: rand() };
  }
}
