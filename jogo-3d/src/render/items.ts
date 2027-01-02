import { Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Object3D, Vector3, type BufferGeometry, type ShaderMaterial } from 'three';
import type { Item } from '../sim/types';
import { Assets } from '../worlds/kit/assets';
import type { Look } from '../worlds/types';
import { Auras, TINT } from './aura';
import { bendDrop } from './bend';
import { carve, crystal, heart } from './gems';
import { glassMaterial } from './glass';
import { mirror, setMirror } from './mirror';
import { Shards } from './shards';
import { SWEEP, type Ship } from './ship';
import { starGeometry, starMaterial } from './star';
import type { Frame, Part, Tier } from './types';

const { smoothstep } = MathUtils;
type Kind = Item['kind'];
const KINDS: readonly Kind[] = ['vida', 'arma', 'dados'];

/** Peças do mesmo tipo à vista ao mesmo tempo: a simulação põe uma a cada 40 m ou mais, e elas nascem a 200 m. */
const CROWD = 6;
/** Segundos em que a peça pega é puxada até a nave e vira luz, e em que as do caminho somem depois da meta. */
const [PULL, LEAVE] = [0.17, 0.4];
/** Para onde ela vai: a espinha da nave, logo atrás da cabine. */
const SPINE = new Vector3(0, 0, -0.3);

/** Colecionáveis: coração de esmeralda, estrela de esmalte e cristal com uma pergunta dentro. */
export class Items implements Part {
  readonly root = new Group();
  private readonly assets = new Assets('itens', true);
  private readonly pieces: Record<Kind, InstancedMesh<BufferGeometry, ShaderMaterial>>;
  private readonly auras = new Auras(CROWD * 2);
  private readonly shards: Shards;
  /** Peças a caminho da nave, com o lugar delas contado do centro dela. Duas bastam: as peças ficam longe umas das outras. */
  private readonly pulled = [0, 1].map(() => ({ kind: 'dados' as Kind, id: 0, from: new Vector3(), age: 9 }));
  private readonly pose = new Object3D();
  /** Segundos que as peças do caminho ainda têm: só contam depois da meta. */
  private left = Infinity;
  /**
   * Até o primeiro quadro do voo, em que tudo é desenhado uma vez, sem tamanho: a placa de vídeo se prepara ali, atrás da
   * cortina. Sem isso a primeira peça travaria a tela.
   */
  private fresh = true;

  constructor(tier: Tier, private readonly ship: Ship) {
    this.shards = new Shards([14, 24, 36][tier]);
    const [green, blue] = [heart(), crystal()];
    this.pieces = {
      vida: pieces(carve(green), glassMaterial(tier, { gem: green, drink: new Color(5.5, 0.85, 2.9), milk: new Color(0.003, 0.03, 0.01), asks: false })),
      arma: pieces(starGeometry(tier), starMaterial()),
      dados: pieces(carve(blue), glassMaterial(tier, { gem: blue, drink: new Color(4.6, 0.9, 0.2), milk: new Color(0.002, 0.03, 0.06), asks: true })),
    };
    this.root.add(...KINDS.map((kind) => this.pieces[kind]), this.auras, this.shards);
  }

  async load(): Promise<void> {
    mirror.uAround.value = await this.assets.texture('ambiente.webp', { repeat: true });
  }

  setLook(look: Look): void {
    setMirror(look);
  }

  /** A nave pegou: a peça é puxada para dentro, estilhaça e acende a fuselagem. */
  take({ id, kind, y, z }: Item): void {
    const { position } = this.ship.root;
    const slot = this.pulled[0].age > this.pulled[1].age ? this.pulled[0] : this.pulled[1];
    slot.kind = kind;
    slot.id = id;
    slot.age = 0;
    slot.from.set(0, y - position.y, -z - position.z);
    this.shards.spawn(kind, slot.from);
    this.ship.sweep(TINT[kind]);
  }

  /** A nave passou da meta e não pega mais nada: as peças do caminho encolhem e somem, e nenhuma outra aparece até o recomeço. */
  leave(): void {
    this.left = LEAVE;
  }

