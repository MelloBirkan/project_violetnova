import { again } from '../worlds/kit/assets';

export const url = (file: string) => `${import.meta.env.BASE_URL}cenas/${file}`;

/**
 * Um tocador de vídeos mudos, que podem tocar sozinhos até no iPhone. Os filmes vêm inteiros para a memória: dar a
 * volta no laço não depende da rede, nem de o servidor entregar o arquivo em pedaços, que é o que o iPhone exige.
 */
export class Clip {
  readonly video = document.createElement('video');
  private readonly blobs: string[] = [];
  private readonly stop = new AbortController();
  private wanted = false;

  constructor(private readonly films: readonly string[], loop = false) {
    const { video } = this;
    // O atributo também precisa existir: sem ele o iPhone trata o vídeo como se tivesse som.
    video.defaultMuted = video.muted = true;
    video.playsInline = true;
    video.disableRemotePlayback = true;
    video.loop = loop;
    video.preload = 'auto';
    // Quem pediu menos movimento vê o mesmo gesto, mais devagar.
    video.defaultPlaybackRate = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.6 : 1;
    // O iPhone para os vídeos quando a pessoa sai do navegador, e não os retoma sozinho.
    document.addEventListener('visibilitychange', () => !document.hidden && this.wanted && this.play(), { signal: this.stop.signal });
  }

  /** Baixa todos, um de cada vez. */
  async load(): Promise<void> {
    for (const film of this.films) {
      const data = await again(async () => {
        const answer = await fetch(url(film), { signal: this.stop.signal });
        if (!answer.ok) throw new Error(`${answer.status} ${film}`);
        return answer.arrayBuffer();
      });
      this.blobs.push(URL.createObjectURL(new Blob([data], { type: 'video/mp4' })));
    }
  }

  /** Põe um dos filmes no tocador, no primeiro quadro. */
  open(film = 0): void {
    const { video } = this;
    const plain = url(this.films[film]);
    video.src = this.blobs[film] ?? plain;
    // Se a página proibir vídeo da memória, vai pelo endereço.
    video.onerror = () => {
      video.onerror = null;
      video.src = plain;
      if (this.wanted) this.play();
    };
    video.load();
    if (this.wanted) this.play();
  }

  /** Toca. O iPhone em economia de energia recusa: aí tenta de novo no próximo toque, e até lá a cena usa a imagem parada. */
  play(): void {
    this.wanted = true;
    if (!this.video.src) return;
    this.video.play().catch(() => {
      const retry = () => {
        for (const type of TOUCH) removeEventListener(type, retry, true);
        if (this.wanted && this.video.paused) this.play();
      };
      for (const type of TOUCH) addEventListener(type, retry, true);
    });
  }

  pause(): void {
    this.wanted = false;
    this.video.pause();
  }

  rewind(): void {
    this.video.currentTime = 0;
  }

  /** Chama quando um quadro tiver chegado de verdade à tela. */
  onFrame(done: () => void): void {
    if ('requestVideoFrameCallback' in this.video) this.video.requestVideoFrameCallback(done);
    else (this.video as HTMLVideoElement).addEventListener('timeupdate', done, { once: true });
  }

  /** Devolve o decodificador e a memória. */
  dispose(): void {
    this.stop.abort();
    this.pause();
    this.blobs.forEach(URL.revokeObjectURL);
    this.video.onerror = null;
    this.video.removeAttribute('src');
    this.video.load();
    this.video.remove();
  }
}

const TOUCH = ['pointerup', 'keydown'] as const;
