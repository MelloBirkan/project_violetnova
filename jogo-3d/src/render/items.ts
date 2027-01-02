import { Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, MathUtils, Matrix4, Object3D, Vector3, type BufferGeometry, type ShaderMaterial } from 'three';
import type { Item } from '../sim/types';
import { Assets } from '../worlds/kit/assets';
import type { Look } from '../worlds/types';
import { Auras, TINT } from './aura';
import { bendDrop } from './bend';
import { carve, crystal, heart } from './gems';
import { glassMaterial } from './glass';
import { mirror, setMirror } from './mirror';
import { Shards } from './shards';
import type { Ship } from './ship';
import { starGeometry, starMaterial } from './star';
import type { Frame, Part, Tier } from './types';

const { smoothstep } = MathUtils;
type Kind = Item['kind'];

/** Peças do mesmo tipo à vista ao mesmo tempo: a simulação põe uma a cada 40 m ou mais, e elas nascem a 200 m. */
const CROWD = 6;
/** Segundos em que a peça pega é puxada até a nave e vira luz, e em que o anel dela se abre. */
const [PULL, RING] = [0.17, 0.36];
/** Para onde ela vai: a espinha da nave, logo atrás da cabine. */
const SPINE = new Vector3(0, 0, -0.3);

/** Colecionáveis: coração de esmeralda, estrela de esmalte e cristal com uma pergunta dentro. */
export class Items implements Part {
  readonly root = new Group();
  private readonly assets = new Assets('itens');
  private readonly pieces: Record<Kind, InstancedMesh<BufferGeometry, ShaderMaterial>>;
  private readonly auras = new Auras(CROWD * 2);
  private readonly shards: Shards;
  /** Peças a caminho da nave, com o lugar delas contado do centro dela. Duas bastam: as peças ficam longe umas das outras. */
  private readonly pulled = [0, 1].map(() => ({ kind: 'dados' as Kind, id: 0, from: new Vector3(), age: 9 }));
  private readonly pose = new Object3D();
  /**
   * Até o primeiro quadro do voo, em que tudo é desenhado uma vez, sem tamanho: a placa de vídeo se prepara ali, atrás da
   * cortina. Sem isso a primeira peça travaria a tela.
   */
  private fresh = true;

  constructor(tier: Tier, private readonly ship: Ship) {
    this.shards = new Shards([14, 24, 36][tier]);
    const [green, blue] = [heart(), crystal()];
    this.pieces = {
      vida: pieces(carve(green), glassMaterial(tier, { gem: green, drink: new Color(7, 1.1, 5.5), core: new Color(0.008, 0.05, 0.008), wire: new Color(0.15, 0.4, 0.15), asks: false })),
      arma: pieces(starGeometry(tier), starMaterial()),
      dados: pieces(carve(blue), glassMaterial(tier, { gem: blue, drink: new Color(7, 0.7, 0.25), core: new Color(0.001, 0.028, 0.055), wire: new Color(0.35, 0.65, 0.8), asks: true })),
    };
    this.root.add(...Object.values(this.pieces), this.auras, this.shards);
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

  reset(): void {
    for (const p of this.pulled) p.age = 9;
    this.shards.wipe();
  }

  update(f: Frame): void {
    for (const mesh of Object.values(this.pieces)) mesh.count = 0;
    this.auras.begin();
    if (this.fresh)
      for (const kind of Object.keys(this.pieces) as Kind[]) {
        this.draw(kind, 0, 0, 0, 0);
        this.auras.put(kind, 0, 0, 0, 0, 1, 0);
      }
    for (const item of f.items) if (!item.taken) this.place(item, f);
    for (const p of this.pulled) {
      p.age += f.dt;
      if (p.age < PULL) {
        const t = p.age / PULL;
        const k = t * (0.6 + 0.4 * t);
        this.pose.position.lerpVectors(p.from, SPINE, k).add(f.ship);
        this.draw(p.kind, p.id, f.time, 1 - 0.8 * k * k, k);
      }
      if (p.age < RING) {
        const t = p.age / RING;
        this.auras.put(p.kind, f.ship.x, f.ship.y, f.ship.z, 1, (1 - t) * (1 - t) * Math.min(1, t * 8), 1 + 4 * t * (2 - t));
      }
    }
    for (const mesh of Object.values(this.pieces)) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.geometry.attributes.aGlow.needsUpdate = true;
    }
    this.auras.end();
    this.shards.update(f.time, f.ship);
    this.shards.visible ||= this.fresh;
    this.fresh = false;
  }

  private place({ id, kind, y, z }: Item, f: Frame): void {
    const ahead = f.ship.z + z;
    const far = f.camera.position.z + z;
    // De longe a peça é desenhada maior, para a forma não virar um ponto; chega ao tamanho certo bem antes da nave.
    // A que ficou para trás encolhe antes de bater na lente.
    const size = Math.max(1, ahead / 14) ** 0.45 * smoothstep(200 - ahead, 0, 24) * smoothstep(far, 2.5, 6.5);
    if (size < 0.01) return;
    this.pose.position.set(0, y + 0.12 * Math.sin((f.time + id * 2.3) * 1.7) - bendDrop(far), -z);
    this.draw(kind, id, f.time, size, 0);
    // A auréola some de perto, quando a peça já fala por si.
    this.auras.put(kind, 0, this.pose.position.y, -z - 0.45 * size, size, smoothstep(far, 22, 60), 0);
  }

  /** Uma peça no lugar em que `pose` está; `glow` é quanto dela já virou luz. */
  private draw(kind: Kind, id: number, time: number, size: number, glow: number): void {
    const mesh = this.pieces[kind];
    if (mesh.count === CROWD) return;
    const { pose } = this;
    const t = time + id * 2.3;
    // O coração e a estrela demoram de frente e passam depressa de lado: a silhueta quase nunca some.
    const turn = t * 1.25;
    pose.rotation.set(0.07 * Math.sin(t * 1.1), (kind === 'dados' ? t * 0.8 : turn - 0.36 * Math.sin(2 * turn)) + 5 * glow * glow, 0.06 * Math.sin(t * 1.4));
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
  for (let i = 0; i < CROWD; i++) mesh.setMatrixAt(i, new Matrix4());
  return mesh;
}
