import { Box3, BufferAttribute, BufferGeometry, Vector3 } from 'three';

/**
 * Formações montadas peça por peça: os blocos de uma muralha e os ramos da hera que a cobre. Cada peça já é um pedaço, e o
 * arquivo não precisa dizer qual é qual: peça é o que não encosta no resto da malha.
 */

/** O grupo de cada número menor que `size`, se os três de cada triângulo andam sempre juntos, e quantos grupos há. */
function join(index: ArrayLike<number>, size: number): { of: Uint16Array; count: number } {
  const up = Uint32Array.from({ length: size }, (_, i) => i);
  const root = (i: number): number => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) up[root(index[t + k])] = root(index[t]);
  const names = new Map<number, number>();
  const of = Uint16Array.from(up, (_, i) => {
    const r = root(i);
    if (!names.has(r)) names.set(r, names.size);
    return names.get(r)!;
  });
  return { of, count: names.size };
}

/** O mesmo número para os pontos que ocupam o mesmo lugar: nas costuras da folha um ponto aparece mais de uma vez. */
function weld(at: readonly Vector3[]): Uint32Array {
  const points = new Map<number, number>();
  return Uint32Array.from(at, (v) => {
    const key = (Math.round((v.x + 40) * 200) * 20000 + Math.round((v.y + 40) * 200)) * 20000 + Math.round((v.z + 40) * 200);
    if (!points.has(key)) points.set(key, points.size);
    return points.get(key)!;
  });
}

const spots = ({ attributes: { position } }: BufferGeometry) => Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));

/** Só os lados com mais de um palmo de largura: o resto são tiras vistas por uma junta, e delas sairiam lascas ocas. */
function wide(index: number[], at: readonly Vector3[]): number[] {
  const { of, count } = join(index, at.length);
  const next = (k: number) => index[k % 3 < 2 ? k + 1 : k - 2];
  const edges = new Set(index.map((i, k) => i * at.length + next(k)));
  const [area, rim] = [new Float32Array(count), new Float32Array(count)];
  const [a, b] = [new Vector3(), new Vector3()];
  index.forEach((i, k) => {
    if (!edges.has(next(k) * at.length + i)) rim[of[i]] += at[i].distanceTo(at[next(k)]);
    if (k % 3 === 0) area[of[i]] += a.subVectors(at[index[k + 1]], at[i]).cross(b.subVectors(at[index[k + 2]], at[i])).length() / 2;
  });
  return index.filter((i) => area[of[i]] > 0.07 * rim[of[i]]);
}

/**
 * Uma muralha dividida nos blocos dela. Do arquivo só vêm os lados à vista: aqui cada bloco ganha os outros, para voar
 * inteiro. `columns` e `rows` são os do atlas de faces. O que tem alfa cheio é o miolo escuro atrás das juntas, que só
 * existe enquanto ela está de pé.
 */
