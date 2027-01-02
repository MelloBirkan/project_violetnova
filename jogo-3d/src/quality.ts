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

type Knobs = Pick<Stage, 'limit' | 'pixelRatio' | 'setDpr' | 'lens' | 'slowShadows'>;

interface Step {
  readonly dpr: number;
  readonly lens?: boolean;
  readonly slowShadows?: boolean;
}

/** Do mais bonito ao mais leve. Abaixo de 1,5 a perda de nitidez aparece mais do que a falta da lente; abaixo de 1, mais do que a sombra a meio passo. */
const STEPS: readonly Step[] = [
  { dpr: 1.5, lens: true },
  { dpr: 1.5 },
  { dpr: 1.25 },
  { dpr: 1 },
  { dpr: 1, slowShadows: true },
  { dpr: 0.8, slowShadows: true },
  { dpr: 0.65, slowShadows: true },
];

/** Segundos do começo de cada voo que não contam: o que acabou de ser montado ainda está se assentando. */
const SETTLE = 3;
/** Com menos quadros que isto, a medida é sorte. */
const ENOUGH = 15;
/** Ganho que não é acaso. */
const GAIN = 1.05;

/**
 * Mede os quadros do voo e, quando o aparelho não acompanha, desce um degrau e mede de novo: os quadros chegam presos ao
 * ritmo da tela, e um atraso de nada já aparece como metade dele. Nunca sobe com a nave à vista. Na entrada de um mundo,
 * atrás da cortina, tenta um degrau acima; se ele não aguentar, é a última vez.
 */
export class AutoQuality {
  fps = 0;
  /** O melhor ritmo que a tela já mostrou. */
  private target = 0;
  private readonly recent: number[] = [];
  private times: number[] = [];
  private sum = 0;
  private wait = SETTLE;
  private readonly steps: readonly Step[];
  private at = 0;
  /** Como estava antes desta sequência de descidas. Um segundo no ritmo certo acaba com ela: o que vier depois é outro peso. */
  private entry?: { readonly at: number; readonly dpr: number; readonly fps: number };
  /** Este voo começou um degrau acima do anterior. */
  private rose = false;
  /** Uma subida já não aguentou. */
  private capped = false;
  /** Mundos em que menos pixels não ajudaram. O que pesa muda de um para outro; no segundo, o limite é do aparelho, como na economia de energia. */
  private useless = 0;
  /** A sombra a meio passo está sendo posta à prova. */
  private trial = false;
  /** Neste mundo não há mais o que tentar. */
  private closed = false;

  constructor(private readonly stage: Knobs, private readonly enabled: boolean) {
    this.closed = !enabled;
    const first = { dpr: stage.limit, lens: stage.lens };
    this.steps = [first, ...STEPS.filter((s) => s.dpr < first.dpr || (s.dpr === first.dpr && !s.lens && (first.lens || s.slowShadows)))].map((s) => ({ ...s, lens: s.lens && first.lens }));
  }

  /**
   * Chamar a cada quadro da tela, com ou sem desenho. Descobre o ritmo dela pelo melhor que já entregou: carregando, ela
   * parece lenta; em economia de energia o iPhone só entrega 30, e isso não é lentidão.
   */
  watch(dt: number): void {
    this.recent.push(dt);
    if (this.recent.length > 4) this.recent.shift();
    else if (this.recent.length < 4) return;
    this.target = Math.min(60, Math.max(this.target, 4 / this.recent.reduce((a, b) => a + b)));
  }

  /** Um mundo vai entrar, com a cortina fechada: a hora de mudar sem ninguém ver. */
  enter(): void {
    this.entry = undefined;
    this.trial = false;
    this.closed = !this.enabled || this.useless > 1;
    this.clear(SETTLE);
    this.rose = !this.closed && !this.capped && this.at > 0 && this.move(-1);
  }

  /** Chamar a cada quadro do voo. */
  sample(dt: number): void {
    // Um segundo inteiro sem quadro é pausa da aba, não lentidão.
    if (dt >= 1) return this.clear(0.5);
    if ((this.wait -= dt) > 0) return;
    this.times.push(dt);
    this.sum += dt;
    if (this.sum < 1 || this.times.length < ENOUGH) return;
    // Um engasgo isolado não conta; só o que se repete.
    this.fps = 1 / percentile(this.times, 0.85);
    this.clear(0);
    if (this.closed) return;
    const slow = this.fps < this.target * 0.87;
    if (this.trial) {
      // Nem menos pixels nem menos sombras: o limite é outro. Fica tudo bonito.
      this.stage.slowShadows = !slow || this.fps > this.entry!.fps * GAIN;
      this.closed = true;
    } else if (slow) this.lower();
    else this.entry = undefined;
  }

  private lower(): void {
    const { stage, fps } = this;
    if (this.rose) this.capped = true;
    const entry = (this.entry ??= { at: this.at, dpr: stage.pixelRatio, fps });
    // Presos ao ritmo da tela, os quadros só mostram um ganho grande: a prova é com a metade dos pixels.
    const halved = stage.pixelRatio <= 1 && stage.pixelRatio ** 2 <= entry.dpr ** 2 / 2;
    if (halved && fps <= entry.fps * GAIN) {
      // Devolve a nitidez e tira das sombras, que pesam em outro lugar.
      this.useless++;
      this.set(entry.at);
      stage.slowShadows = this.trial = true;
    } else this.move(1);
    this.clear(0.5);
  }

  /** Vai ao degrau vizinho que muda alguma coisa: o teto de pontos da tela pode igualar dois deles. */
  private move(way: 1 | -1): boolean {
    const { stage } = this;
    const { pixelRatio, lens, slowShadows } = stage;
    while (this.steps[this.at + way]) {
      this.set(this.at + way);
      if (stage.pixelRatio !== pixelRatio || stage.lens !== lens || stage.slowShadows !== slowShadows) return true;
    }
    return false;
  }

  private set(at: number): void {
    const { stage } = this;
    const { dpr, lens = false, slowShadows = false } = this.steps[(this.at = at)];
    stage.setDpr(dpr);
    if (stage.lens !== lens) stage.lens = lens;
    stage.slowShadows = slowShadows;
  }

  private clear(wait: number): void {
    this.times = [];
    this.sum = 0;
    this.wait = wait;
  }
}

const percentile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor(values.length * p)];
