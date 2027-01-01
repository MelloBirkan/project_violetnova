/**
 * Todos os números que mudam a sensação do jogo ficam aqui.
 * Unidades: metros, segundos e graus. Ajustar este arquivo é o trabalho principal.
 */
export const CFG = {
  /** Passo fixo da física: o jogo se comporta igual em 60 e 120 Hz. */
  step: 1 / 120,
  /** Um quadro mais longo que isto é cortado (aba em segundo plano, travada). */
  maxFrame: 0.1,

  /** Nave: tamanho visível e caixa de colisão, menor que a nave para perdoar raspões. */
  ship: { visual: [3.4, 1.25, 4.2], hit: [1.8, 1.2, 2.6], startY: 7 },

  /**
   * Números do jogo original (pygame), em pixels por quadro, a 60 quadros por segundo.
   * Apertar dá um tranco (`kick`), segurar empurra sem parar (`push`), soltar deixa a gravidade agir.
   */
  original: { fps: 60, gravity: 0.25, kick: 3.5, push: 0.6, },
  /** Metros por pixel: os 660 pixels entre o chão e o teto do original viram os 14,5 m daqui. */
  pixel: 14.5 / 660,

  /** `gapY`: centro dos vãos. Sobra sempre rocha embaixo e em cima, para o vão ter borda. */
  world: { ground: 0, ceiling: 14.5, gapY: [3.9, 11.8] },

  gate: {
    spacing: 70,
    /** Segundos entre portais: a Lua do original no modo Fácil, 2,5 × 2 / 1,6. */
    seconds: 3.125,
    /** Altura do vão: a folga em volta da nave é a mesma do original. */
    gap: 5.2,
    /** Profundidade da rocha que colide. */
    depth: 4,
    /** Distância do primeiro portal. */
    first: 70,
    /** Folga a favor do jogador em cada borda do vão. */
    forgive: 0.15,
  },

  /** Aceleração na largada, em segundos até a velocidade de cruzeiro. */
  launch: 0.7,

  nearMiss: 0.38,
  hitStop: 0.08,
  death: { slow: 0.25, slowFor: 0.25, lockout: 0.25, buffer: 0.1 },

  camera: {
    fov: [66, 50],
    distance: [11.5, 9.6],
    height: 2.3,
    pitch: [1.5, -7],
    /** Quanto a câmera acompanha a nave; o resto acompanha o próximo vão. */
    followShip: 0.6,
    damp: 4,
    maxLag: 2.4,
  },

  /** Sol atrás e à esquerda: ilumina a rocha de frente e joga a sombra da nave adiante. */
  sun: { azimuth: 130, elevation: 24, intensity: 20 },
} as const;

export interface World {
  id: string;
  /** Gravidade em relação à da Terra. */
  factor: number;
  /** Força do motor em relação à do original. */
  thrust: number;
}

export const WORLDS: Record<string, World> = {
  /**
   * O original usa força 1 também na Lua. Com a gravidade de lá, um toque de um décimo de segundo
   * sobe a tela quase inteira. Com 0,3 uma pessoa simulada passa dos 10 portais na maioria das vezes;
   * com 0,5, quase nunca.
   */
  lua: { id: 'lua', factor: 0.16, thrust: 0.3 },
  /** Só para comparação, com ?mundo=terra. Aqui os números são os do original, sem mudança. */
  terra: { id: 'terra', factor: 1, thrust: 1 },
};

export interface Physics {
  /** m/s², para baixo. */
  gravity: number;
  /** m/s somados no instante em que a pessoa aperta. */
  kick: number;
  /** m/s² para cima enquanto a pessoa segura. */
  push: number;
}

/** O mesmo código serve para qualquer mundo: só mudam a gravidade e a força do motor. */
export function physicsFor({ factor, thrust }: World): Physics {
  const { fps, gravity, kick, push } = CFG.original;
  const speed = fps * CFG.pixel;
  return { gravity: gravity * factor * fps * speed, kick: kick * thrust * speed, push: push * thrust * fps * speed };
}