export function bricks(g: BufferGeometry, [columns, rows]: readonly [number, number], rand: () => number): BufferGeometry {
  const { normal, sheetUv, color, faceUv } = g.attributes as Record<string, BufferAttribute>;
  const at = spots(g);
  const ids = weld(at);
  const index = wide(Array.from(g.index!.array).filter((_, i, all) => color.getW(all[i - (i % 3)]) < 0.9), at);
  const block = join(index.map((i) => ids[i]), at.length).of;
  // Os pontos da quina se repetem de um lado do bloco para o outro: ligados só pelo índice, eles separam os lados.
  const { of: side, count } = join(index, at.length);
  const used = [...new Set(index)];
  const members = new Map<number, Vector3[]>();
  for (const i of used) members.set(block[ids[i]], [...(members.get(block[ids[i]]) ?? []), at[i]]);

  const uvOf = (i: number) => [faceUv.getX(i), faceUv.getY(i)];
  const [a, b] = [new Vector3(), new Vector3()];
  const sides = Array.from({ length: count }, () => ({ out: new Vector3(), middle: new Vector3(), uv: [0, 0], scale: [0, 0], area: 0, n: 0, floor: 0, alone: false }));
  for (let t = 0; t < index.length; t += 3) {
    const [i, j, k] = index.slice(t, t + 3);
    const s = sides[side[i]];
    a.subVectors(at[j], at[i]);
    b.subVectors(at[k], at[i]);
    const [[u0, v0], [u1, v1], [u2, v2]] = [i, j, k].map(uvOf);
    const area = Math.abs((u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0));
    // Quanto do atlas cabe num metro deste lado, medido no maior triângulo dele.
    if (area > s.area) {
      s.area = area;
      s.scale = [[v2 - v0, v1 - v0], [u1 - u0, u2 - u0]].map(([p, q], k) => area / (k ? b.clone().multiplyScalar(p).addScaledVector(a, -q) : a.clone().multiplyScalar(p).addScaledVector(b, -q)).length());
    }
    s.out.add(a.cross(b));
  }
  for (const i of used) {
    const s = sides[side[i]];
    s.middle.add(at[i]);
    s.uv[0] += faceUv.getX(i);
    s.uv[1] += faceUv.getY(i);
    s.n++;
  }
  const boxes = new Map(Array.from(members, ([k, points]) => [k, new Box3().setFromPoints(points)]));
  for (const i of used) {
    const s = sides[side[i]];
    if (!s.n) continue;
    s.out.normalize();
    s.middle.divideScalar(s.n);
    s.uv = s.uv.map((v) => v / s.n);
    s.n = 0;
    const heights = members.get(block[ids[i]])!.map((v) => v.dot(s.out));
    // De um bloco que só mostra a frente não se sabe a fundura: ganha uma qualquer, e um fundo.
    s.alone = Math.max(...heights) - Math.min(...heights) < 0.4;
    s.floor = s.alone ? Math.max(...heights) - 0.55 - 0.45 * rand() : Math.min(...heights);
    boxes.get(block[ids[i]])!.expandByPoint(a.copy(s.middle).addScaledVector(s.out, s.floor - s.middle.dot(s.out)));
  }

  const cores = new Map(Array.from(boxes, ([k, box]) => [k, [...box.getCenter(a).toArray(), rand()]]));
  const out: Record<string, number[]> = { position: [], normal: [], sheetUv: [], color: [], faceUv: [], piece: [] };
  const push = (i: number, { x, y, z }: Vector3, uv: readonly number[], inner = true): number => {
    out.position.push(x, y, z);
    out.normal.push(normal.getX(i), normal.getY(i), normal.getZ(i));
    // Os lados novos não estão na folha de luz: o shader os reconhece pela coordenada negativa.
    out.sheetUv.push(...(inner ? [0, -1] : [sheetUv.getX(i), sheetUv.getY(i)]));
    for (let k = 0; k < 4; k++) out.color.push(color.array[i * 4 + k]);
    out.faceUv.push(...uv);
    out.piece.push(...cores.get(block[ids[i]])!);
    return out.piece.length / 4 - 1;
  };
  const once = <T>(make: (i: number) => T) => {
    const made = new Map<number, T>();
    return (i: number): T => {
      if (!made.has(i)) made.set(i, make(i));
      return made.get(i)!;
    };
  };
  const skin = once((i) => push(i, at[i], uvOf(i), false));
  const rim = once((i) => push(i, at[i], uvOf(i)));
  const bottom = (i: number, v: Vector3) => v.clone().addScaledVector(sides[i].out, sides[i].floor - v.dot(sides[i].out));
  const foot = once((i) => {
    const s = sides[side[i]];
    const p = bottom(side[i], at[i]);
    return s.alone ? p.lerp(bottom(side[i], s.middle), 0.12 * rand()) : p;
  });
  // A parede nova é a face escaneada dobrada na beirada: entra por ela tantos metros quantos o bloco tem de fundo.
  const deep = [0, 1].map((k) =>
    once((i) => {
      const s = sides[side[i]];
      const uv = uvOf(i);
      const cells = k ? 2 * rows : columns;
      const within = (uv[k] * cells) % 1;
      uv[k] += (within > 0.5 ? -1 : 1) * Math.min((at[i].dot(s.out) - s.floor) * s.scale[k], (0.95 * Math.max(within, 1 - within)) / cells);
      return push(i, foot(i), uv);
    }),
  );
  const rear = once((i) => push(i, foot(i), uvOf(i)));
  const hub = new Map<number, number>();

  const edges = new Set<number>();
  const edge = (i: number, j: number) => ids[i] * at.length + ids[j];
  index.forEach((i, k) => edges.add(edge(i, index[k % 3 < 2 ? k + 1 : k - 2])));
  const triangles = index.map(skin);
  index.forEach((i, k) => {
    const j = index[k % 3 < 2 ? k + 1 : k - 2];
    if (ids[i] === ids[j] || edges.has(edge(j, i))) return;
    const s = sides[side[i]];
    const [du, dv] = uvOf(i).map((v, k) => Math.abs(uvOf(j)[k] - v) / s.scale[k]);
    const low = deep[du > dv ? 1 : 0];
    triangles.push(rim(j), rim(i), low(i), rim(j), low(i), low(j));
    if (!s.alone) return;
    if (!hub.has(side[i])) hub.set(side[i], push(i, bottom(side[i], s.middle), s.uv));
    triangles.push(rear(j), rear(i), hub.get(side[i])!);
  });

  const broken = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(triangles), 1));
  for (const [name, values] of Object.entries(out)) {
    const size = values.length / (out.piece.length / 4);
    broken.setAttribute(name, name === 'color' ? new BufferAttribute(Uint8Array.from(values), size, true) : new BufferAttribute(Float32Array.from(values), size));
  }
  return broken;
}

