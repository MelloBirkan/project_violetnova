import type { WorldId } from './worlds';

export interface Song {
  /** Nome do arquivo em public/audio/musica, sem a extensão. */
  readonly file: string;
  readonly title: string;
}

/** A música de cada mundo. A de Marte no original é um cover que não pode ser usado: aqui ela é outra. */
export const SONGS: Record<WorldId, Song> = {
  terra: { file: 'cosmic-dreams', title: 'Cosmic Dreams' },
  mercurio: { file: 'adorable-walk', title: 'Adorable Walk' },
  venus: { file: 'auroras-lullaby', title: "Aurora's Lullaby" },
  marte: { file: 'marte', title: 'Red Horizon' },
  jupiter: { file: 'interstellar-odyssey', title: 'Interstellar Odyssey' },
  saturno: { file: 'odyssey', title: 'Odyssey' },
  lua: { file: 'lunar-tides', title: 'Lunar Tides' },
  urano: { file: 'stellar-journey', title: 'Stellar Journey' },
  netuno: { file: 'cosmic-dreams-2', title: 'Cosmic Dreams 2' },
};
