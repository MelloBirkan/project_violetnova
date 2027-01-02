import { BufferAttribute, BufferGeometry, Vector3, type InterleavedBufferAttribute } from 'three';
import { SUN_DIR } from '../../render/stage';
import type { Tier } from '../../render/types';
import { RUINS } from '../kit/rock';

/** Metros do caminho até onde o portal se desfaz, e quanto abaixo do meio do vão. Dali para fora ele fica de pé, com um rombo no meio. */
const BLAST = { side: 5.8, low: 6.5 };
/** Metros do menor caco que ainda voa, por nível: os que faltam somem na nuvem de geada no instante do golpe. */
const LEAST: Record<Tier, number> = { 0: 4.5, 1: 2.6, 2: 1 };
/** Em quantos pedaços se parte um cristal grande, por nível. */
const MOST: Record<Tier, number> = { 0: 2, 1: 4, 2: 5 };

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
/** E as que já estavam tapadas por outra peça: só se veem no que voa. */
const COVERED: readonly [number, number] = [0, -2];
/** No arquivo, a face enterrada ou de costas para o voo aponta para o canto da folha. */
const hidden = (sheetUv: BufferAttribute | InterleavedBufferAttribute, i: number) => sheetUv.getX(i) > 0.9998;

/** De que peça é cada ponto: a cor guarda o número dela em dois bytes. */
const ownerOf = ({ color }: BufferGeometry['attributes'], i: number) => color.array[i * 4] + 256 * color.array[i * 4 + 1];

/** Do cristal maciço, só as faces que se veem enquanto ele está inteiro. */
export const shown = (solid: BufferGeometry) => keep(solid, (i) => !hidden(solid.attributes.sheetUv, i));

/** Só as `most` maiores peças de uma malha: as que fazem a sombra dela. */
export function bulk(g: BufferGeometry, most: number): BufferGeometry {
  const p = g.attributes.position.array;
  /** Por peça, os dois cantos da caixa em que ela cabe. */
  const boxes = new Map<number, number[]>();
  for (let i = 0; i < p.length / 3; i++) {
    const id = ownerOf(g.attributes, i);
    let box = boxes.get(id);
    if (!box) boxes.set(id, (box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]));
    for (let k = 0; k < 3; k++) {
      box[k] = Math.min(box[k], p[i * 3 + k]);
      box[k + 3] = Math.max(box[k + 3], p[i * 3 + k]);
    }
  }
  const long = [...boxes].map(([id, b]) => [id, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2])]);
  const big = new Set(long.sort((a, b) => b[1] - a[1]).slice(0, most).map(([id]) => id));
  return keep(g, (i) => big.has(ownerOf(g.attributes, i)));
}

/** Os triângulos cujo primeiro ponto passa em `test`, com os pontos que eles usam: o resto não vai para a placa de vídeo. */
function keep({ attributes, index }: BufferGeometry, test: (i: number) => boolean): BufferGeometry {
  const from = index!.array;
  const place = new Int32Array(attributes.position.count).fill(-1);
  const used: number[] = [];
  const corners: number[] = [];
  for (let t = 0; t < from.length; t += 3) {
    if (!test(from[t])) continue;
    for (let k = t; k < t + 3; k++) {
      if (place[from[k]] < 0) place[from[k]] = used.push(from[k]) - 1;
      corners.push(place[from[k]]);
    }
  }
  const part = new BufferGeometry().setIndex(corners);
  for (const [name, { array, itemSize, normalized }] of Object.entries(attributes)) {
    const few = array.slice(0, used.length * itemSize);
    for (let k = 0; k < few.length; k++) few[k] = array[used[(k / itemSize) | 0] * itemSize + (k % itemSize)];
    part.setAttribute(name, new BufferAttribute(few, itemSize, normalized));
  }
  return part;
}

/**
 * O portal partido, como vai para a tela: no meio, os cacos; dos lados e no fundo, o que fica de pé, só com as faces que se
 * veem. `shade` é a parte dele, das maiores peças, que faz a sombra.
 */
