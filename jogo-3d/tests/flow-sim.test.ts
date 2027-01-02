import { describe, expect, test } from 'bun:test';
import { CFG } from '../src/config';
import { LEVELS, type Control, type LevelId } from '../src/data/levels';
import { order, worldOf, WORLDS, type WorldId } from '../src/data/worlds';
import { Flow } from '../src/flow/flow';
import type { Action, OptionId, Save } from '../src/flow/types';
import { fly } from '../src/sim/bot';
import { rng } from '../src/sim/rng';
import { Sim } from '../src/sim/sim';

const FRAME = 1 / 60;
const LEVEL_IDS = Object.keys(LEVELS) as LevelId[];

/** O fluxo e a simulação de verdade, ligados como no navegador: o fluxo anda, a nave dá os passos do quadro e conta o que houve. */
class Game {
  flow!: Flow;
  sim: Sim | null = null;
  /** Segundos desde que a pessoa abriu o jogo. */
  time = 0;
  /** As partidas, na ordem: o mundo, as vidas na largada e quantas vezes a meta foi anunciada. */
  readonly flights: { world: WorldId; lives: number; goals: number }[] = [];
  private voice = Infinity;
  private loads: { world: WorldId; at: number }[] = [];

  /** `load` e `voice`: quantos segundos levam o próximo mundo e a próxima voz. */
  constructor(private save: Save, private readonly random: () => number, private readonly wait: { load(): number; voice(): number }) {
    this.open();
  }

  /** Abre a página, com o que ficou guardado. */
  open(): void {
    this.flow = new Flow(this.save, this.random);
    this.sim = null;
    this.voice = Infinity;
    this.loads = [];
  }

  send(action: Action): void {
    this.flow.send(action);
    this.obey();
  }

  pick(id: OptionId): void {
    const { screen } = this.flow.state;
    const options = screen.id === 'menu' ? screen.options : screen.id === 'flight' ? screen.paused!.options : [];
    this.send({ type: 'choose', index: options.findIndex((o) => o.id === id) });
  }

  /** Um quadro, com o que a pessoa faz em cada passo do voo. */
  frame(play: (sim: Sim) => void): void {
    const { flow } = this;
    this.time += FRAME;
    while (this.loads.length && this.loads[0].at <= this.time) flow.loaded(this.loads.shift()!.world);
    if (this.time >= this.voice) {
      this.voice = Infinity;
      flow.spoken();
    }
    flow.tick(FRAME);
    this.obey();
    const { sim } = this;
    if (sim && this.flying) {
      for (let t = 0; t < FRAME - 1e-9; t += CFG.step) {
        play(sim);
        sim.step();
        for (const event of sim.events.splice(0)) {
          const over = sim.auto && flow.state.screen.id === 'leaving';
          if (over && event.type !== 'press' && event.type !== 'shield' && event.type !== 'blast') throw new Error(`${event.type} depois da meta`);
          if (event.type === 'goal') this.flights.at(-1)!.goals++;
          flow.sim(event);
        }
      }
      this.obey();
    }
    this.check();
  }

  private get flying(): boolean {
    const { screen } = this.flow.state;
    return screen.id === 'leaving' || (screen.id === 'flight' && !screen.paused);
  }

  /** O fluxo e a nave contam a mesma história. */
  private check(): void {
    const { sim, flow: { state: { screen, world, save } } } = this;
    const agree = (ok: unknown, what: string) => {
      if (!ok) throw new Error(`${what}: ${JSON.stringify(screen)}, ${sim?.phase}, ${sim?.score} pontos, ${sim?.lives} vidas`);
    };
    if (screen.id === 'flight') agree(sim!.phase !== 'dead' && !sim!.auto && sim!.score < sim!.goal, 'voo sem quem voe');
    if (screen.id === 'leaving') agree(sim!.auto && sim!.score >= sim!.goal && order(save.furthest) > order(world), 'saída sem a meta');
    if (screen.id === 'victory') agree(sim!.auto && world === 'netuno', 'vitória fora de hora');
    if (screen.id === 'over') agree(sim!.phase === 'dead' && screen.score === sim!.score && screen.best >= screen.score, 'fim de jogo errado');
  }

  private obey(): void {
    for (const e of this.flow.events.splice(0)) {
      switch (e.type) {
        case 'preload':
          this.loads = [{ world: e.world, at: this.time + this.wait.load() }];
          break;
        case 'launch': {
          const { level, control } = this.flow.state.save;
          this.flights.push({ world: e.world, lives: e.lives, goals: 0 });
          this.sim = new Sim({ world: worldOf(e.world), level: LEVELS[level], control, seed: Math.floor(this.random() * 1e6), lives: e.lives });
          break;
        }
        case 'voice':
          this.voice = this.time + this.wait.voice();
          break;
        case 'hush':
          this.voice = Infinity;
          break;
        case 'control':
          this.sim?.setControl(e.control);
          break;
        case 'save':
          this.save = e.save;
      }
    }
  }
}

