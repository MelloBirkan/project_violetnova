import { Sound } from './audio/sound';
import { CFG } from './config';
import { Cues } from './cues';
import { LEVELS } from './data/levels';
import { type WorldId, worldOf } from './data/worlds';
import { type Crew, Flight } from './flight';
import { Flow } from './flow/flow';
import type { Action, FlowEvent, Run, Save } from './flow/types';
import type { Throttle } from './input';
import { hold } from './pace';
import { AutoQuality } from './quality';
import { CameraRig } from './render/camera';
import { Items } from './render/items';
import { Ship } from './render/ship';
import { Shots } from './render/shots';
import { Stage } from './render/stage';
import type { Tier } from './render/types';
import { Scenes } from './scenes/scenes';
import { Aim } from './ui/aim';
import { mouse } from './ui/parts';
import { crash, Ui } from './ui/ui';
import { Worlds } from './worlds/worlds';

export interface AppOptions {
  tier: Tier;
  autoQuality: boolean;
  save: Save;
  /** Guarda o progresso no aparelho. */
  keep(save: Save): void;
  /** Para testes: quem joga é o piloto, com a semente dada, e a partida não tem fim. */
  bot: boolean;
  seed?: number;
  endless: boolean;
}

/** Sem rede, tenta trazer o mundo de novo depois destes segundos. */
const RETRY = 3;
/** Depois de tantos quadros seguidos com erro, o jogo não volta mais sozinho. */
const BROKEN = 30;
/** O painel antes da primeira partida. */
const IDLE: Run = { score: 0, goal: 0, lives: 0, maxLives: 0, shield: 0, weapon: 0, waiting: false };

/** Onde tudo se encontra: o fluxo decide, o voo simula, as telas e as cenas mostram, o som acompanha. */
export class App implements Throttle {
  readonly flow: Flow;
  readonly stage: Stage;
  readonly quality: AutoQuality;
  readonly sound: Sound;
  flight?: Flight;
  private readonly ui: Ui;
  private readonly cues: Cues;
  private readonly crew: Crew;
  private readonly scenes: Scenes;
  private readonly worlds: Worlds;
  private last = 0;
  /** A nave parou na pausa. Quem sai por ela deixa o voo parado, mesmo que a cena do menu demore a chegar. */
  private stopped = false;
  /** O quadro do voo parado já está na tela. */
  private still = false;
  /** Uma cena cobre o voo. */
  private covered = false;
  /** Mudam a cada pedido: uma resposta que chega atrasada não vale. */
  private voices = 0;
  private trips = 0;
  /** Um teste pediu um mundo com a nave na tela: aí ninguém espera. */
  private jumping = false;
  /** Quadros seguidos que falharam. */
  private broken = 0;

  constructor(canvas: HTMLCanvasElement, private readonly options: AppOptions) {
    const { tier, save, autoQuality } = options;
    const sound = (this.sound = new Sound(save.volumes));
    this.cues = new Cues(sound);
    const stage = (this.stage = new Stage(canvas, tier));
    const rig = new CameraRig(stage.camera);
    const ship = new Ship(tier);
    const [aim, items, shots] = [new Aim(stage), new Items(tier, ship), new Shots(tier, ship)];
    this.crew = { stage, rig, sound, aim, ship, items, shots };
    stage.scene.add(ship.root, items.root, shots.root);
    canvas.after(aim.root);
    this.worlds = new Worlds(stage);
    this.scenes = new Scenes(stage, ship, tier);
    this.quality = new AutoQuality(stage, autoQuality);
    this.flow = new Flow(save, Math.random, () => !mouse, () => sound.muted);
    this.ui = new Ui((action) => this.ask(action));
    this.ui.muted = sound.muted;

    stage.onResize = (aspect) => {
      rig.frame(aspect);
      // Na pausa, a câmera ainda tem que ir para o lugar que a tela nova pede.
      this.still = false;
    };
    stage.resize();
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const calm = () => (rig.calm = motion.matches);
    motion.addEventListener('change', calm);
    calm();

    // Quem sai no meio do voo, ou vira o celular, encontra a pausa quando volta.
    const leave = () => this.flying && this.flow.send({ type: 'back' });
    window.addEventListener('blur', leave);
    document.addEventListener('visibilitychange', () => document.hidden && leave());
    matchMedia('(orientation: portrait)').addEventListener('change', leave);
    for (const touch of ['pointerdown', 'keydown']) window.addEventListener(touch, () => this.scenes.wake(), true);
    canvas.addEventListener('webglcontextlost', leave);
    canvas.addEventListener('webglcontextrestored', () => (this.still = false));
  }

  /** Baixa e compila o que não depende do mundo. O da próxima partida vem depois, com a abertura já na tela. */
  async load(): Promise<void> {
    const { stage, scenes, sound, crew } = this;
    void sound.load();
    await Promise.all([scenes.load(), crew.ship.load(), crew.items.load()]);
    await stage.compile();
    this.step(0);
    stage.ready = true;
    void this.bring(this.flow.state.world);
  }

  run(): void {
    const { quality, scenes, stage } = this;
    /** Tempo que passou desde o último desenho. */
    let owed = 0;
    stage.renderer.setAnimationLoop((now) => {
      const real = Math.min(now / 1000 - this.last, 1);
      this.last = now / 1000;
      quality.watch(real);
      // Atrás da cabine ainda não é voo: a conta do mundo anterior não pode fechar no novo.
      if (this.inFlight && !this.covered) quality.sample(real);
      owed += real;
      // A folga é porque a tela não bate certinho: dois quadros dela podem dar um pouco menos que 1/30.
      if (owed < scenes.pace - 0.004 && !stage.rehearsing) return;
      const spent = Math.min(owed, CFG.maxFrame);
      owed = 0;
      try {
        this.step(spent);
        this.broken = 0;
      } catch (error) {
        console.error(error);
        if (++this.broken === BROKEN) this.stop(error);
      }
    });
  }

