import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/**
 * Pedaços em que uma formação se parte. Nada vem do arquivo: a malha é dividida quando o mundo carrega.
 * Cada pedaço é a parte da superfície mais perto de um núcleo enterrado na pedra, com paredes que entram até ele.
 */

/** Distância entre os núcleos: pedaços miúdos no caminho da nave, maiores nos lados. */
const room = (x: number) => 1.6 + 0.3 * Math.max(0, Math.abs(x) - 4);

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

/** As partes de um pedaço: a superfície, a beirada das paredes, o fundo delas e o miolo. */
const SKIN = 0;
const RIM = 1;
const DEEP = 2;
const CORE = 3;

/** A mesma malha dividida em pedaços fechados. Cada vértice leva o centro do seu pedaço e o sorteio dele, de `luck` (`piece`). */
export function fracture(g: BufferGeometry, cores: readonly Vector3[], rand: () => number, luck = cores.map(rand)): BufferGeometry {
  const { position, normal, sheetUv, color } = g.attributes as Record<string, BufferAttribute>;
  const index = g.index!.array;
  const count = position.count;
  const at = Array.from({ length: count }, (_, i) => new Vector3().fromBufferAttribute(position, i));

  // Nas costuras da folha o mesmo ponto aparece mais de uma vez: daqui em diante vale a posição.
  const points = new Map<number, number>();
  const weld = Uint32Array.from(at, (v) => {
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

  // A rachadura é limpa: os pontos da divisa escorregam pela superfície até ficar à mesma distância dos dois núcleos.
  const [step, n] = [new Vector3(), new Vector3()];
  at.forEach((v, i) => {
    const [first, ...others] = owners[weld[i]];
    for (const other of others) {
      step.copy(cores[first]).sub(cores[other]);
      step.multiplyScalar((v.distanceToSquared(cores[first]) - v.distanceToSquared(cores[other])) / (2 * step.lengthSq()));
      v.add(step.addScaledVector(n.fromBufferAttribute(normal, i), -step.dot(n)).clampLength(0, 0.4));
    }
  });

  const out = { position: [] as number[], normal: [] as number[], sheetUv: [] as number[], color: [] as number[], piece: [] as number[] };
  const vertices = new Map<number, number>();
  const vertex = (i: number, mine: number, part: number): number => {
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
    out.position.push(spot.x, spot.y, spot.z);
    out.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
    // As faces de dentro não estão na folha: o shader as reconhece pela coordenada negativa.
    if (part === SKIN) out.sheetUv.push(sheetUv.getX(i), sheetUv.getY(i));
    else out.sheetUv.push(0, -1);
    for (let k = 0; k < 4; k++) out.color.push(color.array[i * 4 + k]);
    out.piece.push(core.x, core.y, core.z, luck[mine]);
    return id;
  };
  const triangles: number[] = [];
  for (let t = 0; t < owner.length; t++) {
    const mine = owner[t];
    for (let k = 0; k < 3; k++) triangles.push(vertex(index[t * 3 + k], mine, SKIN));
    for (let k = 0; k < 3; k++) {
      const [a, b] = [index[t * 3 + k], index[t * 3 + ((k + 1) % 3)]];
      if (weld[a] === weld[b] || edges.get(weld[b] * count + weld[a]) === mine) continue;
      const [topA, topB, deepA, deepB] = [vertex(a, mine, RIM), vertex(b, mine, RIM), vertex(a, mine, DEEP), vertex(b, mine, DEEP)];
      triangles.push(topB, topA, deepA, topB, deepA, deepB, deepB, deepA, vertex(a, mine, CORE));
    }
  }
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