const fresh = (level: LevelId, control: Control): Save => ({ level, control, last: 'terra', furthest: 'terra', best: {}, met: false, volumes: { musica: 0.8, efeitos: 0.8, vozes: 0.8 } });

describe('o jogo inteiro, com a simulação de verdade', () => {
  /** Minutos da primeira largada à vitória para quem não bate nem pula nada, com vozes de 6 segundos. */
  const MINUTES: Record<LevelId, number> = { facil: 7.2, medio: 4.5, dificil: 3.3 };

  for (const level of LEVEL_IDS) {
    for (const control of ['segurar', 'toque'] as const) {
      test(`${LEVELS[level].name}, ${control}: da abertura à vitória numa viagem só`, () => {
        const game = new Game(fresh(level, control), rng(21), { load: () => 2, voice: () => 6 });
        while (!game.sim) {
          game.send({ type: 'confirm' });
          game.frame(fly);
        }
        const start = game.time;
        while (game.flow.state.screen.id !== 'victory' && game.time < 3600) game.frame(fly);

        expect(game.flights.map(({ world, goals }) => [world, goals])).toEqual(WORLDS.map(({ id }) => [id, 1]));
        expect(Math.abs((game.time - start) / 60 - MINUTES[level])).toBeLessThan(0.2);
        // Quem não bate só ganha vidas, e chega ao fim com o máximo do nível.
        const lives = [...game.flights.map((flight) => flight.lives), game.sim.lives];
        expect(lives).toEqual([...lives].sort((a, b) => a - b));
        expect([lives[0], lives[9]]).toEqual([LEVELS[level].lives, LEVELS[level].maxLives]);
      });
    }
  }

  /**
   * A mesma viagem com tudo que atrapalha, até a vitória, e quantas vezes cada coisa aconteceu. `doze`: a chance, em cada
   * passo, de a pessoa largar os comandos por até um segundo.
   */
  function bumpy(level: LevelId, seed: number, doze: number, seen: Record<string, number>): void {
    const random = rng(seed * 31);
    const from = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
    const game = new Game(fresh(level, from(['segurar', 'toque'])), random, {
      load: () => from([0, 0.5, 3, 15]),
      voice: () => from([0, 2, 6, Infinity]),
    });
    const did = (what: string, act: () => void) => {
      seen[what] = (seen[what] ?? 0) + 1;
      act();
    };
    let asleep = 0;
    let before = '';
    let since = 0;
    while (game.flow.state.screen.id !== 'victory') {
      const { screen } = game.flow.state;
      const now = [screen.id, game.flights.length, game.sim?.score].join(', ');
      if (now !== before) since = game.time;
      before = now;
      if (game.time - since > 90) throw new Error(`preso em ${now}`);

      const dice = random();
      const paused = screen.id === 'flight' && screen.paused;
      if (dice < 0.00005) did('recarregou a página', () => game.open());
      // Com a aba escondida os quadros param, mas o mundo continua vindo e a voz acaba.
      else if (dice < 0.0001) did('escondeu a aba', () => (game.time += 30 * random()));
      else if (paused) {
        if (dice < 0.01) game.sim!.release();
        else if (dice < 0.05) did('voltou da pausa', () => game.pick('resume'));
        else if (dice < 0.055) did('trocou o controle na pausa', () => game.pick('control'));
        else if (dice < 0.06) did('largou a partida', () => game.pick('menu'));
      } else if (screen.id === 'flight') {
        if (dice < 0.0006) did('pausou', () => game.send({ type: 'back' }));
        else if (dice < 0.0008) did('trocou o controle', () => game.send({ type: 'control' }));
      } else if (screen.id === 'over') {
        if (dice < 0.02) did('recomeçou', () => game.send({ type: dice < 0.002 ? 'back' : 'confirm' }));
      } else if (dice < 0.01) did(`seguiu: ${screen.id}`, () => game.send({ type: 'confirm' }));

      game.frame((sim) => {
        asleep = asleep > 0 ? asleep - 1 : random() < doze ? Math.floor(random() * 120) : 0;
        if (random() < 0.02) sim.fire();
        if (asleep) sim.release();
        else fly(sim);
      });
    }
  }

  for (const [level, doze] of [['facil', 0.002], ['medio', 0.0004], ['dificil', 0.0003]] as const) {
    test(`${LEVELS[level].name}: com batidas, pausas, recomeços e a página recarregada, ninguém fica preso e a vitória chega`, () => {
      const seen: Record<string, number> = {};
      for (let seed = 1; seed <= 12; seed++) bumpy(level, seed, doze, seen);
      expect(Object.keys(seen).length).toBe(13);
      expect(Math.min(...Object.values(seen))).toBeGreaterThan(2);
    }, 60_000);
  }
});
