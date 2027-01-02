import { Box3, BufferAttribute, BufferGeometry, Vector3, type InterleavedBufferAttribute } from 'three';

interface Point {
  p: Vector3;
  uv: readonly [number, number];
}

/** Uma face de um pedaço: polígono convexo e plano. */
interface Face {
  n: Vector3;
  points: Point[];
}

/** Um cristal, uma laje ou um caco deles. */
interface Chunk {
  faces: Face[];
  middle: Vector3;
  /** Para onde ele é comprido, e quanto. */
  along: Vector3;
  long: number;
  wide: number;
}

/** As faces que só aparecem quando o cristal racha não estão na folha: o shader as reconhece pela coordenada negativa. */
const INSIDE: readonly [number, number] = [0, -1];
/** No arquivo, a face enterrada ou de costas para o voo aponta para o canto da folha. */
const hidden = (sheetUv: BufferAttribute | InterleavedBufferAttribute, i: number) => sheetUv.getX(i) > 0.9998;

/** De que peça é cada ponto: a cor guarda o número dela em dois bytes. */
const ownerOf = ({ color }: BufferGeometry['attributes'], i: number) => color.array[i * 4] + 256 * color.array[i * 4 + 1];

/** Do cristal maciço, só as faces que se veem enquanto ele está inteiro: de todas as peças ou das `most` maiores. */
export function shown(solid: BufferGeometry, most = Infinity): BufferGeometry {
  const { attributes, index } = solid;
  const boxes = new Map<number, Box3>();
  const at = new Vector3();
  for (let i = 0; i < attributes.position.count; i++) {
    const owner = ownerOf(attributes, i);
    if (!boxes.has(owner)) boxes.set(owner, new Box3());
    boxes.get(owner)!.expandByPoint(at.fromBufferAttribute(attributes.position, i));
  }
  const long = new Map([...boxes].map(([owner, box]) => [owner, box.getSize(at).length()]));
  const big = new Set([...long.keys()].sort((a, b) => long.get(b)! - long.get(a)!).slice(0, most));
  const corners = Array.from(index!.array).filter((_, k, all) => !hidden(attributes.sheetUv, all[k - (k % 3)]) && big.has(ownerOf(attributes, all[k])));
  // Só os pontos que essas faces usam vão para a placa de vídeo.
  const used = [...new Set(corners)];
  const place = new Map(used.map((i, k) => [i, k]));
  const part = new BufferGeometry().setIndex(corners.map((i) => place.get(i)!));
  for (const [name, { array, itemSize, normalized }] of Object.entries(attributes)) {
    const few = array.slice(0, used.length * itemSize);
    used.forEach((i, k) => few.set(array.subarray(i * itemSize, (i + 1) * itemSize), k * itemSize));
    part.setAttribute(name, new BufferAttribute(few, itemSize, normalized));
  }
  return part;
}

/**
 * Racha os cristais ao comprido, em lascas que afinam, e parte ao meio as muito compridas. Tudo é convexo, então cada corte é
 * um plano e a face nova fecha os dois lados.
 */
export function splinters(g: BufferGeometry, rand: () => number): BufferGeometry {
  const { position, normal, sheetUv, color } = g.attributes as Record<string, BufferAttribute>;
  const index = g.index!.array;
  // Cada face tem os pontos só dela: os que dividem um triângulo são da mesma.
  const face = Uint32Array.from({ length: position.count }, (_, i) => i);
  const first = (i: number) => {
    while (face[i] !== i) i = face[i] = face[face[i]];
    return i;
  };
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) face[first(index[t + k])] = first(index[t]);
  /** Por sólido, o aspecto e as faces dele. A cor diz de quem é cada ponto. */
  const solids = new Map<number, { look: ArrayLike<number>; faces: Map<number, Face> }>();
  for (const i of new Set(index)) {
    const look = color.array.slice(i * 4, i * 4 + 4);
    const id = ownerOf(g.attributes, i);
    if (!solids.has(id)) solids.set(id, { look, faces: new Map() });
    const { faces } = solids.get(id)!;
    if (!faces.has(first(i))) faces.set(first(i), { n: new Vector3().fromBufferAttribute(normal, i).normalize(), points: [] });
    faces.get(first(i))!.points.push({ p: new Vector3().fromBufferAttribute(position, i), uv: hidden(sheetUv, i) ? INSIDE : [sheetUv.getX(i), sheetUv.getY(i)] });
  }

  const out = { position: [] as number[], normal: [] as number[], sheetUv: [] as number[], color: [] as number[], piece: [] as number[] };
  const triangles: number[] = [];
  for (const { look, faces } of solids.values()) {
    for (const f of faces.values()) round(f);
    const pieces = [measure([...faces.values()])];
    const slab = !look[3];
    // Os grandes dão muitas lascas; os miúdos voam inteiros.
    const want = Math.min(6, Math.round(pieces[0].long * pieces[0].wide * (slab ? 0.03 : 0.2)));
    while (pieces.length < want) {
      pieces.sort((a, b) => b.long * b.wide - a.long * a.wide);
      const big = pieces.shift()!;
      const halves = cut(big, slab, rand);
      if (!halves) {
        pieces.unshift(big);
        break;
      }
      pieces.push(...halves);
    }
    for (const { faces: sides, middle } of pieces) {
      const luck = rand();
      for (const { n, points } of sides) {
        const base = out.position.length / 3;
        for (const { p, uv } of points) {
          out.position.push(p.x, p.y, p.z);
          out.normal.push(n.x, n.y, n.z);
          out.sheetUv.push(...uv);
          out.color.push(look[0], look[1], look[2], look[3]);
          out.piece.push(middle.x, middle.y, middle.z, luck);
        }
        for (let k = 1; k < points.length - 1; k++) triangles.push(base, base + k, base + k + 1);
      }
    }
  }
  const broken = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(triangles), 1));
  const count = out.position.length / 3;
  for (const [name, values] of Object.entries(out))
    broken.setAttribute(name, name === 'color' ? new BufferAttribute(Uint8Array.from(values), 4, true) : new BufferAttribute(Float32Array.from(values), values.length / count));
  return broken;
}

