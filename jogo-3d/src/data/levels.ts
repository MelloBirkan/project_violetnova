export type LevelId = 'facil' | 'medio' | 'dificil';
/** `segurar`: o motor empurra enquanto a pessoa segura. `toque`: cada toque é um tranco só. */
export type Control = 'segurar' | 'toque';

export interface Level {
  readonly id: LevelId;
  readonly name: string;
  readonly tagline: string;
  readonly lines: readonly string[];
  readonly lives: number;
  readonly maxLives: number;
  /** Chance de um colecionável ser vida ou arma; o resto é módulo de dados. */
  readonly lifeChance: number;
  readonly weaponChance: number;
  /** Tempo entre obstáculos em relação ao do nível médio. */
  readonly distance: number;
  /** Guarda o mundo alcançado e deixa tentar de novo nele. */
  readonly saves: boolean;
}

/** Os três níveis, com os números e os textos do jogo original. */
export const LEVELS: Record<LevelId, Level> = {
  facil: {
    id: 'facil',
    name: 'Fácil',
    tagline: 'Para novos exploradores espaciais',
    lines: ['Começa com 3 vidas e pode chegar a 5', 'Vidas extras mais frequentes', 'Obstáculos mais espaçados', 'O progresso fica salvo'],
    lives: 3,
    maxLives: 5,
    lifeChance: 0.15,
    weaponChance: 0.05,
    distance: 2,
    saves: true,
  },
  medio: {
    id: 'medio',
    name: 'Médio',
    tagline: 'Desafio equilibrado',
    lines: ['Começa com 1 vida e pode chegar a 3', 'Obstáculos normais', 'O progresso não fica salvo'],
    lives: 1,
    maxLives: 3,
    lifeChance: 0.1,
    weaponChance: 0.05,
    distance: 1,
    saves: false,
  },
  dificil: {
    id: 'dificil',
    name: 'Difícil',
    tagline: 'Para pilotos experientes',
    lines: ['1 vida apenas', 'Obstáculos mais frequentes', 'O progresso não fica salvo'],
    lives: 1,
    maxLives: 1,
    lifeChance: 0,
    weaponChance: 0.01,
    distance: 0.6,
    saves: false,
  },
};
