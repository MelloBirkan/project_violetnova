/** Um colecionável entre dois portais. A nave pega quando encosta nele. */
export interface Item {
  readonly id: number;
  readonly kind: 'dados' | 'vida' | 'arma';
  /** Distância percorrida até ele e altura do centro, em metros. */
  readonly z: number;
  readonly y: number;
  taken: boolean;
}

/** Um tiro em voo. */
export interface Shot {
  readonly id: number;
  z: number;
  readonly y: number;
}

export type Hit = 'top' | 'bottom' | 'ground';

/** O que aconteceu num passo da simulação, para o desenho, o som e o fluxo reagirem. */
export type SimEvent =
  /** A nave largou. */
  | { type: 'start' }
  /** O motor deu o tranco, a pedido da pessoa ou do piloto automático. */
  | { type: 'press' }
  | { type: 'gate'; score: number }
  | { type: 'near'; side: 'up' | 'down' }
  /**
   * Bateu. Com `lives` acima de zero a nave segue: leva um tranco para longe da rocha, a formação `gate`
   * se desfaz e o escudo liga. Com zero, acabou.
   */
  | { type: 'hit'; what: Hit; gate: number | null; lives: number }
  | { type: 'shield'; on: boolean }
  /** `lives` já conta a vida que acabou de entrar. Com as vidas cheias, `full`. */
  | { type: 'item'; item: Item; lives: number; full: boolean }
  | { type: 'weapon'; on: boolean }
  | { type: 'shot'; shot: Shot }
  /** O tiro acertou a formação `gate`, que se desfaz inteira e vale 2 pontos. */
  | { type: 'blast'; gate: number; shot: Shot; score: number }
  /** Chegou aos pontos do mundo. Vem uma vez só, e daqui em diante quem voa é o piloto automático. */
  | { type: 'goal' };