export function ruin(solid: BufferGeometry, rand: () => number, tier: Tier, shady: number): { broken: BufferGeometry; shade: BufferGeometry } {
  const broken = splinters(solid, rand, MOST[tier], LEAST[tier]);
  return { broken, shade: bulk(broken, shady / 2) };
}

/**
 * Racha os cristais ao comprido, em lascas que afinam, e parte ao meio as muito compridas. Tudo é convexo, então cada corte é
 * um plano e a face nova fecha os dois lados. Em `piece`, o meio do caco e, em w, o tamanho e a sorte dele: oitavos de metro antes da
 * vírgula, a sorte depois; -2 no que fica de pé (-1 é o portal inteiro). Com `least`, só o que se vê: nem caco menor que isso, em
 * metros, nem face tapada no que fica de pé.
 */
export function splinters(g: BufferGeometry, rand: () => number, most = 6, least = 0): BufferGeometry {
  const { position, normal, sheetUv, color } = g.attributes as Record<string, BufferAttribute>;
  const index = g.index!.array;
  // Cada face tem os pontos só dela: os que dividem um triângulo são da mesma.
  const face = Uint32Array.from({ length: position.count }, (_, i) => i);
  const first = (i: number) => {
    while (face[i] !== i) i = face[i] = face[face[i]];
    return i;
  };
  /** Os triângulos de cada sólido: o lugar do primeiro canto deles em `index`. */
  const solids = new Map<number, number[]>();
  for (let t = 0; t < index.length; t += 3) {
    face[first(index[t + 1])] = face[first(index[t + 2])] = first(index[t]);
    const id = ownerOf(g.attributes, index[t]);
    const mine = solids.get(id);
    if (mine) mine.push(t);
    else solids.set(id, [t]);
  }

  const out = { position: [] as number[], normal: [] as number[], sheetUv: [] as number[], color: [] as number[], piece: [] as number[] };
  const triangles: number[] = [];
  const place = new Int32Array(position.count).fill(-1);
  const add = (p: ArrayLike<number>, n: ArrayLike<number>, uv: ArrayLike<number>, look: ArrayLike<number>, middle: Vector3, w: number) => {
    out.normal.push(n[0], n[1], n[2]);
    out.sheetUv.push(uv[0], uv[1]);
    out.color.push(look[0], look[1], look[2], look[3]);
    out.piece.push(middle.x, middle.y, middle.z, w);
    return out.position.push(p[0], p[1], p[2]) / 3 - 1;
  };
  for (const mine of solids.values()) {
    const look = color.array.slice(index[mine[0]] * 4, index[mine[0]] * 4 + 4);
    const slab = !look[3];
    const box = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
    const at = new Vector3();
    for (const t of mine)
      for (let k = t; k < t + 3; k++) {
        at.fromArray(position.array, index[k] * 3);
        box[0].min(at);
        box[1].max(at);
      }
    const [low, high] = box;
    const middle = low.clone().add(high).multiplyScalar(0.5);
    // A laje comprida se parte primeiro na beira do rombo: o meio dela voa, as pontas ficam. A que só passa um pouco vai ou fica inteira.
    const cuts = slab ? EDGES.filter(([n, d]) => n.dot(low) < d - 2 && n.dot(high) > d + 2) : [];
    // O cristal dos lados só fica se nasce da laje, embaixo.
    if (!cuts.length && (slab ? outside(middle) : low.y < -3 && Math.max(low.x, -high.x) > BLAST.side)) {
      for (const t of mine) {
        if (least && hidden(sheetUv, index[t])) continue;
        for (let k = t; k < t + 3; k++) {
          const i = index[k];
          if (place[i] < 0) place[i] = add(position.array.subarray(i * 3, i * 3 + 3), normal.array.subarray(i * 3, i * 3 + 3), hidden(sheetUv, i) ? COVERED : sheetUv.array.subarray(i * 2, i * 2 + 2), look, middle, STANDS);
          triangles.push(place[i]);
        }
      }
      continue;
    }
    if (high.distanceTo(low) < least) continue;

    const faces = new Map<number, Face>();
    for (const t of mine) {
      const id = first(index[t]);
      let f = faces.get(id);
      if (!f) faces.set(id, (f = { n: new Vector3().fromBufferAttribute(normal, index[t]).normalize(), points: [] }));
      for (let k = t; k < t + 3; k++) {
        const i = index[k];
        if (place[i] === SEEN) continue;
        place[i] = SEEN;
        f.points.push({ p: new Vector3().fromArray(position.array, i * 3), uv: hidden(sheetUv, i) ? COVERED : [sheetUv.array[i * 2], sheetUv.array[i * 2 + 1]] });
      }
    }
    for (const f of faces.values()) round(f);
    const whole = measure([...faces.values()]);
    const parts = cuts.reduce((chunks, [n, d]) => chunks.flatMap((c) => slice(c, n, d) ?? [c]), [whole]);
    const pieces = parts.filter((c) => !slab || !outside(c.middle));
    const rest = parts.filter((c) => slab && outside(c.middle));
    // Os grandes dão muitas lascas; os miúdos voam inteiros.
    const want = Math.min(most, Math.round(whole.long * whole.wide * (slab ? 0.03 : 0.2)));
    while (pieces.length && pieces.length < want) {
      pieces.sort((a, b) => b.long * b.wide - a.long * a.wide);
      const big = pieces.shift()!;
      const halves = cut(big, slab, rand);
      if (!halves) {
        pieces.unshift(big);
        break;
      }
      pieces.push(...halves);
    }
    for (const [k, { faces: sides, middle, long }] of [...pieces, ...rest].entries()) {
      const flies = k < pieces.length;
      if (flies && long < least) continue;
      const w = flies ? Math.max(1, Math.round(long * 8)) + 0.99 * rand() : STANDS;
      for (const { n, points } of sides) {
        if (least && !flies && points[0].uv === COVERED) continue;
        const [base] = points.map(({ p, uv }) => add([p.x, p.y, p.z], [n.x, n.y, n.z], uv, look, middle, w));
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

/** O que `piece` traz no lugar do tamanho, no que fica de pé. */
const STANDS = -2;
/** Marca de ponto que já entrou numa face. */
const SEEN = -3;

/** A beira do rombo: planos n·p = d. */
const EDGES: readonly [Vector3, number][] = [
  [new Vector3(1, 0, 0), BLAST.side],
  [new Vector3(1, 0, 0), -BLAST.side],
  [new Vector3(0, 1, 0), -BLAST.low],
];
const outside = (middle: Vector3) => Math.abs(middle.x) > BLAST.side || middle.y < -BLAST.low;

/** Põe os pontos de uma face convexa em volta dela, no sentido que olha para fora. */
function round(face: Face): void {
  const { n, points } = face;
  const middle = points.reduce((m, { p }) => m.add(p), new Vector3()).divideScalar(points.length);
  const u = points[0].p.clone().sub(middle).normalize();
  const v = n.clone().cross(u);
  const from = new Vector3();
  const turned = points.map((q) => ({ q, turn: Math.atan2(from.subVectors(q.p, middle).dot(v), from.dot(u)) }));
  face.points = turned.sort((a, b) => a.turn - b.turn).map(({ q }) => q);
}

function measure(faces: Face[]): Chunk {
  const points = faces.flatMap((f) => f.points.map((q) => q.p));
  const middle = points.reduce((m, p) => m.add(p), new Vector3()).divideScalar(points.length);
  const end = farthest(points, middle);
  const along = farthest(points, end).clone().sub(end);
  const long = along.length();
  along.normalize();
  const from = new Vector3();
  let wide = 0;
  for (const p of points) wide = Math.max(wide, from.subVectors(p, middle).cross(along).lengthSq());
  return { faces, middle, along, long, wide: 2 * Math.sqrt(wide) };
}

function farthest(points: readonly Vector3[], from: Vector3): Vector3 {
  let [best, far] = [points[0], -1];
  for (const p of points) {
    const d = p.distanceToSquared(from);
    if (d > far) [best, far] = [p, d];
  }
  return best;
}

/** Corta um pedaço em dois por um plano que passa perto do meio dele. A laje parte a prumo, como um vidro deitado. */
function cut(chunk: Chunk, slab: boolean, rand: () => number): [Chunk, Chunk] | undefined {
  const { middle, along, long, wide } = chunk;
  const side = new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).projectOnPlane(along).normalize();
  // Comprido demais, o cristal quebra de través, na diagonal; senão, racha ao comprido.
  const n = slab ? new Vector3(rand() - 0.5, 0, rand() - 0.5) : long > 5 * wide ? along.clone().addScaledVector(side, 0.8) : side.addScaledVector(along, (rand() - 0.5) * 0.24);
  n.normalize();
  return slice(chunk, n, n.dot(middle) + (rand() - 0.5) * 0.2 * wide);
}

/** Os dois lados do plano n·p = d, fechados por uma face nova. Nada, se ele não atravessa o pedaço. */
function slice({ faces }: Chunk, n: Vector3, d: number): [Chunk, Chunk] | undefined {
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

const SUN = SUN_DIR.toArray().map((v) => v.toFixed(5)).join(', ');

/**
 * O voo dos cacos, no lugar de `breakGlsl` (kit/rock.ts), com a mesma cara. Aqui a câmera passa pelo meio deles: o que está perto do
 * eixo do olhar sai de lado, depressa, e já moído; e nenhum caco ocupa mais que um tanto da tela, menos ainda na frente da nave.
 * O mar é névoa: eles mergulham nele e somem.
 */
export const burstGlsl = (gravity: number) => /* glsl */ `
attribute vec4 piece;
uniform vec4 uBreak[${RUINS}]; uniform vec3 uBlow[${RUINS}];
vec4 breakUp(inout vec3 p) {
  vec4 sun = vec4(${SUN}, 0.0);
  if (piece.w < 0.0) return sun;
  float id = getIndirectIndex(gl_DrawID), size = floor(piece.w) / 8.0;
  for (int i = 0; i < ${RUINS}; i++) {
    if (uBreak[i].y < 0.0 || abs(uBreak[i].x - id) > 0.5) continue;
    vec3 luck = fract(fract(piece.w) * vec3(17.0, 53.0, 91.0));
    float far = distance(piece.xyz, uBlow[i]);
    // A trinca corre a partir do golpe; quem está longe ainda espera o apoio ruir.
    float t = uBreak[i].y - far * 0.006 - 0.2 * luck.x * smoothstep(8.0, 14.0, far);
    if (t <= 0.0) continue;
    // O olhar passa um pouco acima da nave.
    vec2 side = piece.xy - vec2(0.0, uBlow[i].y + 0.8) + (luck.xy - 0.5) * 1.2;
    float off = length(side), lane = 1.0 - smoothstep(3.0, 10.0, off);
    vec3 v = vec3(side / max(off, 0.3) * (4.0 + 15.0 * lane) * (0.55 + 0.8 * luck.z), 0.0) + (luck - 0.5) * vec3(4.0, 5.0, 5.0);
    v.y += 1.5;
    v.z -= uBreak[i].w * (0.1 + 0.25 * luck.z) * lane;
    vec3 flown = v * t - vec3(0.0, ${(gravity / 2).toFixed(3)} * t * t, 0.0);
    float turn = (0.8 + 4.0 * luck.y * luck.y + 4.0 * lane) * t;
    vec3 axis = normalize(luck.zxy - 0.5 + 0.02);
    float c = cos(turn), s = sin(turn);
    vec3 at = (getBatchingMatrix(id) * vec4(piece.xyz + flown, 1.0)).xyz - cameraPosition;
    float ahead = max(0.0, -at.z - 1.0), wide = length(at.xy + vec2(0.0, 1.2)) / max(1.0, -at.z);
    float keep = mix(1.0, min(1.0, ahead * mix(0.15, 0.5, smoothstep(0.25, 0.9, wide)) / size), smoothstep(0.0, 0.1, t));
    keep *= smoothstep(-2.5, -0.5, at.y + cameraPosition.y);
    vec3 q = (p - piece.xyz) * keep;
    p = piece.xyz + q * c + cross(axis, q) * s + axis * dot(axis, q) * (1.0 - c) + flown;
    sun.xyz = sun.xyz * c - cross(axis, sun.xyz) * s + axis * dot(axis, sun.xyz) * (1.0 - c);
    sun.w = clamp(turn * 4.0, 0.0, 1.0);
  }
  return sun;
}
`;
