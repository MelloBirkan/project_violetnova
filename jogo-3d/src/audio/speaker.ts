/** As falas gravadas, uma de cada vez. */
export class Speaker {
  /** Onde está cada fala pedida antes da hora: a cópia que já baixou ou, enquanto ela não chega, o arquivo. */
  private readonly stock = new Map<string, string>();
  /** Encerra a fala atual e avisa quem espera por ela. */
  private finish?: (whole?: boolean) => void;

  constructor(private readonly tape: HTMLAudioElement) {}

  /** Há uma fala no meio, mesmo que parada. */
  get busy(): boolean {
    return this.finish !== undefined;
  }

  /** Baixa uma fala antes da hora. */
  async prepare(name: string): Promise<void> {
    if (this.stock.has(name)) return;
    this.stock.set(name, pathOf(name));
    try {
      const file = await fetch(pathOf(name));
      if (file.ok) this.stock.set(name, URL.createObjectURL(await file.blob()));
    } catch {
      // Sem rede agora: numa próxima vez ela é pedida de novo.
      this.stock.delete(name);
    }
  }

  /** Toca uma fala e resolve quando ela acaba, falha ou emperra: quem espera nunca fica preso. Devolve se tocou até o fim. */
  play(name: string): Promise<boolean> {
    this.stop();
    const { tape } = this;
    return new Promise((done) => {
      const finish = (whole = false) => {
        if (this.finish !== finish) return;
        this.finish = undefined;
        clearInterval(watch);
        done(whole);
      };
      const fail = () => {
        if (this.finish !== finish) return;
        tape.pause();
        finish();
      };
      // A rede, uma ligação ou o navegador podem parar a fala sem avisar: 3 s sem andar e o jogo segue sem ela.
      let last = -1;
      let still = 0;
      const watch = setInterval(() => {
        if (document.hidden) return;
        still = tape.currentTime === last ? still + 1 : 0;
        last = tape.currentTime;
        if (still >= 6) fail();
      }, 500);
      this.finish = finish;
      tape.onended = () => finish(true);
      tape.onerror = fail;
      tape.src = this.stock.get(name) ?? pathOf(name);
      tape.play().catch(fail);
    });
  }

  /** Encerra a fala para quem espera. Quem chama cuida de baixar o volume e parar o elemento. */
  stop(): void {
    this.finish?.();
  }
}

const pathOf = (name: string): string => `${import.meta.env.BASE_URL}audio/voz/${name}.mp3`;
