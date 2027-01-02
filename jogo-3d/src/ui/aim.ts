import './aim.css';
import { MathUtils, Vector3 } from 'three';
import { CFG } from '../config';
import { bendDrop } from '../render/bend';
import type { Stage } from '../render/stage';
import type { Frame } from '../render/types';
import type { Gate } from '../sim/gates';

const { clamp, damp, degToRad, lerp, smoothstep } = MathUtils;

/** Do meio da nave até onde a marca começa, em metros: a ponta da asa e uma folga. */
const WING = CFG.ship.visual[0] / 2 + 0.3;
/** Meio comprimento da marca, em pixels: longe ela encolhe com o vão; dobrada, cresce. No computador a tela fica mais longe dos olhos. */
const HALF = { touch: { min: 6, max: 10, bent: 13 }, mouse: { min: 9, max: 14, bent: 18 } };
/** Quanto a linha dobra, em graus, quando a nave não passa; e de onde ela começa a avisar: 1 é o limite do vão. */
const ANGLE = 42;
const WARN = 0.7;
/** Lado da caixa de cada marca, em pixels. */
const BOX = 52;

/**
 * Quanto a linha dobra, de -1 a 1. Zero: a nave passa. Perto da borda ela já começa a dobrar; fora do vão vira
 * seta. Positivo aponta para cima: é preciso subir.
 */
export function fold(y: number, gate: Pick<Gate, 'y' | 'gap'>): number {
  const off = (gate.y - y) / ((gate.gap - CFG.ship.hit[1]) / 2 + CFG.gate.forgive);
  const much = Math.abs(off) >= 1 ? 1 : smoothstep(Math.abs(off), WARN, 1) * 0.5;
  // Uma dobra muito pequena parece linha torta, não aviso.
  return much < 0.14 ? 0 : Math.sign(off) * much;
}

/**
 * A mira: uma linha curta em cada ponta de asa, na altura da nave e no plano do próximo vão. Vista de trás, a
 * altura engana; com a mira dá para ver se a nave vai passar. Fica por cima da cena e sai na nitidez da tela,
 * mesmo quando a qualidade automática baixa a do 3D.
 */
export class Aim {
  readonly root = document.createElement('div');
  private readonly marks = [-1, 1].map((side) => new Mark(side));
  private readonly half = HALF[matchMedia('(hover: hover) and (pointer: fine)').matches ? 'mouse' : 'touch'];
  private readonly at = new Vector3();
  private opacity = 0;

  constructor(private readonly stage: Stage) {
    this.root.className = 'mira';
    this.root.setAttribute('aria-hidden', 'true');
    this.root.append(...this.marks.map((mark) => mark.svg));
  }

  reset(): void {
    this.fade(0);
  }

  update(f: Frame): void {
    const gate = f.phase === 'playing' ? f.gates.find((g) => !g.passed) : undefined;
    // Some ao entrar no vão e volta já no vão seguinte.
    this.fade(damp(this.opacity, gate ? smoothstep(gate.z + f.ship.z, 3, 14) : 0, 10, f.dt));
    if (!gate || this.opacity < 0.01) return;

    const { stage: { camera, width, height }, marks, at } = this;
    camera.updateMatrixWorld();
    const z = CFG.gate.depth / 2 - gate.z;
    const y = f.ship.y - bendDrop(camera.position.z - z);
    const [left, right] = marks.map(({ side }) => {
      at.set(side * WING, y, z).project(camera);
      return [(at.x + 1) * (width / 2), (1 - at.y) * (height / 2)] as const;
    });
    const bend = fold(f.ship.y, gate);
    const { min, max, bent } = this.half;
    const half = lerp(clamp((right[0] - left[0]) / 4, min, max), bent, Math.abs(bend));
    marks[0].draw(...left, half, bend);
    marks[1].draw(...right, half, bend);
  }

  private fade(opacity: number): void {
    this.opacity = opacity;
    this.root.style.opacity = opacity < 0.01 ? '0' : opacity.toFixed(2);
  }
}

const SVG = 'http://www.w3.org/2000/svg';
/** Em pixel inteiro da tela, o traço não borra. */
const snap = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;

/** Uma das duas marcas: uma linha com dobradiça no meio, e a sombra dela para se ler em cima de céu claro. */
class Mark {
  readonly svg = document.createElementNS(SVG, 'svg');
  /** Três traços de sombra e, por cima, o branco: larguras e opacidades em aim.css. */
  private readonly lines = Array.from({ length: 4 }, () => document.createElementNS(SVG, 'path'));
  private shape = '';

  constructor(readonly side: number) {
    this.svg.setAttribute('viewBox', `${-BOX / 2} ${-BOX / 2} ${BOX} ${BOX}`);
    this.svg.append(...this.lines);
  }

  /** `x` é a ponta de dentro, colada na asa. */
  draw(x: number, y: number, half: number, bend: number): void {
    this.svg.style.transform = `translate(${snap(x + this.side * half)}px, ${snap(y)}px)`;
    const angle = degToRad(ANGLE * bend);
    const [dx, dy] = [half * Math.cos(angle), (half * Math.sin(angle)) / 2].map((v) => v.toFixed(1));
    const shape = `M-${dx} ${dy}L0 ${-dy}L${dx} ${dy}`;
    // Mover não custa nada; redesenhar, sim: só quando a forma muda.
    if (shape === this.shape) return;
    this.shape = shape;
    for (const line of this.lines) line.setAttribute('d', shape);
    this.svg.classList.toggle('fora', Math.abs(bend) === 1);
  }
}
