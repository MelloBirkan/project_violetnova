import { BatchedMesh, BufferAttribute, BufferGeometry, Group, MathUtils, Matrix4, MeshDepthMaterial, Vector3, Vector4, type Material, type Mesh, type WebGLProgramParametersWithUniforms } from 'three';
import { CFG } from '../../config';
import type { Frame, Part, Tier } from '../../render/types';
import type { Gate } from '../../sim/gates';
import { rng } from '../../sim/rng';
import { breath } from '../../pace';
import type { Assets } from './assets';
import { crossed, fracture, mirror, nuclei, sturdy, whole } from './fracture';
import { bricks, cards, shed } from './masonry';
import { breakGlsl, rockShader, RUINS, SIDE, type RockUniforms, type Skin } from './rock';

/** Com `lean: 'sombra'`, metros de aresta que pode ir de um pedaço a outro (`crossed`), por nível. */
export const ACROSS: Record<Tier, number> = { 0: 2.8, 1: 1.3, 2: 1.3 };
/** Metros da câmera até onde vale a malha fina, por nível de qualidade, se o mundo não disser outra coisa. */
const NEAR: Record<Tier, number> = { 0: 80, 1: 120, 2: 150 };
/** Metros da câmera em que o mapa de sombra (render/stage.ts) já acabou. A sombra cai para a frente: um portal além daqui não chega a ele. */
const SHADED = 312;
/** Metros atrás da câmera em que um portal desfeito já não tem nada à vista. */
const SPENT = 45;
/** Metros atrás da câmera em que o portal inteiro já saiu da tela, com as pedras do pé, que vão até 19 m do meio. A sombra dele ainda pode aparecer. */
const BEHIND = 20;
/** Portais vivos ao mesmo tempo, com os 36 m do Difícil entre eles: de 60 m atrás até o horizonte. */
export const SLOTS = 17;

interface Site {
  tier: Tier;
  /**
   * Pasta com `portais-<nível>.glb` e, para a pedra, `folha-<nível>.jpg` e o detalhe dela, feitos por um script de portais:
   * `grao.jpg` e `grao-leve.jpg`, ou `faces-<nível>.webp` quando é de cantaria.
   */
  assets: Assets;
  /** Altura do chão num ponto do mundo. */
  ground: (x: number, z: number) => number;
  /** Metros da câmera até onde vale a malha fina, no lugar de `NEAR`: onde a troca não se vê, ela pode vir antes. */
  near?: number;
  /** Metros da câmera em que o ar do mundo já cobriu tudo: dali em diante o portal nem é desenhado. */
  gone?: number;
  /** Metros atrás da câmera em que a sombra do portal já não alcança a tela: dali para trás ele também não é desenhado. */
  past?: number;
  /** Quantos portais à frente são desenhados, onde cada um tapa os de trás. A sombra dos outros continua no chão. */
  most?: number;
  /**
   * A sombra no chão sai da malha de longe, por um décimo do custo: serve a quem tem de longe o mesmo contorno que de perto,
   * como toda cantaria. Um número: só além desses metros da câmera, para quem não tem. Onde o arquivo traz uma malha só para
   * isso, `<nome>-sombra`, é ela que vale.
   */
  farShade?: boolean | number;
  /**
   * Conta menor ainda: além de `farShade`, abaixo do nível 2 é a malha de longe que se parte. Com 'sombra', quem se parte é
   * sempre a fina, e a de longe, partida nos mesmos lugares, só faz a sombra dos pedaços.
   */
  lean?: boolean | 'sombra';
}

interface Stony {
  /** Gravidade do mundo no jogo, em m/s²: é com ela que os pedaços caem. */
  gravity: number;
  skin: Skin;
  /** O material em que a pedra é pintada: com luz, `vertexColors: true` e `shadowSide: FrontSide`, ou `DoubleSide` se a malha de longe tiver frestas. `patch` vai no `onBeforeCompile`. */
  material: (patch: (shader: WebGLProgramParametersWithUniforms) => void) => Material;
  /**
   * Folhagem presa à pedra: as malhas `<nome>-folhas`, um cartão por ramo; `<nome>-longe-folhas`, o que se vê delas de longe;
   * e `soltas`, as folhas em que os ramos se desfazem. O material é o de todas. É um segundo desenho, que anda, some e se
   * parte junto com a pedra. A cor dos vértices fica a cargo do material.
   */
  leaves?: (uniforms: RockUniforms) => Promise<Material>;
}

