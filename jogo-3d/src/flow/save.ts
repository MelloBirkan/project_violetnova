import { LEVELS } from '../data/levels';
import { NORMAL } from '../data/volumes';
import { order, type WorldId, WORLDS } from '../data/worlds';
import type { Save } from './types';

const KEY = 'violetnova3d.jogo';
/** Sobe quando o formato muda. O jogo guardado por outra versão não é lido. */
const VERSION = 1;

const isWorld = (id: unknown): id is WorldId => WORLDS.some((w) => w.id === id);

/** O jogo guardado. Um campo estragado volta ao valor de quem nunca jogou, sem levar os outros junto. */
export function loadSave(): Save {
  const save: Save = { level: 'facil', control: 'segurar', last: 'terra', furthest: 'terra', best: {}, met: false, volumes: { musica: NORMAL, efeitos: NORMAL, vozes: NORMAL } };
  const data = read();
  if (data?.v !== VERSION) return save;
  const level = Object.values(LEVELS).find((l) => l.id === data.level);
  if (level) save.level = level.id;
  if (data.control === 'toque') save.control = 'toque';
  if (isWorld(data.last)) save.last = save.furthest = data.last;
  if (isWorld(data.furthest) && order(data.furthest) > order(save.last)) save.furthest = data.furthest;
  const best = Object(data.best);
  for (const { id } of WORLDS) if (Number.isInteger(best[id]) && best[id] > 0) save.best[id] = best[id];
  save.met = data.met === true;
  const volumes = Object(data.volumes);
  const heard = (volume: unknown) => (typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : NORMAL);
  save.volumes = { musica: heard(volumes.musica), efeitos: heard(volumes.efeitos), vozes: heard(volumes.vozes) };
  return save;
}

export function storeSave(save: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...save }));
  } catch {
    // Sem armazenamento, o progresso vale só até fechar a página.
  }
}

/** Em navegação privada pode não haver onde ler, e o texto guardado pode não ser mais JSON. */
function read(): Record<string, unknown> | null {
  try {
    return JSON.parse(localStorage.getItem(KEY)!);
  } catch {
    return null;
  }
}
