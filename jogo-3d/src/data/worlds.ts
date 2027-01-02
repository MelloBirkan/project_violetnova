export type WorldId = 'terra' | 'mercurio' | 'venus' | 'marte' | 'jupiter' | 'saturno' | 'lua' | 'urano' | 'netuno';

export interface World {
  readonly id: WorldId;
  readonly name: string;
  /** Vem antes do nome em "Bem-vindo à Terra", "retornando a Marte". */
  readonly to: 'a' | 'à';
  /** Gravidade em relação à da Terra. */
  readonly factor: number;
  /**
   * Força do motor em relação à do motor na Terra. É a do original, menos em quatro mundos (tests/sim-person.test.ts).
   * Em Mercúrio, Marte e na Lua ela seria 1: com tão pouca gravidade, um toque curto leva a nave longe demais. Lá vale a
   * maior força, de décimo em décimo, com que uma pessoa simulada costuma passar de 10 portais seguidos no Fácil.
   * Em Júpiter seria 2,4, no tranco e em segurar: um instante a mais já joga a nave na rocha, e quase ninguém chega à meta.
   */
  readonly thrust: number;
  /** A força de segurar, onde não é a mesma do tranco: em Júpiter, só o bastante para vencer a gravidade. */
  readonly push?: number;
  /** Pontos que completam o mundo e levam ao seguinte. */
  readonly goal: number;
  /** Gravidade muito diferente da terrestre: a chegada mostra "Perigo!". */
  readonly danger: boolean;
}

/** Os nove mundos, na ordem da viagem. Gravidade e pontos são os do jogo original. */
export const WORLDS: readonly World[] = [
  { id: 'terra', name: 'Terra', to: 'à', factor: 1, thrust: 1, goal: 9, danger: false },
  { id: 'mercurio', name: 'Mercúrio', to: 'a', factor: 0.4, thrust: 0.7, goal: 7, danger: false },
  { id: 'venus', name: 'Vênus', to: 'a', factor: 0.9, thrust: 1, goal: 7, danger: false },
  { id: 'marte', name: 'Marte', to: 'a', factor: 0.4, thrust: 0.7, goal: 6, danger: false },
  { id: 'jupiter', name: 'Júpiter', to: 'a', factor: 2.4, thrust: 2.1, push: 1.1, goal: 20, danger: true },
  { id: 'saturno', name: 'Saturno', to: 'a', factor: 1.1, thrust: 1.1, goal: 17, danger: false },
  { id: 'lua', name: 'Lua', to: 'à', factor: 0.16, thrust: 0.4, goal: 3, danger: true },
  { id: 'urano', name: 'Urano', to: 'a', factor: 0.9, thrust: 1, goal: 15, danger: false },
  { id: 'netuno', name: 'Netuno', to: 'a', factor: 1.1, thrust: 1.1, goal: 14, danger: false },
];

/** Posição na viagem, de 0 a 8. */
export const order = (id: WorldId): number => WORLDS.findIndex((w) => w.id === id);
export const worldOf = (id: WorldId): World => WORLDS[order(id)];