interface Airy {
  /** O que não é pedra traz os próprios materiais, o da tela e o do mapa de sombra, e se desfaz neles, sem se partir em pedaços. */
  body: (uniforms: RockUniforms) => Promise<[Material, Material]>;
  /**
   * A não ser que traga também como se parte: recebe a malha maciça e devolve o que dela se vê de perto, uma versão leve para o
   * mapa de sombra e os pedaços, com o atributo `piece`, também em duas: a da tela e a da sombra.
   */
  split?: (solid: BufferGeometry, rand: () => number) => { near: BufferGeometry; shade: BufferGeometry; ruin: { broken: BufferGeometry; shade: BufferGeometry } };
}

export type ArchesOptions = Site & (Stony | Airy);

/** A mesma geometria nos dois espelhamentos. */
type Pair = readonly [number, number];

interface Shape {
  near: Pair;
  far: Pair;
}

interface Arch extends Shape {
  /** A malha de perto, ou a de longe (`lean`), já dividida em pedaços. */
  broken: Pair;
  /** Altura do topo acima do meio do vão, no caminho da nave. */
  top: number;
  /** Espelhamento em que apareceu da última vez. */
  flip: 0 | 1;
}

interface Stones extends Shape {
  /** Onde as pedras entram no chão: x e z, um atrás do outro. */
  base: number[];
}

interface Piece<S extends Shape> {
  id: number;
  shape?: S;
  flip: 0 | 1;
}

interface Slot {
  gate?: Gate;
  near?: boolean;
  seen?: boolean;
  /** Se a sombra dele alcança o mapa de sombra. */
  shades?: boolean;
  /** Metros até a câmera. */
  distance?: number;
  arch: Piece<Arch>;
  wide: number;
  broken: boolean;
  /** Pedras caídas ao pé: à esquerda e à direita. */
  stones: [Piece<Stones>, Piece<Stones>];
}

/**
 * Portais de qualquer mundo: maciços com uma janela, mais ou menos enterrados conforme a altura do vão, com a luz assada na
 * folha. Tudo num só desenho. O mundo entra com os arquivos e com a cor (`skin`); o que não é pedra, com o corpo (`body`).
 */
export class Arches implements Part {
  readonly root = new Group();
  /** A pedra e, se o mundo tem, a folhagem: dois desenhos com as mesmas peças, nos mesmos lugares. */
  private readonly batches: BatchedMesh[] = [];
  /** A geometria da folhagem que acompanha cada geometria da pedra. */
  private readonly leafOf: number[] = [];
  /** A geometria que faz a sombra de cada uma. */
  private readonly shadeOf: number[] = [];
  private slots: Slot[] = [];
  protected readonly arches: Arch[] = [];
  private readonly stones: Stones[] = [];
  private readonly uniforms = {
    uNext: { value: 0 },
    uBreak: { value: Array.from({ length: RUINS }, () => new Vector4(0, -1, 0, 0)) },
    uBlow: { value: Array.from({ length: RUINS }, () => new Vector3()) },
  };
  /** Portais desfeitos, na ordem de `uBreak`. */
  private readonly ruins: (Slot | undefined)[] = [];
  private turn = 0;
  private speed = 0;
  private readonly matrix = new Matrix4();
  private readonly place4 = new Vector4();

  constructor(private readonly options: ArchesOptions) {}

