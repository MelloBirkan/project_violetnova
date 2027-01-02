import { BoxGeometry, Color, InstancedMesh, Matrix4, MeshLambertMaterial } from 'three';
import { CFG } from '../config';
import type { WorldId } from '../data/worlds';
import { rng } from '../sim/rng';
import { softSun } from '../render/stage';
import type { Part } from '../render/types';
import { SLOTS } from './kit/arches';
import { Assets } from './kit/assets';
import { Land, type Relief } from './kit/land';
import { Air, PlateSky } from './kit/sky';
import type { MakeWorld } from './types';

/** Cenário provisório dos mundos que ainda estão em obra: o céu e as regras já são os deles; o chão e os portais, não. */

/** Cor do chão. */
const G: Partial<Record<WorldId, [number, number, number]>> = {
  terra: [0.05, 0.11, 0.02], venus: [0.20, 0.10, 0.02], marte: [0.27, 0.09, 0.04], jupiter: [0.30, 0.10, 0.03], saturno: [0.34, 0.2, 0.07], urano: [0.06, 0.25, 0.28], netuno: [0.01, 0.03, 0.09],
};
function relief(): Relief {
  const n = 512, period = 512, h = new Float32Array(n * n), r = rng(3);
  const w = Array.from({ length: 24 }, () => [Math.floor(r() * 9 - 4), Math.floor(r() * 9 - 4), r() * 6.28, r()]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    let v = 0; for (const [a, b, p, k] of w) v += k * Math.sin((a * i + b * j) / n * 2 * Math.PI + p) / (1 + Math.hypot(a, b));
    const x = Math.abs(i - n / 2); h[j * n + i] = v * 5 * Math.min(1, Math.max(0, (x - 8) / 120));
  }
  return { n, period, h };
}
/** Um bloco com uma janela por portal, do tamanho exato do que bate na nave. */
function blocks(air: Air, [r, g, b]: [number, number, number]): Part {
  const PIECES = 4;
  const root = new InstancedMesh(new BoxGeometry(1, 1, CFG.gate.depth), air.material({ color: new Color(r, g, b).multiplyScalar(0.55) }), SLOTS * PIECES);
  root.frustumCulled = false;
  root.castShadow = root.receiveShadow = true;
  const none = new Matrix4().makeScale(0, 0, 0);
  const at = new Matrix4();
  const [low, high] = [-8, CFG.world.ceiling + 1.5];
  return {
    root,
    update({ gates }) {
      for (let i = 0; i < root.count; i++) root.setMatrixAt(i, none);
      for (const { index, z, y, gap, broken } of gates) {
        if (broken) continue;
        const [sill, lintel] = [y - gap / 2, y + gap / 2];
        // x, largura, base e topo de cada pedaço: embaixo, em cima e os dois lados.
        const parts = [[0, 9, low, sill], [0, 9, lintel, high], [-6.5, 4, low, high], [6.5, 4, low, high]];
        parts.forEach(([x, w, y0, y1], k) => root.setMatrixAt((index % SLOTS) * PIECES + k, at.makeScale(w, y1 - y0, 1).setPosition(x, (y0 + y1) / 2, -z)));
      }
      root.instanceMatrix.needsUpdate = true;
    },
  };
}

export const stub = (id: WorldId): MakeWorld => (tier) => {
  const assets = new Assets(`mundos/${id}`);
  const air = new Air({ clear: 60, gone: 410, curve: 1.3 });
  const land = new Land(tier, assets, relief());
  const m = new MeshLambertMaterial({ color: new Color(...G[id]!) });
  m.onBeforeCompile = (s) => {
    land.shape(s); softSun(s); air.apply(s, 0);
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(mat3(viewMatrix) * vec3(-vSlope.x, 1.0, -vSlope.y)); vec3 nonPerturbedNormal = normal; diffuseColor.rgb *= 0.8 + 0.2 * sin(vGround.x) * sin(vGround.y);');
  };
  land.mesh.material = m;
  return {
    look: { sun: new Color(7, 6.4, 5.5), sky: new Color(0.8, 0.7, 0.7), ground: new Color(0.3, 0.2, 0.15), mirror: { zenith: new Color(0.3, 0.2, 0.2), horizon: new Color(0.9, 0.7, 0.6), ground: new Color(0.3, 0.13, 0.08) }, fill: new Color(0.1, 0.1, 0.1), curved: false },
    assets,
    parts: [{ root: land.mesh, update: (f) => land.update(f) }, blocks(air, G[id]!), new PlateSky(tier, assets, { air })],
    graze() {}, burst() {}, shatter() {},
  };
};
