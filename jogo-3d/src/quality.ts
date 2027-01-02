import type { Stage } from './render/stage';
import type { Tier } from './render/types';

/** Primeira estimativa, antes de medir: celular começa no meio, aparelho fraco começa no leve. */
export function guessTier(): Tier {
  const forced = new URLSearchParams(location.search).get('q');
  if (forced === '0' || forced === '1' || forced === '2') return Number(forced) as Tier;
  const touch = matchMedia('(pointer: coarse)').matches;
  // O iPhone não informa memória e pode informar menos núcleos do que tem.
  if (touch && /Apple/.test(navigator.vendor)) return 1;
  const cores = navigator.hardwareConcurrency || 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  if (cores <= 2 || memory <= 2) return 0;
  return touch || cores <= 4 || memory <= 4 ? 1 : 2;
}

const STEPS = [2, 1.5, 1.25, 1, 0.8, 0.65];

/** Abaixo disto a perda de nitidez aparece mais do que a falta da lente. */
const LENS_DPR = 1.5;

/**
 * Mede os quadros e, quando o aparelho não acompanha, baixa a nitidez até 1,5, desliga a lente e só
 * então continua a descer. Não volta a subir: ir e vir incomoda mais do que uma imagem menos nítida.
 */
export class AutoQuality {
  fps = 0;
  private target = 60;
  private times: number[] = [];
  private sum = 0;
  private wait = 0.5;
  /** Nitidez, lente e quadros por segundo antes da primeira redução. */
  private start?: { dpr: number; lens: boolean; fps: number };

  constructor(private readonly stage: Pick<Stage, 'pixelRatio' | 'setDpr' | 'lens' | 'slowShadows'>, private enabled: boolean) {}

  /** Mede a tela parada: em economia de energia o iPhone só entrega 30 quadros, e isso não é lentidão. */
  async calibrate(): Promise<void> {
    const gaps: number[] = [];
    let last = await nextFrame();
    while (gaps.length < 12) {
      const now = await nextFrame();
      gaps.push((now - last) / 1000);
      last = now;
    }
    this.target = Math.min(60, 1 / percentile(gaps, 0.5));
  }

  sample(dt: number): void {
    // Um segundo inteiro sem quadro é pausa da aba, não lentidão.
    if (dt >= 1) return this.clear(0.5);
    if ((this.wait -= dt) > 0) return;
    this.times.push(dt);
    this.sum += dt;
    if (this.sum < 1) return;
    // Um engasgo isolado não conta; só o que se repete em um quarto dos quadros.
    this.fps = 1 / percentile(this.times, 0.75);
    this.clear(0);
    if (this.enabled && this.fps < this.target * 0.87) this.lower();
  }

  private lower(): void {
    const { stage, fps } = this;
    const dpr = stage.pixelRatio;
    this.start ??= { dpr, lens: stage.lens, fps };
    // Se menos pixels não ajudaram, o limite é outro, como a economia de energia: devolve tudo.
    if (dpr <= 1 && dpr < this.start.dpr && fps < this.start.fps * 1.05) {
      stage.setDpr(this.start.dpr);
      if (this.start.lens) stage.lens = true;
      this.target = fps;
      this.start = undefined;
      return this.clear(0.5);
    }
    // Vai direto ao degrau que deve bastar; abaixo de 1, um de cada vez.
    const want = dpr * Math.sqrt(fps / this.target) * 1.03;
    const floor = stage.lens ? LENS_DPR : 1;
    const next = STEPS.find((s) => s < dpr - 0.01 && (s <= want || s <= floor));
    if (stage.lens && !(next! >= floor)) stage.lens = false;
    else if (next !== undefined) stage.setDpr(next);
    else {
      this.enabled = false;
      stage.slowShadows = true;
    }
    this.clear(0.5);
  }

  private clear(wait: number): void {
    this.times = [];
    this.sum = 0;
    this.wait = wait;
  }
}

const nextFrame = () => new Promise<number>(requestAnimationFrame);

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)];