  async load(): Promise<void> {
    const { options, uniforms } = this;
    const stony = 'skin' in options ? options : undefined;
    const faces = stony?.skin.faces;
    const { tier, lean = false, farShade = lean || !!faces } = options;
    const [model, [material, shadow], foliage] = await Promise.all([
      options.assets.model(`portais-${tier}.glb`),
      'body' in options ? options.body(uniforms) : this.stone(options),
      stony?.leaves?.(uniforms),
    ]);
    const meshes = new Map((model.children as Mesh[]).map((m) => [m.name, m]));
    const geometries: BufferGeometry[] = [];
    const twigs: BufferGeometry[] = [];
    const both = (g: BufferGeometry, twig?: BufferGeometry): Pair => {
      const leaf = twig ? twigs.push(twig, mirror(twig)) - 2 : -1;
      return [g, mirror(g, faces?.[0])].map((one, flip) => {
        this.leafOf.push(twig ? leaf + flip : -1);
        this.shadeOf.push(geometries.length);
        return geometries.push(one) - 1;
      }) as [number, number];
    };
    /** A folhagem de uma peça, sem as normais: o material não precisa delas. */
    const foliageOf = (name: string) => (foliage && meshes.has(`${name}-folhas`) ? unpack(meshes.get(`${name}-folhas`)!).deleteAttribute('normal') : undefined);
    const loose = foliage && unpack(meshes.get('soltas')!);
    for (const [name, mesh] of meshes) {
      if (/^soltas$|-(longe|folhas|sombra)$/.test(name)) continue;
      await breath();
      const solid = whole(unpack(mesh));
      const own = 'split' in options ? options.split?.(solid, rng(this.arches.length + 1)) : undefined;
      const fine = own?.near ?? solid;
      const [twig, veil] = [foliageOf(name), foliageOf(`${name}-longe`)];
      if (twig) cards(twig, rng(twigs.length + 1));
      const near = both(fine, twig);
      const coarse = whole(unpack(meshes.get(`${name}-longe`)!));
      const far = both(coarse, veil && whole(veil));
      const shade = (by: Pair, of: Pair) => of.forEach((id, flip) => (this.shadeOf[id] = by[flip]));
      await breath();
      const bulk = own ? both(own.shade) : meshes.has(`${name}-sombra`) ? both(whole(unpack(meshes.get(`${name}-sombra`)!))) : farShade && far;
      if (bulk) for (const of of [near, far]) shade(bulk, of);
      if (name.startsWith('pedras')) {
        this.stones.push({ near, far, base: footing(fine) });
        continue;
      }
      // Partir uma malha leva um instante: entre uma e outra, quem estiver na tela anda um quadro.
      await breath();
      const rand = rng(this.arches.length + 1);
      const split = async (): Promise<Pair> => {
        // No nível 0 quem se parte é a malha leve: aberta em blocos, a inteira passa do que ele aguenta.
        if (faces) return both(bricks(tier ? fine : coarse, faces, rand), twig && shed(twig, loose!, [250, 700, 1600][tier], rand));
        let cores = nuclei(fine, rand);
        await breath();
        if (lean === 'sombra') cores = sturdy(fine, cores);
        const luck = cores.map(rand);
        await breath();
        const light = lean === true && tier < 2;
        const ready = light ? coarse : lean === 'sombra' ? crossed(fine, cores, ACROSS[tier]) : fine;
        await breath();
        const blocks = fracture(ready, cores, rand, tier, luck);
        await breath();
        const broken = both(blocks);
        // A malha de longe se parte nos mesmos pedaços, e a sombra acompanha o voo deles.
        if (lean && !light) shade(both(fracture(coarse, cores, rand, tier, luck)), broken);
        return broken;
      };
      const ruin = own?.ruin;
      const broken = stony ? await split() : ruin ? both(ruin.broken) : near;
      if (ruin) shade(both(ruin.shade), broken);
      this.arches.push({ near, far, broken, top: crown(fine), flip: 0 });
    }
    const body = await this.draw(geometries, material);
    body.castShadow = true;
    body.customDepthMaterial = shadow;
    this.cheapen(body);
    if (foliage) await this.draw(twigs, foliage);
    const piece = (flip: 0 | 1, id: number) => ({ id, flip });
    this.slots = Array.from({ length: SLOTS }, (_, i) => ({ arch: piece(0, i * 3), wide: 1, broken: false, stones: [piece(0, i * 3 + 1), piece(1, i * 3 + 2)] }));
  }