  /** O jogo não consegue mais desenhar: melhor oferecer outra tentativa do que uma tela morta. O progresso está guardado. */
  private stop(error: unknown): void {
    this.stage.renderer.setAnimationLoop(null);
    this.flight?.hum(false);
    this.sound.hush();
    this.sound.song(null, false);
    crash(error);
  }

  /** Um quadro inteiro. Os testes chamam direto, com o tempo controlado. */
  step(real: number): void {
    const { flow, scenes, stage, ui } = this;
    flow.tick(real);
    this.obey();
    // Lido só agora: o pedido atendido acima pode ter trocado de voo.
    const { flight, flow: { state } } = this;
    const { run } = flight ?? {};
    const covered = scenes.update(state, real, run && run.goal - run.score);
    hold(scenes.busy && !this.jumping);
    // A cena acaba de sair, e a cortina ainda está fechada.
    if (this.covered && !covered) this.quality.enter();
    this.covered = covered;
    if (state.screen.id === 'flight') this.stopped = !!state.screen.paused;
    // Quem desiste da viagem antes de a cabine carregar ainda tem o voo atrás do menu: ele para.
    else if (state.screen.id === 'menu') this.stopped = true;
    const still = !covered && this.stopped;
    if (!covered && !(still && this.still)) flight!.advance(still ? 0 : real);
    // Na pausa, um quadro basta: o resto seria só gastar bateria. Atrás do vídeo da conversa, nenhum.
    if (!(still && this.still && !stage.rehearsing) && !scenes.flat) stage.render();
    this.still = still;
    flight?.hum(!covered && !still);
    this.obey();
    this.cues.listen(state);
    ui.update(state, flight?.run ?? IDLE);
  }

  /** Direto para o voo num mundo, sem menu nem viagem. Só para testes. */
  async jump(world: WorldId): Promise<void> {
    // Quem estava a caminho desde a abertura não vem mais: se falhasse e insistisse, tomaria o lugar deste.
    this.trips++;
    this.jumping = true;
    hold(false);
    await this.worlds.prepare(world);
    this.jumping = false;
    this.scenes.settled = true;
    this.flow.mission(world);
    this.flow.loaded(world);
    this.flow.tick(1);
    this.flow.send({ type: 'confirm' });
    this.step(0);
  }

  get holding(): boolean {
    return !!this.sim?.holding;
  }

  get flying(): boolean {
    return this.inFlight && this.sim!.phase === 'playing';
  }

  press(): void {
    // O sistema pode ter tirado a tela do jogo sem devolver ainda: voar agora seria às cegas.
    if (!this.inFlight || this.stage.renderer.getContext().isContextLost()) return;
    this.sim!.press();
  }

  release(): void {
    this.sim?.release();
  }

  private get sim() {
    return this.flight?.sim;
  }

  private get inFlight(): boolean {
    const { screen } = this.flow.state;
    return screen.id === 'flight' && !screen.paused;
  }

  /** Um pedido da pessoa, por qualquer tecla ou botão da interface. */
  private ask(action: Action): void {
    if (action.type === 'fire') return this.sim?.fire();
    const { flow, cues } = this;
    const before = JSON.stringify(flow.state.screen);
    flow.send(action);
    this.obey();
    if (JSON.stringify(flow.state.screen) !== before) cues.asked(action);
  }

  /** Faz o que o fluxo pediu. */
  private obey(): void {
    for (const event of this.flow.events.splice(0)) this.handle(event);
  }

  private handle(event: FlowEvent): void {
    const { flow, sound, options } = this;
    switch (event.type) {
      case 'preload':
        void this.bring(event.world);
        break;
      case 'launch': {
        const { level, control } = flow.state.save;
        const { seed = (Math.random() * 2 ** 31) | 0, endless, bot } = options;
        const setup = { world: worldOf(event.world), level: LEVELS[level], control, seed, lives: event.lives, endless };
        this.flight = new Flight(this.crew, this.worlds.enter(event.world), setup, (e) => flow.sim(e), bot);
        break;
      }
      case 'song': {
        const { id } = flow.state.screen;
        sound.song(event.world, id === 'menu' || id === 'music');
        break;
      }
      case 'voice': {
        const turn = ++this.voices;
        this.ui.speaking = event.voice !== 'miau';
        void sound.voice(event.voice).then((heard) => {
          if (turn !== this.voices) return;
          this.ui.speaking = false;
          if (heard) flow.spoken();
        });
        break;
      }
      case 'hush':
        this.voices++;
        this.ui.speaking = false;
        sound.hush();
        break;
      case 'control':
        this.sim?.setControl(event.control);
        break;
      case 'sound':
        this.ui.muted = sound.toggle();
        break;
      case 'volume':
        sound.adjust(flow.state.save.volumes, event.channel);
        break;
      case 'save':
        options.keep(event.save);
    }
  }

  /** Deixa um mundo pronto em segundo plano. Sem rede, insiste até chegar ou até outro ser pedido. */
  private async bring(world: WorldId): Promise<void> {
    const trip = ++this.trips;
    this.scenes.settled = false;
    while (trip === this.trips) {
      try {
        await this.worlds.prepare(world);
        // Pedido de novo depois de abandonado, este mundo vem outra vez, e quem avisa é o pedido novo.
        if (trip !== this.trips) return;
        this.scenes.settled = true;
        return this.flow.loaded(world);
      } catch {
        await new Promise((next) => setTimeout(next, RETRY * 1000));
      }
    }
  }
}
