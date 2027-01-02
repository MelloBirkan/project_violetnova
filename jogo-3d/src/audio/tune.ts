import type { WorldId } from '../data/worlds';

/** Tom medido em cada música: a tônica, em semitons acima do dó, e o modo. */
const KEYS: Record<WorldId, { tonic: number; minor: boolean }> = {
  terra: { tonic: 1, minor: true }, // dó sustenido menor, relativo de mi maior
  mercurio: { tonic: 0, minor: false }, // dó maior
  venus: { tonic: 6, minor: false }, // fá sustenido maior
  marte: { tonic: 8, minor: true }, // sol sustenido menor, relativo de si maior
  jupiter: { tonic: 11, minor: true }, // si menor, relativo de ré maior
  saturno: { tonic: 4, minor: false }, // mi maior
  lua: { tonic: 10, minor: true }, // si bemol menor
  urano: { tonic: 1, minor: true }, // dó sustenido menor, relativo de mi maior
  netuno: { tonic: 9, minor: false }, // lá maior
};

/** As notas que combinam com a música de um mundo. Os sons sintetizados só usam estas. */
export interface Tune {
  /** Tônica bem grave, em Hz: a nota do motor. */
  readonly drone: number;
  /** Fundamental do acorde maior do tom, entre 440 e 880 Hz. */
  readonly root: number;
  /** Nota `i` da escala pentatônica, subindo a partir de 640 Hz: os sininhos. */
  note(i: number): number;
}

export function tuneOf(world: WorldId): Tune {
  const { tonic, minor } = KEYS[world];
  const major = minor ? tonic + 3 : tonic;
  const scale = [0, 2, 4, 7, 9].map((step) => pitch(major + step, 640)).sort((a, b) => a - b);
  return {
    drone: pitch(tonic, 45),
    root: pitch(major, 440),
    note: (i) => scale[i % 5] * 2 ** Math.floor(i / 5),
  };
}

/** A nota, em semitons acima do dó, na primeira oitava a partir de `from` Hz. */
function pitch(semitone: number, from: number): number {
  const lowest = 16.3516 * 2 ** ((semitone % 12) / 12);
  return lowest * 2 ** Math.ceil(Math.log2(from / lowest));
}
