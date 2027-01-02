import type { World } from './data/worlds';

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
   * A batida dá um tranco para longe da rocha (`knock`). O cenário anda `scroll` na Terra, e o tiro, `shot`, até
   * sair da tela, `range` pixels à frente do bico.
   */
  original: { fps: 60, gravity: 0.25, kick: 3.5, push: 0.6, knock: 2.8, scroll: 3, shot: 12, range: 500 },
  /** Metros por pixel: os 660 pixels entre o chão e o teto do original viram os 14,5 m daqui. */
  pixel: 14.5 / 660,

  /** `gapY`: centro dos vãos. Sobra sempre rocha embaixo e em cima, para o vão ter borda. */
  world: { ground: 0, ceiling: 14.5, gapY: [3.9, 11.8] },

  /**
   * Ritmo do original, em segundos: entre obstáculos (no nível médio) e entre colecionáveis, na Terra.
   * Cada parada da viagem soma 10% de pressa (`hurry`) à da Terra.
   */
  rhythm: { gates: 2.5, items: 3, hurry: 0.1 },
  /** Velocidade para a frente na Terra e quanto cada mundo da viagem acrescenta: 22,4 m/s na Lua. */
  cruise: { earth: 18, step: 4.4 / 6 },

  gate: {
    /** Altura do vão: a folga em volta da nave é a mesma do original. */
    gap: 5.2,
    /** Profundidade da rocha que colide. */
    depth: 4,
    /** Distância do primeiro portal. */
    first: 70,
    /** Menor distância entre portais. Quando o tempo entre eles pede menos que isto, a nave anda mais rápido. */
    closest: 36,
    /** Folga a favor do jogador em cada borda do vão. */
    forgive: 0.15,
  },

  /**
   * Colecionáveis: tamanho visível, folga para pegar, faixa de altura e a menor distância até o meio de um portal,
   * para nenhum nascer colado na rocha.
   */
  item: { size: 1.2, slack: 0.2, y: [1.8, 12.3], clear: 6 },
  /** Segundos de proteção depois de uma batida. */
  shield: 1.5,
  /** Quanto dura a arma e o menor intervalo entre dois tiros, em segundos. */
  weapon: { seconds: 10, every: 0.15 },

  /** Aceleração na largada, em segundos até a velocidade de cruzeiro. */
  launch: 0.7,
  /** Segundos que o voo leva para voltar à velocidade normal depois da pausa. */
  resume: 1.2,

  nearMiss: 0.38,
  hitStop: 0.08,
  death: { slow: 0.25, slowFor: 0.25 },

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

export interface Physics {
  /** m/s², para baixo. */
  gravity: number;
  /** m/s somados no instante em que a pessoa aperta. */
  kick: number;
  /** m/s² para cima enquanto a pessoa segura. */
  push: number;
}

/** O mesmo código serve para qualquer mundo: só mudam a gravidade e a força do motor. */
export function physicsFor({ factor, thrust, push: hold = thrust }: World): Physics {
  const { fps, gravity, kick, push } = CFG.original;
  const speed = fps * CFG.pixel;
  return { gravity: gravity * factor * fps * speed, kick: kick * thrust * speed, push: push * hold * fps * speed };
}