/** Põe os pontos de uma face convexa em volta dela, no sentido que olha para fora. */
function round(face: Face): void {
  const { n, points } = face;
  const middle = points.reduce((m, { p }) => m.add(p), new Vector3()).divideScalar(points.length);
  const u = points[0].p.clone().sub(middle).normalize();
  const v = n.clone().cross(u);
  const turn = new Map(points.map((q) => [q, Math.atan2(q.p.clone().sub(middle).dot(v), q.p.clone().sub(middle).dot(u))]));
  points.sort((a, b) => turn.get(a)! - turn.get(b)!);
}

function measure(faces: Face[]): Chunk {
  const points = faces.flatMap((f) => f.points.map((q) => q.p));
  const middle = points.reduce((m, p) => m.add(p), new Vector3()).divideScalar(points.length);
  const far = (from: Vector3) => points.reduce((best, p) => (p.distanceToSquared(from) > best.distanceToSquared(from) ? p : best), points[0]);
  const end = far(middle);
  const along = far(end).clone().sub(end);
  const long = along.length();
  along.normalize();
  const wide = 2 * Math.max(...points.map((p) => p.clone().sub(middle).projectOnPlane(along).length()));
  return { faces, middle, along, long, wide };
}

/** Corta um pedaço em dois por um plano que passa perto do meio dele. A laje parte a prumo, como um vidro deitado. */
function cut({ faces, middle, along, long, wide }: Chunk, slab: boolean, rand: () => number): [Chunk, Chunk] | undefined {
  const side = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).projectOnPlane(along).normalize();
  // Comprido demais, o cristal quebra de través, na diagonal; senão, racha ao comprido.
  const n = slab ? new Vector3(rand() - 0.5, 0, rand() - 0.5) : long > 5 * wide ? along.clone().addScaledVector(side, 0.8) : side.addScaledVector(along, (rand() - 0.5) * 0.24);
  n.normalize();
  const d = n.dot(middle) + (rand() - 0.5) * 0.2 * wide;
  const sides: [Face[], Face[]] = [[], []];
  const rim: Point[] = [];
  for (const face of faces) {
    const keep: [Point[], Point[]] = [[], []];
    face.points.forEach((a, i) => {
      const b = face.points[(i + 1) % face.points.length];
      const [ea, eb] = [n.dot(a.p) - d, n.dot(b.p) - d];
      keep[ea > 0 ? 0 : 1].push(a);
      if (ea > 0 === eb > 0) return;
      const t = ea / (ea - eb);
      const at: Point = { p: a.p.clone().lerp(b.p, t), uv: [a.uv[0] + (b.uv[0] - a.uv[0]) * t, a.uv[1] + (b.uv[1] - a.uv[1]) * t] };
      keep[0].push(at);
      keep[1].push(at);
      rim.push({ p: at.p, uv: INSIDE });
    });
    keep.forEach((points, k) => points.length > 2 && sides[k].push({ n: face.n, points }));
  }
  if (rim.length < 3 || sides[0].length < 3 || sides[1].length < 3) return undefined;
  return [-1, 1].map((s, k) => {
    const cap = { n: n.clone().multiplyScalar(s), points: [...rim] };
    round(cap);
    return measure([...sides[k], cap]);
  }) as [Chunk, Chunk];
}