  /** Abre a folha e o detalhe da pedra e faz os dois materiais: o da tela e o do mapa de sombra, em que ela também se parte. */
  private async stone({ tier, assets, skin, gravity, material }: Site & Stony): Promise<[Material, Material]> {
    const anisotropy = [2, 4, 8][tier];
    const [sheet, grain] = await Promise.all([
      assets.texture(`folha-${tier}.jpg`, { anisotropy }),
      skin.faces ? assets.texture(`faces-${tier}.webp`, { color: true, anisotropy }) : assets.texture(tier === 2 ? 'grao.jpg' : 'grao-leve.jpg', { repeat: true, anisotropy }),
    ]);
    const shadow = new MeshDepthMaterial();
    shadow.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <batching_pars_vertex>', `#include <batching_pars_vertex>\n${breakGlsl(gravity)}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nbreakUp(transformed);');
    };
    shadow.customProgramCacheKey = () => `portal|${gravity}`;
    return [material((shader) => rockShader(shader, tier, { sheet, grain }, this.uniforms, gravity, skin)), shadow];
  }

  /** No mapa de sombra, troca cada peça pela que faz a sombra dela (`shadeOf`) e mostra só os portais que ele alcança. */
  private cheapen(batch: BatchedMesh): void {
    const { farShade } = this.options;
    const sharp = typeof farShade === 'number' ? farShade : -Infinity;
    const shown = new Uint16Array(SLOTS * 3);
    batch.onBeforeShadow = (...args) => {
      shown.forEach((_, id) => (shown[id] = batch.getGeometryIdAt(id)));
      for (const slot of this.slots) {
        // A sombra de um monte de pedaços no ar não tem contorno que a malha leve estrague: vale de qualquer distância.
        for (const id of pieces(slot)) if (slot.distance! > sharp || (slot.broken && id === slot.arch.id)) batch.setGeometryIdAt(id, this.shadeOf[shown[id]]);
      }
      this.reveal('shades');
      BatchedMesh.prototype.onBeforeShadow.apply(batch, args);
      this.reveal('seen');
      shown.forEach((was, id) => batch.setGeometryIdAt(id, was));
    };
  }

  /** Deixa à mostra só a pedra dos portais que a tela (`seen`) ou o mapa de sombra (`shades`) alcançam. */
  private reveal(by: 'seen' | 'shades'): void {
    for (const slot of this.slots) if (slot.seen !== slot.shades) for (const id of pieces(slot)) this.batches[0].setVisibleAt(id, !!slot[by]);
  }

  /** Um desenho com todas as peças, ainda escondidas. */
  private async draw(geometries: readonly BufferGeometry[], material: Material): Promise<BatchedMesh> {
    const sum = (count: (g: BufferGeometry) => number) => geometries.reduce((n, g) => n + count(g), 0);
    const batch = new BatchedMesh(SLOTS * 3, sum((g) => g.attributes.position.count), sum((g) => g.index!.count), material);
    batch.receiveShadow = true;
    batch.frustumCulled = batch.sortObjects = false;
    for (const g of geometries) {
      await breath();
      batch.addGeometry(g);
    }
    for (let i = 0; i < SLOTS * 3; i++) {
      batch.setVisibleAt(batch.addInstance(0), false);
      // A tabela de cores tem que existir antes de o programa ser compilado, senão ele sai sem ela e trava o primeiro portal.
      batch.setColorAt(i, this.place4);
    }
    this.batches.push(batch);
    this.root.add(batch);
    return batch;
  }

  /** Mostra ou esconde uma peça. Nem toda pedra tem folhagem. */
  private show(id: number, on: boolean): void {
    const [stone, foliage] = this.batches;
    stone.setVisibleAt(id, on);
    foliage?.setVisibleAt(id, on && this.leafOf[stone.getGeometryIdAt(id)] >= 0);
  }

  private form(id: number, geometry: number): void {
    const [stone, foliage] = this.batches;
    stone.setGeometryIdAt(id, geometry);
    const leaf = this.leafOf[geometry];
    if (foliage && leaf >= 0) foliage.setGeometryIdAt(id, leaf);
    foliage?.setVisibleAt(id, leaf >= 0 && stone.getVisibleAt(id));
  }

  /** Põe a peça no lugar que está em `matrix`, com o que o shader precisa saber dela em `place4`. */
  private put(id: number): void {
    for (const batch of this.batches) {
      batch.setMatrixAt(id, this.matrix);
      batch.setColorAt(id, this.place4);
    }
  }

  update(f: Frame): void {
    this.speed = f.speed;
    for (const b of this.uniforms.uBreak.value) if (b.y >= 0) b.y += f.dt;
    const eye = f.camera.position.z;
    const { near: detail = NEAR[this.options.tier], gone = Infinity, past = Infinity, most = Infinity, lean } = this.options;
    let next = 0;
    let after = 0;
    let ahead = 0;
    let wrecks = 0;
    let intact = 0;
    let heavy = false;
    for (const g of f.gates) {
      const slot = this.slots[g.index % SLOTS];
      const distance = eye + g.z;
      if (!g.passed && ++ahead === 1) next = distance;
      else if (ahead === 2) after ||= distance;
      if (slot.gate !== g) this.place(slot, g);
      // Os pedaços de um portal desfeito voam para a frente, mas menos que a nave: `SPENT` metros depois, a câmera já passou por todos.
      const spent = slot.broken && distance < -SPENT;
      // O desfeito que já ficou para trás ainda pesa: o último da fila só aparece quando ele some.
      if (slot.broken && g.passed && !spent) wrecks++;
      // Aberto em pedaços da malha fina, um portal pesa por três: enquanto ele está à vista, os de trás cedem o que não se nota.
      if (slot.broken) heavy ||= lean === 'sombra' && !spent;
      else if (!g.passed) intact++;
      const counted = ahead + wrecks <= most;
      slot.shades = distance < Math.min(SHADED, gone) && distance > -past && !spent && (counted || !heavy);
      const seen = slot.broken ? !spent : distance < gone && distance > -Math.min(past, BEHIND) && counted;
      if (slot.seen !== seen) {
        slot.seen = seen;
        for (const id of pieces(slot)) this.show(id, seen);
      }
      slot.distance = distance;
      // Com os portais bem juntos, só os três próximos vêm inteiros: o resto do peso não se vê. Passado o portal, a sombra dele
      // ainda entra no quadro por uns metros; depois a malha leve basta.
      const near = distance > -10 && distance < detail && (heavy ? intact <= 1 : ahead <= 3);
      if (slot.near === near) continue;
      slot.near = near;
      for (const { id, shape, flip } of [slot.broken ? [] : slot.arch, slot.stones].flat()) if (shape) this.form(id, shape[near ? 'near' : 'far'][flip]);
    }
    // Entre um portal e o seguinte o valor fica parado: nada clareia de repente. Com 70 m entre eles, para em 62.
    this.uniforms.uNext.value = Math.max(next, after - next - 8);
  }

  /** O portal se desfaz a partir de `at`, um ponto do mundo. As pedras caídas ao pé ficam onde estão. */
  shatter(gate: Gate, at: Vector3): void {
    const slot = this.slots[gate.index % SLOTS];
    if (slot.gate !== gate || slot.broken) return;
    // Quem se desfez há mais tempo já ficou para trás.
    const old = this.ruins[this.turn];
    if (old?.broken) {
      this.show(old.arch.id, false);
      old.arch.shape = undefined;
    }
    this.ruins[this.turn] = slot;
    slot.broken = true;
    this.form(slot.arch.id, slot.arch.shape!.broken[slot.arch.flip]);
    this.uniforms.uBreak.value[this.turn].set(slot.arch.id, 0, 0, this.speed);
    this.uniforms.uBlow.value[this.turn].set(at.x / slot.wide, at.y - gate.y, at.z + gate.z);
    this.turn = (this.turn + 1) % RUINS;
  }

  reset(): void {
    for (const slot of this.slots) {
      slot.gate = slot.seen = slot.shades = undefined;
      this.restore(slot);
      for (const p of [slot.arch, ...slot.stones]) this.show(p.id, false);
    }
  }

  private restore(slot: Slot): void {
    const k = this.ruins.indexOf(slot);
    if (k >= 0) {
      this.uniforms.uBreak.value[k].y = -1;
      this.ruins[k] = undefined;
    }
    slot.broken = false;
  }

  protected place(slot: Slot, g: Gate): void {
    const { matrix, place4 } = this;
    const rand = rng(g.look * 2 ** 32);
    const [last, older] = [1, 2].map((k) => this.slots[(g.index + SLOTS - k) % SLOTS]);
    this.restore(slot);
    slot.gate = g;
    slot.near = slot.seen = undefined;
    const ground = (x: number, z: number) => this.options.ground(x, z - g.z);
    const middle = ground(0, 3);
    const tone = 0.93 + 0.14 * rand();

    // Só servem as formas que passam do teto nesta altura; as dos dois portais anteriores ficam de fora.
    // Entre as que servem, as mais baixas: no vão alto o maciço grosso viraria uma montanha.
    const tall = this.arches.filter((a) => a !== last.arch.shape && a !== older.arch.shape && a.top + g.y > CFG.world.ceiling + 0.4);
    const least = Math.min(...tall.map((a) => a.top));
    const fit = tall.filter((a) => a.top < least + 1.5);
    const arch = fit[Math.floor(rand() * fit.length)];
    // Quando a mesma forma volta, vem espelhada e com outra largura.
    arch.flip = arch.flip ? 0 : 1;
    const wide = (slot.wide = 0.94 + 0.14 * rand());
    const rise = (side: number) => ((ground(side * 12, 3) - middle) / (12 - SIDE)) * wide;
    slot.arch.shape = arch;
    slot.arch.flip = arch.flip;
    matrix.makeScale(wide, 1, 1).setPosition(0, g.y, -g.z);
    place4.set(tone, g.y - middle, rise(1), rise(-1));
    this.put(slot.arch.id);

    slot.stones.forEach((p, i) => {
      if (!this.stones.length) return;
      // O conjunto foi feito para o lado direito; o espelho serve ao esquerdo. Ele se inclina com o chão
      // e afunda até nenhuma pedra flutuar; ganha o que afunda menos, com um pouco de sorte.
      const size = 0.85 + 0.3 * rand();
      const s = p.flip ? -size : size;
      const dx = (ground(s * 14, 7) - ground(s * 7, 7)) / (s * 7);
      const dz = (ground(s * 10, 10) - ground(s * 10, 5)) / 5;
      let [low, best] = [0, -Infinity];
      for (const stones of this.stones) {
        if (stones === last.stones[i].shape) continue;
        let y = Infinity;
        for (let k = 0; k < stones.base.length; k += 2) {
          const [x, z] = [s * stones.base[k], size * stones.base[k + 1]];
          y = Math.min(y, ground(x, z) - dx * x - dz * z);
        }
        // Os dois lados só levam as mesmas pedras se não houver outras.
        const score = y + 0.4 * rand() - (i && stones === slot.stones[0].shape ? 9 : 0);
        if (score > best) [low, best, p.shape] = [y, score, stones];
      }
      matrix.set(size, 0, 0, 0, dx * size, size, dz * size, low, 0, 0, size, -g.z, 0, 0, 0, 1);
      place4.set(tone, 0, 0, 0);
      this.put(p.id);
    });
  }
}

