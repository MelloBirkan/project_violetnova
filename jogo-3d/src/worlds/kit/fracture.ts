import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { Tier } from '../../render/types';

/**
 * Pedaços em que uma formação se parte. Nada vem do arquivo: a malha é dividida quando o mundo carrega.
 * Cada pedaço é a parte da superfície mais perto de um núcleo enterrado na pedra, com paredes que entram até ele.
 */

/** Distância entre os núcleos: pedaços miúdos no caminho da nave, maiores nos lados. */
const room = (x: number) => 1.6 + 0.3 * Math.max(0, Math.abs(x) - 4);
/** Metros de rachadura que ainda passam retos, por nível. A mais comprida ganha uma quina no meio, que custa dois triângulos de cada lado. */
const STRAIGHT = [2, 1, 1];

/** Qual é o núcleo mais perto de um ponto. */
function nearest(v: Vector3, cores: readonly Vector3[]): number {
  let [best, k] = [Infinity, 0];
  cores.forEach((c, j) => {
    const d = c.distanceToSquared(v);
    if (d < best) [best, k] = [d, j];
  });
  return k;
}

/** Sorteia os núcleos dos pedaços, todos dentro da pedra. */
export function nuclei(g: BufferGeometry, rand: () => number): Vector3[] {
  const { position, normal } = g.attributes as Record<string, BufferAttribute>;
  const index = g.index!.array;
  const [a, b, c, n] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  /** Deixa um canto do triângulo em `a` e a normal, do tamanho do dobro da área, em `n`. */
  const face = (t: number) => {
    a.fromBufferAttribute(position, index[t * 3]);
    b.fromBufferAttribute(position, index[t * 3 + 1]).sub(a);
    c.fromBufferAttribute(position, index[t * 3 + 2]).sub(a);
    return n.copy(b).cross(c);
  };
  const areas = new Float32Array(index.length / 3);
  let total = 0;
  for (let t = 0; t < areas.length; t++) areas[t] = total += face(t).length();
  const p = position.array;
  /** O ponto está dentro se o vértice mais próximo olha para o outro lado. */
  const inside = (v: Vector3) => {
    let [best, k] = [Infinity, 0];
    for (let i = 0; i < p.length; i += 3) {
      const d = (p[i] - v.x) ** 2 + (p[i + 1] - v.y) ** 2 + (p[i + 2] - v.z) ** 2;
      if (d < best) [best, k] = [d, i / 3];
    }
    return b.fromBufferAttribute(position, k).sub(v).dot(c.fromBufferAttribute(normal, k)) > 0.25;
  };
  const out: Vector3[] = [];
  for (let tries = 0; tries < 2500; tries++) {
    const at = rand() * total;
    let [lo, hi] = [0, areas.length - 1];
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (areas[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    face(lo).normalize();
    const spot = a.addScaledVector(n, -0.8 - 0.9 * rand());
    if (out.every((o) => o.distanceTo(spot) > room(spot.x)) && inside(spot)) out.push(spot.clone());
  }
  return out;
}

/** Metros quadrados de superfície que um pedaço precisa ter. Com menos, ele é só parede que afunila até o miolo: um espinho. */
const LEAST = 2.5;

/** Os núcleos que ficam com superfície bastante. O pouco que era dos outros passa para os vizinhos. */
export function sturdy(g: BufferGeometry, cores: readonly Vector3[]): Vector3[] {
  const index = g.index!.array;
  const areas = new Float32Array(cores.length);
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  const [a, b, c] = corners;
  const [middle, u, v] = [new Vector3(), new Vector3(), new Vector3()];
  for (let t = 0; t < index.length; t += 3) {
    corners.forEach((p, k) => p.fromBufferAttribute(g.attributes.position as BufferAttribute, index[t + k]));
    middle.copy(a).add(b).add(c).divideScalar(3);
    // Um triângulo grande pode ser de mais de um pedaço: um quarto dele vai para quem está no meio, e um para cada ponta.
    const part = u.subVectors(b, a).cross(v.subVectors(c, a)).length() / 8;
    areas[nearest(middle, cores)] += part;
    for (const p of corners) areas[nearest(p.lerp(middle, 0.5), cores)] += part;
  }
  return cores.filter((_, i) => areas[i] > LEAST);
}

/**
 * A malha com as arestas de mais de `most` metros que vão de um pedaço a outro partidas onde a rachadura passa: inteiras,
 * deixariam no pedaço braços finos, de papel recortado.
 */
export function crossed(g: BufferGeometry, cores: readonly Vector3[], most: number): BufferGeometry {
  const names = Object.keys(g.attributes);
  const arrays = names.map((name) => Array.from(g.attributes[name].array));
  const at = arrays[names.indexOf('position')];
  const point = (i: number) => new Vector3().fromArray(at, i * 3);
  const mine: number[] = [];
  /** O núcleo mais perto de um vértice. */
  const home = (i: number): number => {
    if (mine[i] !== undefined) return mine[i];
    return (mine[i] = nearest(point(i), cores));
  };
  /** Onde a aresta se parte, ou nada. Dá o mesmo lugar para os dois triângulos que a dividem, cada um no seu sentido. */
  const cut = (a: number, b: number): number | undefined => {
    const long = (at[a * 3] - at[b * 3]) ** 2 + (at[a * 3 + 1] - at[b * 3 + 1]) ** 2 + (at[a * 3 + 2] - at[b * 3 + 2]) ** 2;
    if (long < most * most || home(a) === home(b)) return;
    const [v, w, p, q] = [point(a), point(b), cores[home(a)], cores[home(b)]];
    const [from, to] = [v.distanceToSquared(q) - v.distanceToSquared(p), w.distanceToSquared(p) - w.distanceToSquared(q)];
    const t = Math.round(Math.min(0.7, Math.max(0.3, from / (from + to || 1))) * 256) / 256;
    arrays.forEach((x, k) => {
      const size = g.attributes[names[k]].itemSize;
      for (let n = 0; n < size; n++) x.push(x[a * size + n] * (1 - t) + x[b * size + n] * t);
    });
    return at.length / 3 - 1;
  };
  let index = Array.from(g.index!.array);
  // Quatro passadas costumam bastar; o limite só garante que um sorteio ruim não prenda a tela.
  for (let pass = 0; pass < 12; pass++) {
    const next: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      let [a, b, c] = [index[t], index[t + 1], index[t + 2]];
      let [u, v, w] = [cut(a, b), cut(b, c), cut(c, a)];
      const cuts = [u, v, w].filter((x) => x !== undefined).length;
      // Gira até a aresta partida ser a primeira ou, se forem duas, a inteira ser a última.
      while (cuts === 1 ? u === undefined : cuts === 2 && w !== undefined) [a, b, c, u, v, w] = [b, c, a, v, w, u];
      if (!cuts) next.push(a, b, c);
      else if (cuts === 1) next.push(a, u!, c, u!, b, c);
      else if (cuts === 2) next.push(u!, b, v!, a, u!, v!, a, v!, c);
      else next.push(a, u!, w!, u!, b, v!, w!, v!, c, u!, v!, w!);
    }
    if (next.length === index.length) break;
    index = next;
  }
  const out = new BufferGeometry().setIndex(index);
  names.forEach((name, k) => {
    const { array, itemSize, normalized } = g.attributes[name];
    out.setAttribute(name, new BufferAttribute(new (array.constructor as Float32ArrayConstructor)(arrays[k]), itemSize, normalized));
  });
  return out;
}

/** As partes de um pedaço: a superfície, a beirada das paredes, o fundo delas e o miolo. */
const SKIN = 0;
const RIM = 1;
const DEEP = 2;
const CORE = 3;
/** Quão fundo é cada parte de dentro, em `sheetUv.y`. */
const WITHIN = [0, -1, -1.6, -2];

/**
 * A mesma malha dividida em pedaços fechados. Cada vértice leva o centro do seu pedaço e o sorteio dele, de `luck` (`piece`).
 * As faces de dentro não estão na folha: `sheetUv.y` delas é negativa, de -1 na beirada a -2 no miolo, e a normal é a da parede, alisada.
 */
export function fracture(g: BufferGeometry, cores: readonly Vector3[], rand: () => number, tier: Tier, luck = cores.map(rand)): BufferGeometry {
  const { position, normal, sheetUv, color } = g.attributes as Record<string, BufferAttribute>;
  const index = g.index!.array;
  const count = position.count;
  const at = Array.from({ length: count }, (_, i) => new Vector3().fromBufferAttribute(position, i));

  // Nas costuras da folha o mesmo ponto aparece mais de uma vez: daqui em diante vale a posição.
  const points = new Map<number, number>();
  const weld = Array.from(at, (v) => {
    const key = (Math.round((v.x + 40) * 200) * 20000 + Math.round((v.y + 40) * 200)) * 20000 + Math.round((v.z + 40) * 200);
    let id = points.get(key);
    if (id === undefined) points.set(key, (id = points.size));
    return id;
  });

  const owner = new Uint16Array(index.length / 3);
  /** De quem é o triângulo que tem esta aresta neste sentido. */
  const edges = new Map<number, number>();
  /** Pedaços que se encontram em cada ponto. */
  const owners: number[][] = Array.from({ length: points.size }, () => []);
  const inward = cores.map(() => new Vector3());
  const seed = Float32Array.from(cores.flatMap((c) => c.toArray()));
  const middle = new Vector3();
  for (let t = 0; t < owner.length; t++) {
    const corners = [index[t * 3], index[t * 3 + 1], index[t * 3 + 2]];
    middle.copy(at[corners[0]]).add(at[corners[1]]).add(at[corners[2]]).divideScalar(3);
    let [best, mine] = [Infinity, 0];
    for (let i = 0; i < seed.length; i += 3) {
      const d = (middle.x - seed[i]) ** 2 + (middle.y - seed[i + 1]) ** 2 + (middle.z - seed[i + 2]) ** 2;
      if (d < best) [best, mine] = [d, i / 3];
    }
    owner[t] = mine;
    inward[mine].add(cores[mine]).sub(middle);
    corners.forEach((i, k) => {
      edges.set(weld[i] * count + weld[corners[(k + 1) % 3]], mine);
      if (!owners[weld[i]].includes(mine)) owners[weld[i]].push(mine);
    });
  }
  for (const v of inward) v.normalize();

  // Os pontos da divisa escorregam pela superfície até ficar à mesma distância dos dois núcleos, um palmo para lá ou para cá:
  // no meio exato a rachadura seria uma reta, e o pedaço teria cara de papel dobrado.
  const waver = ({ x, y, z }: Vector3) => 0.14 * (Math.sin(2.9 * x + 1.7 * y + 2.3 * z) + Math.sin(4.3 * y - 5.1 * x + 3.7 * z));
  const [step, n] = [new Vector3(), new Vector3()];
  at.forEach((v, i) => {
    const [first, ...others] = owners[weld[i]];
    for (const other of others) {
      step.copy(cores[first]).sub(cores[other]);
      step.multiplyScalar((v.distanceToSquared(cores[first]) - v.distanceToSquared(cores[other])) / (2 * step.lengthSq()) + waver(v) / step.length());
      v.add(step.addScaledVector(n.fromBufferAttribute(normal, i), -step.dot(n)).clampLength(0, 0.45));
    }
  });

  /** A aresta é de rachadura: do outro lado dela está outro pedaço. */
  const cracked = (a: number, b: number, mine: number) => weld[a] !== weld[b] && edges.get(weld[b] * count + weld[a]) !== mine;

  /** De que dois vértices cada quina é o meio. Ela cai no mesmo lugar para os dois pedaços, e a rachadura continua fechada. */
  const halves: [number, number][] = [];
  const bends = new Map<number, { spot: Vector3; id: number }>();
  const bend = (a: number, b: number): number | undefined => {
    const long = at[a].distanceTo(at[b]);
    if (long < STRAIGHT[tier]) return;
    const key = Math.min(weld[a], weld[b]) * points.size + Math.max(weld[a], weld[b]);
    let one = bends.get(key);
    if (!one) {
      step.copy(at[b]).sub(at[a]);
      const spot = at[a].clone().addScaledVector(step, 0.35 + 0.3 * rand());
      step.cross(n.fromBufferAttribute(normal, a)).setLength(long * 0.5 * (rand() - 0.5));
      bends.set(key, (one = { spot: spot.add(step), id: points.size + bends.size }));
    }
    at.push(one.spot);
    weld.push(one.id);
    return halves.push([a, b]) - 1 + count;
  };

  // No fundo da parede os pontos se juntam dois a dois: as faces saem grandes, e não num leque de tiras que se fecha no miolo.
  const mates = new Map<number, number>();
  const foot = (i: number, mine: number) => weld[i] * cores.length + mine;
  for (let t = 0; t < owner.length; t++)
    for (let k = 0; k < 3; k++) {
      const [a, b, mine] = [index[t * 3 + k], index[t * 3 + ((k + 1) % 3)], owner[t]];
      if (cracked(a, b, mine) && !mates.has(foot(a, mine)) && !mates.has(foot(b, mine))) mates.set(foot(a, mine), a).set(foot(b, mine), a);
    }

  const out = { position: [] as number[], normal: [] as number[], sheetUv: [] as number[], color: [] as number[], piece: [] as number[] };
  const vertices = new Map<number, number>();
  const vertex = (i: number, mine: number, part: number): number => {
    if (part === DEEP) i = mates.get(foot(i, mine)) ?? i;
    const key = ((part === SKIN ? i : part === CORE ? 0 : weld[i]) * 4 + part) * cores.length + mine;
    let id = vertices.get(key);
    if (id !== undefined) return id;
    vertices.set(key, (id = vertices.size));
    const core = cores[mine];
    const spot = middle.copy(at[i]);
    if (part === CORE) spot.copy(core).addScaledVector(inward[mine], 0.2 + 0.4 * rand());
    if (part === DEEP) {
      // A parede desce quase reta, com a superfície áspera de uma pedra que acabou de quebrar.
      step.copy(core).sub(spot);
      const depth = step.dot(inward[mine]);
      step.addScaledVector(inward[mine], -depth).multiplyScalar(0.15 + 0.3 * rand());
      spot.add(step).addScaledVector(inward[mine], Math.max(0.3, depth) * (0.7 + 0.5 * rand()));
    }
    const [a, b] = halves[i - count] ?? [i, i];
    const mean = ({ array, itemSize }: BufferAttribute) => Array.from({ length: itemSize }, (_, k) => (array[a * itemSize + k] + array[b * itemSize + k]) / 2);
    out.position.push(spot.x, spot.y, spot.z);
    out.normal.push(...(part === SKIN ? mean(normal) : [0, 0, 0]));
    out.sheetUv.push(...(part === SKIN ? mean(sheetUv) : [0, WITHIN[part]]));
    out.color.push(...mean(color));
    out.piece.push(core.x, core.y, core.z, luck[mine]);
    return id;
  };
  const triangles: number[] = [];
  /** Um triângulo de dentro: os três cantos somam a normal dele. */
  const wall = (...corners: [number, number, number]) => {
    const [a, b, c] = corners.map((i, k) => [middle, step, n][k].fromArray(out.position, i * 3));
    b.sub(a).cross(c.sub(a));
    for (const i of corners) for (let k = 0; k < 3; k++) out.normal[i * 3 + k] += b.getComponent(k);
    triangles.push(...corners);
  };
  for (let t = 0; t < owner.length; t++) {
    const mine = owner[t];
    /** O contorno do triângulo na superfície, com as quinas; e onde está a primeira delas. */
    const ring: number[] = [];
    let first = 0;
    for (let k = 0; k < 3; k++) {
      const [a, b] = [index[t * 3 + k], index[t * 3 + ((k + 1) % 3)]];
      ring.push(a);
      if (!cracked(a, b, mine)) continue;
      const turn = bend(a, b);
      if (turn !== undefined) {
        ring.push(turn);
        first ||= ring.length - 1;
      }
      const [topA, topB, deepA, deepB] = [vertex(a, mine, RIM), vertex(b, mine, RIM), vertex(a, mine, DEEP), vertex(b, mine, DEEP)];
      if (turn !== undefined) wall(vertex(turn, mine, RIM), topA, deepA);
      wall(topB, turn === undefined ? topA : vertex(turn, mine, RIM), deepA);
      if (deepA === deepB) continue;
      wall(topB, deepA, deepB);
      wall(deepB, deepA, vertex(a, mine, CORE));
    }
    const skin = ring.map((_, k) => vertex(ring[(first + k) % ring.length], mine, SKIN));
    for (let k = 2; k < skin.length; k++) triangles.push(skin[0], skin[k - 1], skin[k]);
  }
  for (let i = 0; i < out.normal.length; i += 3) n.fromArray(out.normal, i).normalize().toArray(out.normal, i);
  const broken = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(triangles), 1));
  for (const [name, values] of Object.entries(out)) {
    const size = values.length / vertices.size;
    broken.setAttribute(name, name === 'color' ? new BufferAttribute(Uint8Array.from(values), size, true) : new BufferAttribute(Float32Array.from(values), size));
  }
  return broken;
}

/** Uma malha que nunca se parte. */
export function whole(g: BufferGeometry): BufferGeometry {
  return g.setAttribute('piece', new BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(-1), 4));
}

/**
 * A cópia espelhada. O shader sabe que é ela porque a coordenada da folha vem somada de 2. `faces` é o número de colunas do
 * atlas de faces: cada uma volta ao lado certo, porque o sol que ela traz vem sempre da esquerda. Só as dos batentes, na
 * metade de baixo, não viram: o espelho não mexe nelas.
 */
export function mirror(g: BufferGeometry, faces = 0): BufferGeometry {
  const out = g.clone();
  const { position, normal, sheetUv, faceUv, piece } = out.attributes;
  for (let i = 0; i < position.count; i++) {
    position.setX(i, -position.getX(i));
    normal?.setX(i, -normal.getX(i));
    sheetUv.setX(i, sheetUv.getX(i) + 2);
    piece.setX(i, -piece.getX(i));
    if (faces && faceUv.getY(i) < 0.5) faceUv.setX(i, (2 * Math.floor(faceUv.getX(i) * faces) + 1) / faces - faceUv.getX(i));
  }
  const index = out.index!.array;
  for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]];
  return out;
}
