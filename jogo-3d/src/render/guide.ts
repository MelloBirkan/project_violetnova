import { BufferGeometry, Color, Float32BufferAttribute, Group, MathUtils, Mesh, MeshBasicMaterial } from 'three';
import { CFG } from '../config';
import { bendMaterial } from './moon';
import type { Frame, Part } from './types';

const AMBER = new Color(0xffd371);
const RED = new Color(0xff5a4a);
const INK = new Color(0x05060d);

/** Meia largura da mira: a nave mais uma folga. */
const W = CFG.ship.visual[0] / 2 + 0.25;

/**
 * Mira no plano do próximo portal, na altura exata da nave. Vista de trás, a altura engana;
 * com a mira dá para ver se a nave vai passar. Fora do vão, setas dizem para que lado ir,
 * para não depender só da cor. Fica discreta depois que a pessoa pega o jeito.
 */
export class Guide implements Part {
  readonly root = new Group();
  private readonly ink = paint(INK);
  private readonly light = paint(AMBER);
  private readonly arrows = new Group();
  private opacity = 0;

  constructor() {
    const add = (to: Group, shape: (grow: number) => BufferGeometry) => {
      for (const [material, grow, order] of [[this.ink, 0.06, 10], [this.light, 0, 11]] as const) {
        const mesh = new Mesh(shape(grow), material);
        mesh.renderOrder = order;
        mesh.frustumCulled = false;
        to.add(mesh);
      }
    };
    add(this.root, brackets);
    add(this.arrows, arrows);
    this.root.add(this.arrows);
  }

  reset(): void {
    this.opacity = 0;
  }

  update(f: Frame): void {
    const g = f.gates.find((x) => !x.passed);
    let want = 0;
    if (g && f.phase === 'playing') {
      const ok = Math.abs(f.ship.y - g.y) < (g.gap - CFG.ship.hit[1]) / 2 + CFG.gate.forgive;
      const learned = MathUtils.clamp((g.index - 6) / 8, 0, 1);
      want = (ok ? MathUtils.lerp(0.85, 0.4, learned) : 0.95) * MathUtils.smoothstep(g.z + f.ship.z, 3, 14);
      this.root.position.set(0, f.ship.y, -g.z + CFG.gate.depth / 2);
      this.light.color.copy(ok ? AMBER : RED);
      this.arrows.visible = !ok;
      this.arrows.scale.y = Math.sign(g.y - f.ship.y);
    }
    this.opacity = MathUtils.damp(this.opacity, want, 10, f.dt);
    this.ink.opacity = this.light.opacity = this.opacity;
    this.root.visible = this.opacity > 0.01;
  }
}

const paint = (color: Color) =>
  bendMaterial(new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, side: 2 }));

/** Dois colchetes abertos, um de cada lado da nave. */
function brackets(grow: number): BufferGeometry {
  const [t, h, tick] = [0.13, 0.62, 0.42];
  const pos: number[] = [];
  const box = (s: number, x0: number, y0: number, x1: number, y1: number) => {
    const [a, b, c, d] = [s * (x0 - grow), y0 - grow, s * (x1 + grow), y1 + grow];
    pos.push(a, b, 0, c, b, 0, c, d, 0, a, b, 0, c, d, 0, a, d, 0);
  };
  for (const s of [-1, 1]) {
    box(s, W - t, -h, W, h);
    box(s, W - tick, h - t, W, h);
    box(s, W - tick, -h, W, t - h);
  }
  return shape(pos);
}

/** Uma seta para cima de cada lado; para baixo, o grupo é virado. */
function arrows(grow: number): BufferGeometry {
  const r = 0.34 + grow * 2;
  return shape([-1, 1].flatMap((s) => [s * (W + 0.6) - r, -r * 0.8, 0, s * (W + 0.6) + r, -r * 0.8, 0, s * (W + 0.6), r, 0]));
}

const shape = (pos: number[]) => new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3));