  reset(): void {
    this.left = Infinity;
    for (const p of this.pulled) p.age = 9;
    this.shards.wipe();
  }

  update(f: Frame): void {
    const { pose, auras } = this;
    for (const kind of KINDS) this.pieces[kind].count = 0;
    auras.begin();
    if (this.fresh)
      for (const kind of KINDS) {
        this.draw(kind, 0, 0, 0, 0);
        auras.put(kind, pose.matrix, 0, 0);
      }
    this.left = Math.max(0, this.left - f.dt);
    for (const item of f.items) if (!item.taken) this.place(item, f);
    for (const p of this.pulled) {
      p.age += f.dt;
      if (p.age < PULL) {
        const t = p.age / PULL;
        const k = t * (0.6 + 0.4 * t);
        pose.position.lerpVectors(p.from, SPINE, k).add(f.ship);
        this.draw(p.kind, p.id, f.time, 1 - 0.8 * k * k, k);
      }
      if (p.age < SWEEP) {
        // Junto com o clarão que corre pela fuselagem, um anel passa por ela do bico à cauda.
        const t = p.age / SWEEP;
        pose.position.set(0, 0, 4.4 * t - 2.4).add(f.ship);
        pose.rotation.set(0, 0, 0);
        pose.scale.setScalar(1);
        pose.updateMatrix();
        auras.put(p.kind, pose.matrix, Math.min(1, t * 8, (1 - t) * 3), 0.45 + 0.75 * t);
      }
    }
    for (const kind of KINDS) {
      const mesh = this.pieces[kind];
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = mesh.geometry.attributes.aGlow.needsUpdate = true;
    }
    auras.end();
    this.shards.update(f.time, f.ship);
    this.shards.visible ||= this.fresh;
    this.fresh = false;
  }

  private place({ id, kind, y, z }: Item, f: Frame): void {
    const ahead = f.ship.z + z;
    const far = f.camera.position.z + z;
    // De longe a peça é desenhada maior, para a forma não virar um ponto; chega ao tamanho certo bem antes da nave.
    // A que passou sem ser pega some ao lado da nave, antes de crescer na frente da câmera e tapar o próximo vão.
    const size = Math.sqrt(Math.max(1, ahead / 14)) * smoothstep(200 - ahead, 0, 24) * smoothstep(ahead, -4, 0) * smoothstep(this.left, 0, LEAVE);
    if (size < 0.01) return;
    this.pose.position.set(0, y + 0.12 * Math.sin((f.time + id * 2.3) * 1.7) - bendDrop(far), -z);
    this.draw(kind, id, f.time, size, 0);
    // A contraluz some de perto, quando a peça já fala por si.
    const halo = smoothstep(far, 12, 24);
    if (halo) this.auras.put(kind, this.pose.matrix, halo, 0);
  }

  /** Uma peça no lugar em que `pose` está; `glow` é quanto dela já virou luz. */
  private draw(kind: Kind, id: number, time: number, size: number, glow: number): void {
    const mesh = this.pieces[kind];
    if (mesh.count === CROWD) return;
    const { pose } = this;
    const t = time + id * 2.3;
    // As pedras balançam de frente, para o contorno nunca sumir; a estrela roda em volta do próprio miolo.
    pose.rotation.set(0.09 * Math.sin(t * 0.9), (kind === 'dados' ? 0.55 : 0.7) * Math.sin(t * 1.3) + 5 * glow * glow, kind === 'arma' ? t * 0.9 : 0.06 * Math.sin(t * 1.4));
    pose.scale.setScalar(size);
    pose.updateMatrix();
    (mesh.geometry.attributes.aGlow as InstancedBufferAttribute).setX(mesh.count, glow);
    mesh.setMatrixAt(mesh.count++, pose.matrix);
  }
}

function pieces(geometry: BufferGeometry, material: ShaderMaterial): InstancedMesh<BufferGeometry, ShaderMaterial> {
  const mesh = new InstancedMesh(geometry, material, CROWD);
  geometry.setAttribute('aGlow', new InstancedBufferAttribute(new Float32Array(CROWD), 1).setUsage(DynamicDrawUsage));
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  return mesh;
}
