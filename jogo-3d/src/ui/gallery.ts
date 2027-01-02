import { DIALOGUE } from '../data/dialogue';
import { FACTS } from '../data/facts';
import { LEVELS } from '../data/levels';
import { at, TALK, type Talk } from '../data/talk';
import { order, type WorldId, WORLDS, worldOf } from '../data/worlds';
import type { Mood, Option, Run, Screen, State } from '../flow/types';
import type { App } from '../app';
import { mouse } from './parts';
import { Ui } from './ui';

/** Só no desenvolvimento: qualquer tela sem jogar até ela. Os nomes são as chaves de `CASES`. */
function sample(name: string, query: URLSearchParams): { state: State; panel: Run; pause: Option[] } {
  const world = (query.get('mundo') ?? 'marte') as WorldId;
  const next = WORLDS[(order(world) + 1) % WORLDS.length];
  const menu: Option[] = [
    { id: 'play', label: world === 'terra' ? 'Jogar' : `Continuar ${at(worldOf(world))}` },
    { id: 'restart', label: 'Nova missão' },
    { id: 'level', label: 'Dificuldade', value: LEVELS.facil.name },
    { id: 'music', label: 'Player de Música' },
    { id: 'dialogue', label: 'Diálogo' },
    { id: 'credits', label: 'Créditos' },
    { id: 'quit', label: 'Sair' },
  ];
  const volumes = { musica: 0.8, efeitos: 0.45, vozes: 0 };
  const pause: Option[] = [
    { id: 'resume', label: 'Continuar' },
    { id: 'control', label: 'Modo de controle', value: 'Segurar' },
    { id: 'musica', label: 'Música', get level() { return volumes.musica; } },
    { id: 'efeitos', label: 'Efeitos', get level() { return volumes.efeitos; } },
    { id: 'vozes', label: 'Vozes', get level() { return volumes.vozes; } },
    { id: 'menu', label: 'Voltar ao menu' },
  ];
  const flight: Screen = { id: 'flight', paused: null };
  const travel = (more: object): Screen => ({ id: 'travel', to: world, time: 1, ready: true, again: false, ...more });
  const over = (more: object): Screen => ({ id: 'over', score: 4, best: 12, isNew: false, retry: true, ...more });
  const line = Number(query.get('fala') ?? 2) % DIALOGUE.length;
  const cut = (text: string) => Math.min(text.length, Number(query.get('letras') ?? text.length));
  const nova = ({ text, mood }: Talk): State['nova'] => ({ id: 1, text, mood, typed: cut(text) });
  const facts = FACTS[world].facts;
  const fact = TALK.fact(query.get('texto') ?? facts[Number(query.get('fato') ?? 0) % facts.length]);
  const talk = nova({ ...fact, mood: (query.get('humor') ?? fact.mood) as Mood });

  const CASES: Record<string, [Screen, Partial<Run>?, State['nova']?]> = {
    abertura: [{ id: 'opening' }],
    menu: [{ id: 'menu', cursor: 0, options: menu }],
    controle: [{ id: 'menu', cursor: 0, options: menu }, {}, nova(TALK.control('toque'))],
    dificuldade: [{ id: 'level', cursor: 0 }],
    musica: [{ id: 'music', cursor: 1, unlocked: WORLDS.slice(0, Number(query.get('faixas') ?? 9)).map((w) => w.id), playing: 'mercurio' }],
    creditos: [{ id: 'credits' }],
    conversa: [{ id: 'dialogue', line, typed: cut(DIALOGUE[line].text) }],
    voo: [flight],
    espera: [flight, { waiting: true, score: 0 }, nova(TALK.gravity(worldOf(world)))],
    nova: [flight, {}, talk],
    arma: [flight, { weapon: 6.4, score: worldOf(world).goal - 1 }, nova(TALK.weapon(!mouse))],
    batida: [flight, { shield: 1 }, nova(TALK.hit(2))],
    ultima: [flight, { lives: 1, shield: 1 }, nova(TALK.hit(1))],
    livre: [flight, { goal: Infinity, score: 27, lives: 1, maxLives: 1 }],
    pausa: [{ id: 'flight', paused: { cursor: 0, options: pause } }, {}, talk],
    saida: [{ id: 'leaving', to: next.id, time: 2 }, { score: worldOf(world).goal }, nova(TALK.goal(next))],
    viagem: [travel({}), {}, nova(TALK.travel(worldOf(world)))],
    legenda: [travel({ time: 4 }), {}, nova(TALK.travel(worldOf(world)))],
    demora: [travel({ ready: false, time: 10 })],
    volta: [travel({ again: true }), {}, nova(TALK.again(worldOf(world)))],
    fim: [over({}), {}, nova(TALK.over)],
    recorde: [over({ score: 12, isNew: true, retry: false })],
    vitoria: [{ id: 'victory', time: 2 }, {}, nova(TALK.victory)],
  };
  const [screen, run, message] = CASES[name] ?? CASES.menu;
  const level = (query.get('nivel') ?? 'facil') as keyof typeof LEVELS;
  const state: State = {
    screen,
    world,
    nova: message ?? null,
    save: { level, control: query.has('toque') ? 'toque' : 'segurar', last: world, furthest: 'saturno', best: { [world]: 12 }, met: true, volumes },
  };
  const panel: Run = { score: 4, goal: worldOf(world).goal, lives: 2, maxLives: LEVELS[level].maxLives, shield: 0, weapon: 0, waiting: false, ...run };
  return { state, panel, pause };
}

/**
 * O jogo inteiro já numa tela, com a cena 3D atrás: `?cena=viagem&mundo=marte`, `?cena=conversa&fala=4`.
 * As que mostram o voo (voo, pausa, saida, fim) precisam do `&mundo=`.
 */
export function enter(app: App, query: URLSearchParams): void {
  const { screen, world } = sample(query.get('cena')!, query).state;
  if (screen.id === 'travel') app.flow.mission(world);
  else Object.assign(app.flow.state, { screen, world });
}

/**
 * Só a tela, sem o jogo: `?tela=fim&mundo=marte&fundo=/foto.jpg`.
 * `&letras=` corta a fala em tantas letras e `&parado` desenha um quadro só.
 */
export function show(query: URLSearchParams): void {
  const { state, panel, pause } = sample(query.get('tela')!, query);
  const { screen } = state;
  if (query.has('fundo')) document.getElementById('tela')!.style.background = `center / cover url(${query.get('fundo')})`;
  const ui = new Ui((action) => {
    console.log('pedido', JSON.stringify(action));
    // Só o cursor e os volumes andam: o bastante para sentir as listas.
    const list = screen.id === 'flight' ? screen.paused : 'cursor' in screen ? screen : null;
    if (list && action.type === 'choose') list.cursor = action.index;
    if (action.type === 'volume') Object.assign(state.save.volumes, { [action.channel]: Math.max(0, Math.min(1, action.value)) });
    const items = document.querySelectorAll('.item').length;
    if (list && action.type === 'down') list.cursor = (list.cursor + 1) % items;
    if (list && action.type === 'up') list.cursor = (list.cursor + items - 1) % items;
    if (action.type === 'back' && screen.id === 'flight') screen.paused = screen.paused ? null : { cursor: 0, options: pause };
  });
  ui.muted = query.has('mudo');
  Object.assign(window, { ui, estado: state, painel: panel });
  document.documentElement.classList.add('pronto');
  const draw = () => {
    ui.update(state, panel);
    if (!query.has('parado')) requestAnimationFrame(draw);
  };
  draw();
}
