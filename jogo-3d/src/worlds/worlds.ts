import type { WorldId } from '../data/worlds';
import type { Stage } from '../render/stage';
import { closeWorld, openWorld } from './index';
import type { WorldScene } from './types';

/** O mundo em que a nave está e o próximo, que fica pronto em segundo plano. Na memória nunca há mais que esses dois. */
export class Worlds {
  private here?: { id: WorldId; scene: WorldScene };
  private next?: { id: WorldId; scene?: WorldScene; done: Promise<void> };

  constructor(private readonly stage: Stage) {}

  /** Baixa um mundo e prepara a placa de vídeo para ele, sem travar o que está na tela. Pedir de novo não custa nada. */
  prepare(id: WorldId): Promise<void> {
    if (this.here?.id === id) return Promise.resolve();
    if (this.next?.id !== id) {
      this.drop();
      const next: NonNullable<typeof this.next> = { id, done: this.open(id, () => this.next === next).then((scene) => {
        next.scene = scene;
      }) };
      this.next = next;
      next.done.catch(() => this.next === next && (this.next = undefined));
    }
    return this.next!.done;
  }

  /** A nave chegou: o mundo preparado entra em cena e o anterior devolve a memória. */
  enter(id: WorldId): WorldScene {
    if (this.here?.id === id) return this.here.scene;
    const scene = this.next!.scene!;
    if (this.here) closeWorld(this.here.scene);
    this.here = { id, scene };
    this.next = undefined;
    this.stage.scene.add(...scene.parts.map((p) => p.root));
    return scene;
  }

  private async open(id: WorldId, wanted: () => boolean): Promise<WorldScene | undefined> {
    const scene = await openWorld(id, this.stage.tier);
    if (wanted()) await this.stage.warm(scene.parts.map((p) => p.root), scene.assets.textures);
    if (wanted()) return scene;
    // A pessoa mudou de rumo enquanto este vinha: ele não toma o tempo do outro.
    closeWorld(scene);
  }

  private drop(): void {
    const scene = this.next?.scene;
    this.next = undefined;
    if (scene) closeWorld(scene);
  }
}
