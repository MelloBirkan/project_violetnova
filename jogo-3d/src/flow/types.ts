import type { Control, LevelId } from '../data/levels';
import type { Channel, Volumes } from '../data/volumes';
import type { WorldId } from '../data/worlds';

/** O que a pessoa pode pedir, venha do teclado, do toque ou de um leitor de tela. */
export type Action =
  | { type: 'up' | 'down' }
  /** As setas para os lados: 10% a menos ou a mais no volume em que o cursor está. */
  | { type: 'left' | 'right' }
  /** O dedo ou o mouse na linha de um volume. */
  | { type: 'volume'; channel: Channel; value: number }
  /** ENTER, espaço ou o botão principal da tela. */
  | { type: 'confirm' }
  /** ESC ou o botão de voltar. Em voo, pausa. */
  | { type: 'back' }
  /** Escolha direta de um item da lista: toque, clique ou tecla de número. */
  | { type: 'choose'; index: number }
  /** C: troca entre segurar e toque. */
  | { type: 'control' }
  | { type: 'sound' }
  /** W ou o botão de tiro. Vai direto para a simulação: o fluxo ignora. */
  | { type: 'fire' };

export type OptionId =
  | 'play' | 'restart' | 'level' | 'music' | 'dialogue' | 'credits' | 'quit'
  | 'resume' | 'control' | 'menu' | Channel;

export interface Option {
  readonly id: OptionId;
  readonly label: string;
  /** Valor atual, mostrado ao lado: a dificuldade, o modo de controle. */
  readonly value?: string;
  /** Volume atual, de 0 a 1, mostrado numa linha de arrastar. */
  readonly level?: number;
}

/** Uma tela e tudo que ela mostra. São só dados: a interface desenha, o fluxo decide. */
export type Screen =
  | { id: 'opening' }
  | { id: 'menu'; cursor: number; options: readonly Option[] }
  | { id: 'level'; cursor: number }
  /** `playing` é o mundo da faixa que toca; as faixas vão até o mundo mais distante já alcançado. */
  | { id: 'music'; cursor: number; unlocked: readonly WorldId[]; playing: WorldId | null }
  | { id: 'credits' }
  /** `typed` é quantas letras da fala já apareceram. */
  | { id: 'dialogue'; line: number; typed: number }
  | { id: 'flight'; paused: null | { cursor: number; options: readonly Option[] } }
  /** Mundo completo: o voo segue à vista, no piloto automático, até começar a viagem para `to`. */
  | { id: 'leaving'; to: WorldId; time: number }
  /** Viagem na cabine. `ready`: o mundo carregou e dá para seguir. `again`: volta ao mesmo mundo depois de perder. */
  | { id: 'travel'; to: WorldId; time: number; ready: boolean; again: boolean }
  | { id: 'over'; score: number; best: number; isNew: boolean; retry: boolean }
  | { id: 'victory'; time: number };

export type ScreenId = Screen['id'];

/** Humor da NOVA-22: muda a cor e o desenho dela. */
export type Mood = 'normal' | 'excited' | 'curious' | 'surprised' | 'warning' | 'happy' | 'alert';

export interface Message {
  /** Muda a cada fala nova, mesmo que o texto se repita. */
  readonly id: number;
  readonly text: string;
  readonly mood: Mood;
  typed: number;
}

/** O que fica guardado no aparelho. */
export interface Save {
  level: LevelId;
  control: Control;
  /** Mundo em que a próxima partida começa (só nos níveis que guardam progresso). */
  last: WorldId;
  /** Mundo mais distante já alcançado, em qualquer nível. */
  furthest: WorldId;
  /** Melhor pontuação em cada mundo. */
  best: Partial<Record<WorldId, number>>;
  /** Já viu a conversa de abertura. */
  met: boolean;
  volumes: Volumes;
}

export interface State {
  screen: Screen;
  /** O mundo da partida. No menu, aquele em que ela vai começar. */
  world: WorldId;
  nova: Message | null;
  save: Save;
}

/** O que a interface lê da partida a cada quadro. */
export interface Run {
  score: number;
  goal: number;
  lives: number;
  maxLives: number;
  /** Segundos que restam do escudo e da arma; zero quando desligados. */
  shield: number;
  weapon: number;
  /** A nave espera parada o primeiro aperto. */
  waiting: boolean;
}

/** Vozes gravadas: as boas-vindas de cada mundo e as falas da NOVA-22 na conversa. */
export type VoiceId = `bem-vindo-${WorldId}` | `nova-${number}` | 'miau';

/** Pedidos do fluxo para o resto do jogo. */
export type FlowEvent =
  /**
   * A nave vai para lá em breve: deixe o mundo pronto em segundo plano e avise com `loaded`. Pode vir
   * repetido, e a resposta é esperada mesmo que o mundo já esteja pronto.
   */
  | { type: 'preload'; world: WorldId }
  /** Monte a partida nova; a nave espera parada o primeiro aperto. */
  | { type: 'launch'; world: WorldId; lives: number }
  | { type: 'song'; world: WorldId | null }
  | { type: 'voice'; voice: VoiceId }
  /** Cale a voz que estiver tocando: o que ela dizia ficou para trás. */
  | { type: 'hush' }
  | { type: 'control'; control: Control }
  | { type: 'sound' }
  /** A pessoa mudou este volume. O valor já está em `save`. */
  | { type: 'volume'; channel: Channel }
  /** O progresso mudou: guarde no aparelho. */
  | { type: 'save'; save: Save };
