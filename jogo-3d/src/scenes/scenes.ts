import './scenes.css';
import { Light, type Object3D, type Texture } from 'three';
import type { Screen, ScreenId, State } from '../flow/types';
import type { WorldId } from '../data/worlds';
import type { Ship } from '../render/ship';
import type { Stage } from '../render/stage';
import type { Tier } from '../render/types';
import { visorAt } from './cabin';
import type { Kit, Scene } from './kit';
import { Space } from './space';
import { Talk } from './talk';
import { Travel } from './travel';
import { Victory } from './victory';

type SceneId = 'space' | 'talk' | 'travel' | 'victory';
/** Cena e, na viagem, o destino: cada destino é uma cena. */
export type Key = `${SceneId}:${WorldId | ''}`;

const COVER: Partial<Record<ScreenId, SceneId>> = {
  opening: 'space', menu: 'space', level: 'space', music: 'space', credits: 'space',
  dialogue: 'talk', travel: 'travel', victory: 'victory',
};
/** A cena de uma tela. Sem cena, a tela é o voo. */
export const keyOf = (id: ScreenId, to: WorldId): Key | undefined => {
  const scene = COVER[id];
  return scene && `${scene}:${scene === 'travel' ? to : ''}`;
};

/** O que, além da tela, decide o que vale a pena trazer. */
export interface Moment {
  /** A pessoa já viu a conversa que abre a missão. */
  met: boolean;
  /** Faltam poucos pontos para o mundo acabar. */
  ending: boolean;
  /** A pausa já dura: pode ser que a pessoa volte ao menu. */
  resting: boolean;
}

/** O que precisa estar pronto durante uma tela: a cena dela e as que podem vir logo depois. */
export function neededBy(screen: Screen, world: WorldId, { met, ending, resting }: Moment): Key[] {
  // A nave já tem destino: a cabine e o planeta.
  if ('to' in screen) return [`travel:${screen.to}`];
  switch (screen.id) {
    case 'flight': {
      // Da pausa dá para voltar ao menu, e depois de Netuno vem a vitória. Fora isso, a memória é toda do mundo.
      const next: Key[] = world === 'netuno' && ending ? ['victory:'] : [];
      return screen.paused && resting ? [...next, 'space:'] : next;
    }
    case 'over': return ['space:', `travel:${world}`];
    case 'victory': return ['victory:', 'space:'];
    // Quem já viu a conversa só a baixa se pedir para ver de novo.
    default: return met && screen.id !== 'dialogue' ? ['space:', `travel:${world}`] : ['space:', 'talk:', `travel:${world}`];
  }
}

const MAKE: Record<SceneId, (kit: Kit, to: WorldId) => Scene> = {
  space: (kit) => new Space(kit),
  talk: (kit) => new Talk(kit),
  travel: (kit, to) => new Travel(kit, to),
  victory: (kit) => new Victory(kit),
};

interface Slot {
  readonly scene: Scene;
  readonly job: Promise<void>;
  ready: boolean;
}

/** O véu da câmera, em render/post.ts, que é o último a ser desenhado. */
const VEIL = 9;
/** Segundos que a cortina leva para fechar e para abrir. */
const CLOSE = 0.18;
const OPEN = 0.4;
/** Quanto ela fecha sobre o voo enquanto o menu espera. */
const DIM = 0.72;
/** Espera, em milissegundos, até pedir de novo o que a rede não trouxe. */
const RETRY = 3000;
/** Pontos que faltam para o fim do mundo quando a cena seguinte começa a chegar: uns dez segundos de voo. */
const ENDING = 5;
/** Segundos de pausa até a cena do menu começar a chegar: uma pausa curta não traz nada. */
const REST = 2;
/**
 * Segundos sem toque até a cena andar a 30 quadros por segundo. Com a câmera assentada quase nada se mexe, e o filme da
 * Violet tem 24: dá na mesma e gasta a metade. Na vitória, só depois da volta da nave e de todos os mundos acesos. Um
 * toque, ou outra tela, devolve na hora o ritmo inteiro. A cabine anda sempre nele.
 */
const CALM: Partial<Record<SceneId, number>> = { space: 4, victory: 17 };
/** Depois de um minuto sem ninguém tocar, 15. */
const ASLEEP = 60;
/** Segundos que podem passar entre um desenho e outro de uma cena assentada. 0: no ritmo da tela. */
export function paceOf(key: Key | undefined, quiet: number): number {
  const after = CALM[key?.split(':')[0] as SceneId];
  if (after === undefined || quiet < after) return 0;
  return 1 / (quiet < ASLEEP ? 30 : 15);
}