/** Ramos em cartões: cada cartão é um pedaço, e leva o meio dele e um sorteio. */
export function cards(g: BufferGeometry, rand: () => number): BufferGeometry {
  const at = spots(g);
  const ids = weld(at);
  const { of, count } = join(Array.from(g.index!.array, (i) => ids[i]), at.length);
  const boxes = Array.from({ length: count }, () => new Box3());
  at.forEach((v, i) => boxes[of[ids[i]]].expandByPoint(v));
  const cores = boxes.map((b) => [...b.getCenter(new Vector3()).toArray(), rand()]);
  const piece = Float32Array.from(at.flatMap((_, i) => cores[of[ids[i]]]));
  return g.setAttribute('piece', new BufferAttribute(piece, 4));
}

/**
 * A folhagem de uma formação que se parte: os mesmos cartões e, espalhadas por eles, `count` folhas soltas, que o material
 * só mostra quando o cartão se desfaz (o sorteio delas passa de 1). `loose` traz os modelos, um quadrado de 4 pontos cada.
 */
export function shed(g: BufferGeometry, loose: BufferGeometry, count: number, rand: () => number): BufferGeometry {
  const at = spots(g);
  const models = spots(loose);
  const old = g.index!.array;
  const index = Array.from(old);
  const more: Record<string, number[]> = { position: [], sheetUv: [], color: [], piece: [] };
  for (let i = 0; i < count; i++) {
    const t = 3 * Math.floor((rand() * old.length) / 3);
    const [a, b, c] = [at[old[t]], at[old[t + 1]], at[old[t + 2]]];
    const [u, v] = [rand(), rand()].sort();
    const middle = a.clone().multiplyScalar(u).addScaledVector(b, v - u).addScaledVector(c, 1 - v);
    const model = 4 * Math.floor((rand() * models.length) / 4);
    const luck = 1 + rand();
    const first = at.length + i * 4;
    for (const k of [0, 1, 2, 2, 1, 3]) index.push(first + k);
    for (let k = model; k < model + 4; k++) {
      more.position.push(middle.x + models[k].x, middle.y + models[k].y, middle.z + models[k].z);
      more.sheetUv.push(loose.attributes.sheetUv.getX(k), loose.attributes.sheetUv.getY(k));
      more.color.push(...Array.from({ length: 4 }, (_, j) => loose.attributes.color.array[k * 4 + j]));
      more.piece.push(middle.x, middle.y, middle.z, luck);
    }
  }
  const out = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(index), 1));
  for (const [name, values] of Object.entries(more)) {
    const { array, itemSize, normalized } = g.attributes[name];
    const all = new (array.constructor as Float32ArrayConstructor)(array.length + values.length);
    all.set(array);
    all.set(values, array.length);
    out.setAttribute(name, new BufferAttribute(all, itemSize, normalized));
  }
  return out;
}
