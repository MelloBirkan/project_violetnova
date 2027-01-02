import type { World } from './data/worlds';

/** Cada mundo tem o seu recorde. */
const key = (world: World) => `violetnova3d.recorde${world.id === 'lua' ? '' : `.${world.id}`}`;

/** O recorde fica no aparelho. Em navegação privada pode não haver onde guardar. */
export function loadRecord(world: World): number {
  try {
    const n = Number(localStorage.getItem(key(world)));
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveRecord(world: World, score: number): void {
  try {
    localStorage.setItem(key(world), String(score));
  } catch {
    // Sem armazenamento, o recorde vale só até fechar a página.
  }
}