/** As peças em uso de um portal. */
const pieces = ({ arch, stones }: Slot): number[] => [arch, ...stones].filter((p) => p.shape).map((p) => p.id);

/** Ponto mais baixo da crista no caminho da nave. */
export function crown({ index, attributes: { position: p } }: BufferGeometry): number {
  const ridge = new Float32Array(5).fill(-Infinity);
  for (let t = 0; t < index!.count; t++) {
    const [a, b] = [index!.getX(t), index!.getX(t % 3 < 2 ? t + 1 : t - 2)];
    const [x, dx] = [p.getX(a), p.getX(b) - p.getX(a)];
    // Em cada metro, o ponto da aresta mais perto do meio dele: as pontas de uma pedra comprida podem ficar longe.
    for (let k = Math.max(0, Math.ceil(Math.min(x, x + dx) + 1.5)); k <= Math.min(4, Math.max(x, x + dx) + 2.5); k++) {
      const s = dx ? MathUtils.clamp((k - 2 - x) / dx, 0, 1) : 0;
      ridge[k] = Math.max(ridge[k], MathUtils.lerp(p.getY(a), p.getY(b), s));
    }
  }
  return Math.min(...ridge);
}

/** Pontos das pedras que ficam rentes ao chão. */
function footing({ attributes: { position: p } }: BufferGeometry): number[] {
  const out: number[] = [];
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getY(i)) < 0.15) out.push(p.getX(i), p.getZ(i));
  return out;
}

