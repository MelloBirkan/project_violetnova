import { type Control, LEVELS } from '../data/levels';
import { order, type World, type WorldId, worldOf } from '../data/worlds';
import type { Option, State } from '../flow/types';
import { ARCS, bars, fleet, heft, play, ring } from './art';
import { el, instant, watch } from './dom';
import { big, calm, type Ctx, mouse, Options, route, type ScreenOf, stage, type View, write } from './parts';

/** Como sair do lugar, conforme o modo de controle e o aparelho: toque ou teclado. */
const HINTS: Record<Control, readonly (readonly string[])[]> = {
  segurar: [['Segure para subir,', 'solte para descer'], ['Segure espaço para subir,', 'solte para descer']],
  toque: [['Toque para subir'], ['Aperte espaço para subir']],
};

const complete = ({ to, name }: World): string => `${name} ${to === 'à' ? 'completa' : 'completo'}`;

/** O voo e a saída do mundo: o mesmo painel, com a nave na mão da pessoa ou do piloto automático. */
export const flight = (ctx: Ctx, _screen: unknown, first: State): View<ScreenOf<'flight' | 'leaving'>> => {
  const world = worldOf(first.world);
  const points = el('b', 'pontos');
  points.setAttribute('role', 'img');
  const limit = el('span', 'meta');
  limit.setAttribute('aria-hidden', 'true');
  const ships = el('div', 'vidas');
  ships.setAttribute('role', 'img');
  const voice = el('div', 'vozes');
  const hint = el('p', 'instrucao');
  hint.id = 'instrucao';
  const wheel = ring();
  const arcs = wheel.querySelectorAll('path');
  const fire = instant('tiro', () => ctx.send({ type: 'fire' }), wheel, mouse ? el('kbd', '', 'W') : 'Atirar');
  fire.setAttribute('aria-label', 'Atirar');
  const halt = instant('canto', () => ctx.send({ type: 'back' }), bars());
  halt.setAttribute('aria-label', 'Pausar');
  const panel = el('div', 'painel', el('div', 'penumbra do-placar'), el('div', 'placar', points, limit, ships), voice, hint, fire, el('div', 'penumbra do-pe'), halt);
  const root = stage('voo', 'Voo', panel);

  let goal = 0;
  const target = watch<number>((n) => {
    // No voo sem fim não há meta: fica só a pontuação.
    goal = Number.isFinite(n) ? n : 0;
    limit.textContent = goal ? `de ${goal}` : '';
  });
  const score = watch<number>((n, before) => {
    write(points, String(n));
    points.setAttribute('aria-label', goal ? `${n} de ${goal} pontos` : `Pontos: ${n}`);
    if (before === undefined || n <= before) return;
    // O próprio número bate uma vez. É só escala, com a sombra junto: nada é medido nem montado de novo.
    if (!calm.matches) points.animate({ scale: [1, 1.13, 1], offset: [0, 0.27, 1], easing: 'ease-out' }, 220);
    ctx.say(goal ? `${n} de ${goal}.` : `${n}.`);
  });
  const slots = watch<number>((max) => ships.replaceChildren(...fleet(0, max)));
  // Uma vida só é alarme para quem já teve mais, e continua sendo no mundo seguinte. Há níveis que começam com uma.
  const started = LEVELS[first.save.level].lives;
  const lives = watch<number>((n, before) => {
    const max = ships.children.length;
    for (let i = 0; i < max; i++) {
      const { classList } = ships.children[i];
      classList.toggle('mudou', before !== undefined && i < n !== i < before);
      classList.toggle('vazia', i >= n);
    }
    ships.classList.toggle('ultima', n === 1 && Math.max(started, before ?? 0) > 1);
    const text = `${n} de ${max} ${max === 1 ? 'vida' : 'vidas'}`;
    ships.setAttribute('aria-label', text);
    if (before !== undefined) ctx.say(`${text}.`);
  });
  const weapon = watch<number>((n) => {
    fire.hidden = !n;
    arcs.forEach((arc, i) => arc.classList.toggle('gasto', i < ARCS - n));
  });
  const tip = watch<Control | null>((control) => {
    hint.hidden = !control;
    if (control) hint.replaceChildren(...HINTS[control][Number(mouse)].map((line) => el('span', '', line)));
  });
  const leave = watch<WorldId | null>((to) => {
    halt.hidden = !!to;
    if (!to) return;
    const next = worldOf(to);
    const name = big('h2', 'destino', next.name);
    name.style.fontWeight = String(heft(next));
    voice.replaceChildren(el('div', 'completo', el('p', '', `${complete(world)}, rumo ${next.to}`), name, route(order(world.id) + 0.5)));
    // Só um aperto novo adianta a saída: quem chegou à meta segurando o motor ainda vai soltar.
    const skip = instant('seguir', () => ctx.send({ type: 'confirm' }));
    skip.setAttribute('aria-label', 'Continuar');
    root.append(skip);
    skip.focus({ preventScroll: true });
    ctx.say(`${complete(world)}.`);
  });

  let pause: ReturnType<typeof paused> | null = null;
  const stop = watch<boolean>((on) => {
    panel.inert = on;
    if (on) return;
    pause?.root.remove();
    pause = null;
    document.getElementById('voar')!.focus({ preventScroll: true });
  });

  return {
    root,
    voice,
    update(screen, { save }, run) {
      const menu = screen.id === 'flight' ? screen.paused : null;
      const to = screen.id === 'leaving' ? screen.to : null;
      target(run.goal);
      score(run.score);
      slots(run.maxLives);
      lives(run.lives);
      weapon(to ? 0 : Math.min(ARCS, Math.ceil(run.weapon)));
      tip(run.waiting ? save.control : null);
      if (menu) {
        if (!pause) root.append((pause = paused(ctx, menu.options, world, worldOf(save.furthest))).root);
        pause.options.update(menu.options, menu.cursor);
      }
      stop(!!menu);
      leave(to);
    },
  };
};

/** A pausa entra por cima do voo, com o placar ainda à vista. Embaixo dele, onde a nave está e até onde a pessoa já foi. */
function paused(ctx: Ctx, list: readonly Option[], world: World, furthest: World) {
  const options = new Options(list, ctx);
  // Na hora em que o dedo encosta: o polegar do motor ainda pode estar na tela.
  const back = instant('canto volta', () => ctx.send({ type: 'back' }), play());
  back.setAttribute('aria-label', 'Voltar ao voo');
  const line = route(order(world.id));
  const place = el('header', 'topo lugar', el('h2', '', world.name), line, el('p', '', `Mundo mais distante: ${furthest.name}`));
  const root = el('div', 'tela pausada', place, el('div', 'base', options.root), back);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Pausa');
  // Com a letra grande numa tela baixa, as escolhas vêm primeiro: sai a linha da viagem e, se ainda faltar altura, o lugar.
  const spare = [line, place];
  new ResizeObserver(() => {
    for (const part of spare) part.hidden = false;
    for (const part of spare) part.hidden = root.scrollHeight > root.clientHeight + 1;
  }).observe(root);
  return { root, options };
}
