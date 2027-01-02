import { describe, expect, test } from 'bun:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { LEVELS } from '../src/data/levels';
import { WORLDS } from '../src/data/worlds';
import { CameraRig } from '../src/render/camera';
import type { Frame } from '../src/render/types';
import { fly } from '../src/sim/bot';
import { Sim } from '../src/sim/sim';

describe.each(WORLDS.map((world) => [world.name, world] as const))('a nave não sai da tela em %s', (_, world) => {
  /** Joga com o piloto e, logo depois do portal `index`, segura ou solta de vez. Devolve onde a nave fica na tela: -1 embaixo, 1 em cima. */
  function range(aspect: number, index: number, hold: boolean): [low: number, high: number] {
    const sim = new Sim({ world, level: LEVELS.facil, control: 'segurar', seed: 7 });
    const camera = new PerspectiveCamera(50, aspect);
    const rig = new CameraRig(camera);
    rig.calm = true;
    rig.frame(aspect);
    camera.updateProjectionMatrix();
    const frame = { dt: 1 / 60, time: 0, ship: new Vector3() } as Frame;
    let [low, high] = [0, 0];
    let after = 0;
    sim.press();
    while (after < 90 && sim.time < 120) {
      const past = sim.score > index;
      for (let i = 0; i < 2; i++) {
        if (!past) fly(sim);
        else if (hold) sim.press();
        else sim.release();
        sim.step();
      }
      sim.events.length = 0;
      if (sim.phase === 'dead') break;
      frame.ship.set(0, sim.y, -sim.z);
      rig.update(Object.assign(frame, { phase: sim.phase, thrust: sim.holding, speed: sim.speed, gates: sim.gates }), 1 / 60);
      if (!past) continue;
      after++;
      camera.updateMatrixWorld();
      for (const y of [-0.4, 1]) {
        const at = new Vector3(0, sim.y + y, -sim.z).project(camera).y;
        [low, high] = [Math.min(low, at), Math.max(high, at)];
      }
    }
    return [low, high];
  }

  test.each([['deitada', 2.16], ['em pé', 0.46]] as const)('%s, caindo ou subindo logo depois de um vão', (_, aspect) => {
    for (let index = 0; index < 8; index++)
      for (const hold of [false, true]) {
        const [low, high] = range(aspect, index, hold);
        expect({ index, hold, low: low > -0.97, high: high < 0.97 }).toEqual({ index, hold, low: true, high: true });
      }
  });
});