/** Atributos em metros a partir da malha comprimida, que guarda números inteiros. Se ela não traz as normais, saem dos triângulos. */
export function unpack(mesh: Mesh): BufferGeometry {
  const { position, normal, uv, uv1, color } = mesh.geometry.attributes;
  const n = position.count;
  const out = { position: new Float32Array(n * 3), ...(normal && { normal: new Float32Array(n * 3) }), sheetUv: new Float32Array(n * 2), color: new Uint8Array(n * 4), ...(uv1 && { faceUv: new Float32Array(n * 2) }) };
  const v = new Vector3();
  mesh.updateWorldMatrix(true, false);
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray(out.position, i * 3);
    if (out.normal) v.fromBufferAttribute(normal, i).toArray(out.normal, i * 3);
    out.sheetUv.set([uv.getX(i), uv.getY(i)], i * 2);
    out.faceUv?.set([uv1.getX(i), uv1.getY(i)], i * 2);
    for (let k = 0; k < 4; k++) out.color[i * 4 + k] = Math.round(color.getComponent(i, k) * 255);
  }
  const g = new BufferGeometry().setIndex(new BufferAttribute(Uint32Array.from(mesh.geometry.index!.array), 1));
  for (const [name, array] of Object.entries(out)) g.setAttribute(name, new BufferAttribute(array, array.length / n, name === 'color'));
  if (!normal) g.computeVertexNormals();
  return g;
}