/**
 * As cenas fora do voo. Olha a tela atual e decide sozinha o que mostrar, com uma cortina rápida entre uma cena e
 * outra: atrás dela a nova entra, já pronta. Só fica na memória o que esta tela e a próxima usam.
 *
 * As cenas usam a câmera, a luz e a nave do jogo. A câmera do voo se ajeita sozinha; a luz do mundo (`setLook`) quem
 * põe de volta é cada partida nova.
 */
export class Scenes {
  private readonly kit: Kit;
  private readonly slots = new Map<Key, Slot>();
  private readonly curtain = document.createElement('div');
  /** 1 é a cortina fechada. */
  private dark = 1;
  private screen?: Screen;
  private paused = false;
  /** Segundos de pausa. */
  private rest = 0;
  /** Segundos sem toque, troca de tela nem fala nova da NOVA-22, que também mexe a câmera. */
  private quiet = 0;
  private nova?: number;
  private ending = false;
  /** O mundo que vem já chegou, e a rede está livre. */
  settled = false;
  /** A cena desta tela e a que está à vista: diferentes só enquanto a cortina fecha. */
  private want?: Key;
  private shown?: Key;
  /** Alguma coisa mudou no que precisa estar na memória. */
  private stale = true;
  /** Imagens que chegaram com a nave na tela: ficam abertas e só vão para a placa de vídeo atrás da cortina fechada. */
  private readonly uploads = new Set<Texture>();
  /** Pedidos de fora, guardados até a cena aparecer. */
  private readonly asked = new Set<Key>();
  /** O voo continua montado atrás da cena: só não aparece. */
  private readonly hidden: Object3D[] = [];
  private width = 0;
  private height = 0;

  constructor(private readonly stage: Stage, private readonly ship: Ship, tier: Tier) {
    const layer = document.createElement('div');
    layer.id = 'cenas';
    layer.ariaHidden = 'true';
    this.curtain.className = 'cortina';
    layer.append(this.curtain);
    stage.renderer.domElement.after(layer);
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.kit = {
      stage, ship, tier, layer,
      get calm() {
        return motion.matches;
      },
      upload: async (loading) => {
        const map: Texture = await loading;
        if (!this.flying) stage.renderer.initTexture(map);
        else {
          this.uploads.add(map);
          map.addEventListener('dispose', () => this.uploads.delete(map));
        }
        return map;
      },
      quiet: () => until(() => this.settled),
    };
  }

  /** O necessário para a abertura. Falha se a rede falhar: sem isso não há jogo para mostrar. */
  load(): Promise<void> {
    return this.open('space:').job;
  }

  /** Deixa pronta a cena de uma tela que vem aí. `to` é o destino da viagem. */
  preload(id: ScreenId, to: WorldId): void {
    const key = keyOf(id, to);
    if (!key) return;
    this.asked.add(key);
    this.open(key);
    this.stale = true;
  }

  /** A nave voa na tela: o fio principal é dela. */
  private get flying(): boolean {
    return !this.shown && this.dark < 1 && !this.paused && this.screen?.id !== 'over';
  }

  /** Quem monta o próximo mundo espera: a nave voa na tela, ou a cena da vez ainda não entrou. */
  get busy(): boolean {
    return this.flying || this.want !== this.shown;
  }

  /** Alguém tocou na tela ou no teclado. */
  wake(): void {
    this.quiet = 0;
  }

  /** O mesmo que `paceOf`, para a tela de agora. A cortina corre sempre no ritmo da tela. */
  get pace(): number {
    return this.want !== this.shown || this.dark ? 0 : paceOf(this.shown, this.quiet);
  }

