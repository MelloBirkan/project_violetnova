import type { BatchedMesh, Material, Mesh } from 'three';
import type { WorldId } from '../data/worlds';
import type { Tier } from '../render/types';
import { again } from './kit/assets';
import type { MakeWorld, WorldScene } from './types';

/** Cada mundo é um arquivo à parte, baixado só quando a nave vai para lá. */
const MODULES: Partial<Record<WorldId, () => Promise<{ make: MakeWorld }>>> = {
  lua: () => import('./lua'),
  mercurio: () => import('./_teste').then((m) => ({ make: m.stub('mercurio') })),
  terra: () => import('./_teste').then((m) => ({ make: m.stub('terra') })),
  venus: () => import('./_teste').then((m) => ({ make: m.stub('venus') })),
  marte: () => import('./_teste').then((m) => ({ make: m.stub('marte') })),
  jupiter: () => import('./_teste').then((m) => ({ make: m.stub('jupiter') })),
  saturno: () => import('./_teste').then((m) => ({ make: m.stub('saturno') })),
  urano: () => import('./_teste').then((m) => ({ make: m.stub('urano') })),
  netuno: () => import('./_teste').then((m) => ({ make: m.stub('netuno') })),
};

export async function openWorld(id: WorldId, tier: Tier): Promise<WorldScene> {
  const { make } = await again(MODULES[id] ?? MODULES.lua!);
  const world = make(tier);
  await Promise.all(world.parts.map((p) => p.load?.()));
  // Na viagem dois mundos convivem, e as peças do kit escrevem no shader os números de cada um.
  // Sem o nome do mundo na chave, o three.js usaria num o programa do outro.
  for (const m of materials(world)) {
    const key = m.customProgramCacheKey;
    m.customProgramCacheKey = () => `${id}|${key.call(m)}`;
  }
  return world;
}

/** Tira o mundo da cena e devolve a memória da placa de vídeo. */
export function closeWorld(world: WorldScene): void {
  for (const m of materials(world)) m.dispose();
  for (const part of world.parts) {
    part.root.removeFromParent();
    part.root.traverse((o) => {
      (o as Mesh).geometry?.dispose();
      if ((o as BatchedMesh).isBatchedMesh) (o as BatchedMesh).dispose();
    });
    part.dispose?.();
  }
  world.assets.dispose();
}

/** Os materiais de um mundo, cada um uma vez. */
function materials({ parts }: WorldScene): Set<Material> {
  const all = new Set<Material>();
  for (const { root } of parts) {
    root.traverse((o) => {
      const { material, customDepthMaterial } = o as Mesh;
      for (const m of [material, customDepthMaterial].flat() as (Material | undefined)[]) if (m) all.add(m);
    });
  }
  return all;
}