  /**
   * Chamar a cada quadro, antes do desenho. `left`: pontos que faltam para o mundo acabar. Devolve se uma cena cobre o
   * jogo: aí o voo não precisa andar.
   */
  update(state: State, dt: number, left = Infinity): boolean {
    const { screen, world } = state;
    this.measure();
    const paused = screen.id === 'flight' && !!screen.paused;
    if (screen !== this.screen || paused !== this.paused) {
      this.screen = screen;
      this.paused = paused;
      this.want = keyOf(screen.id, 'to' in screen ? screen.to : world);
      this.rest = this.quiet = 0;
      this.stale = true;
    }
    this.quiet = state.nova?.id === this.nova ? this.quiet + dt : 0;
    this.nova = state.nova?.id;
    const ending = left <= ENDING;
    const before = this.rest;
    if (paused) this.rest += dt;
    if (ending !== this.ending || (before < REST && this.rest >= REST)) this.stale = true;
    this.ending = ending;
    if (this.stale) this.stock(neededBy(screen, world, { met: state.save.met, ending, resting: this.rest >= REST }));
    const { want } = this;
    // Um quadro demorado não pode pular a passagem.
    const step = Math.min(dt, 0.07);
    if (want !== this.shown) {
      const ready = !want || this.slots.get(want)!.ready;
      // Com a rede lenta, o menu espera a cena dele diante do voo parado e escuro, e não do preto.
      const most = ready || want !== 'space:' || this.shown ? 1 : Math.max(DIM, this.dark);
      this.close(Math.min(most, this.dark + step / CLOSE));
      if (this.dark === 1 && ready) this.swap(want);
    } else if (this.dark) this.close(Math.max(0, this.dark - step / OPEN));
    if (!this.shown) return false;
    this.hideFlight();
    this.slots.get(this.shown)!.scene.update(state, step);
    return true;
  }

  /** A cena à vista é um vídeo na página, que cobre tudo: por trás dele não há o que desenhar. */
  get flat(): boolean {
    return !!this.shown && !this.slots.get(this.shown)!.scene.root;
  }

  private close(dark: number): void {
    this.dark = dark;
    this.curtain.style.opacity = String(dark);
    this.curtain.hidden = !dark;
  }

  /** A interface escreve na tela central da cabine: aqui ela fica sabendo onde é. */
  private measure(): void {
    const { width, height } = this.stage;
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    const { left, top, right, bottom } = visorAt(width, height);
    const { style } = document.documentElement;
    for (const [name, value] of [['x', left], ['y', top], ['largura', right - left], ['altura', bottom - top]] as const) style.setProperty(`--visor-${name}`, `${value.toFixed(1)}px`);
  }

  /** Traz o que esta tela e a próxima usam, e devolve o resto. */
  private stock(keys: readonly Key[]): void {
    this.stale = false;
    const need = new Set([...keys, ...this.asked]);
    for (const key of [this.want, this.shown]) if (key) need.add(key);
    for (const key of need) this.open(key);
    for (const [key, slot] of this.slots) {
      // Uma cena que ainda está chegando só pode ser devolvida depois de pronta.
      if (need.has(key) || !slot.ready) continue;
      slot.scene.dispose();
      this.slots.delete(key);
    }
  }

  private open(key: Key): Slot {
    const old = this.slots.get(key);
    if (old) return old;
    const [id, to] = key.split(':') as [SceneId, WorldId];
    const scene = MAKE[id](this.kit, to);
    const slot: Slot = { scene, ready: false, job: this.prepare(scene).then(() => void (slot.ready = this.stale = true)) };
    this.slots.set(key, slot);
    // Sem rede, tenta de novo daqui a pouco, se a cena ainda fizer falta. Até lá a cortina espera fechada, com a interface por cima.
    slot.job.catch(() => {
      scene.dispose();
      setTimeout(() => (this.stale = this.slots.delete(key)), RETRY);
    });
    return slot;
  }

  /** Baixa e compila: quando a cena aparecer não falta nada. */
  private async prepare(scene: Scene): Promise<void> {
    await scene.load();
    if (scene.root) await this.stage.compile(scene.root);
  }

  /** Troca o que está atrás da cortina fechada. */
  private swap(next?: Key): void {
    const old = this.shown && this.slots.get(this.shown)!.scene;
    old?.leave();
    old?.root?.removeFromParent();
    this.shown = next;
    this.stale = true;
    // Nas cenas a nave só aparece quando uma delas a faz passar.
    this.ship.root.visible = !next;
    if (!next) {
      for (const o of this.hidden) o.visible = true;
      this.hidden.length = 0;
      return;
    }
    this.asked.delete(next);
    const { stage, uploads } = this;
    for (const map of uploads) stage.renderer.initTexture(map);
    uploads.clear();
    const { scene } = this.slots.get(next)!;
    if (scene.root) stage.scene.add(scene.root);
    scene.enter();
  }

  private hideFlight(): void {
    const root = this.slots.get(this.shown!)!.scene.root;
    for (const o of this.stage.scene.children) {
      if (!o.visible || o === root || o === this.ship.root || o instanceof Light || o.renderOrder === VEIL) continue;
      o.visible = false;
      this.hidden.push(o);
    }
  }
}

/** Confere a cada quadro, e volta quando for verdade. */
async function until(ready: () => boolean): Promise<void> {
  while (!ready()) await new Promise(requestAnimationFrame);
}
