import { DIALOGUE } from '../data/dialogue';
import { FACTS } from '../data/facts';
import { order, WORLDS, worldOf } from '../data/worlds';
import { cat, face, heft } from './art';
import { button, el, watch } from './dom';
import { Speech } from './nova';
import { aim, back, big, glue, gravity, NEXT_HINT, onward, type Open, route, stage } from './parts';

export const dialogue: Open<'dialogue'> = (ctx) => {
  const speech = new Speech();
  const name = el('h2', 'quem');
  const main = onward(ctx, NEXT_HINT);
  const skip = button('pular', () => ctx.send({ type: 'back' }), 'Pular');
  const base = el('div', 'base', speech.face, name, speech.words, main);
  const line = watch<number>((n) => {
    const { who, text, mood, action } = DIALOGUE[n];
    const nova = who === 'nova';
    base.classList.toggle('primeira', n === 0);
    const speaker = nova ? 'NOVA-22' : 'Violet';
    name.replaceChildren(speaker, ' ', el('span', 'valor', glue(action ?? '')));
    speech.set(nova ? face(mood) : cat(), text);
    ctx.say(`${speaker}${action ? `, ${action[0].toLowerCase()}${action.slice(1)}` : ''}: ${text}`);
  });
  // A dica ensina uma vez só: a partir da segunda fala, a pessoa já sabe.
  const learn = watch<boolean>((on) => base.classList.toggle('ensina', on));
  return {
    root: stage('dialogo', 'Conversa', base, skip),
    main,
    update({ line: n, typed }) {
      line(n);
      speech.type(typed, ctx.speaking);
      learn(n === 0 && typed === DIALOGUE[0].text.length);
    },
  };
};

/** Da viagem, em segundos: até quando o nome do mundo fica no visor, quanto a legenda espera sem voz... */
const [NAME, SILENT] = [2, 9];
/** ...e desde quando o fluxo aceita seguir em frente e, se o mundo não chega, voltar ao menu. */
const [SKIP, STUCK] = [1, 3];

/** O texto mora no visor da cabine, um passo por vez: o nome do mundo e, depois, o que a voz diz. */
export const travel: Open<'travel'> = (ctx, { to, again }) => {
  const world = worldOf(to);
  const name = big('h2', 'destino', world.name);
  name.style.fontWeight = String(heft(world));
  const danger = world.danger ? el('strong', 'perigo', 'Perigo!') : '';
  const facts = el('p', 'fatos', again || to === 'terra' ? '' : gravity(to));
  const leave = back(ctx, 'Menu');
  leave.setAttribute('aria-label', 'Voltar ao menu');
  const visor = el('div', 'visor', el('div', 'chegada', el('div', 'nome', name, danger), route(order(to)), facts), el('p', 'legenda', glue(FACTS[to].arrival)));
  const main = onward(ctx);
  if (!again) ctx.say(`${FACTS[to].arrival}${world.danger ? ' Perigo!' : ''}`);

  // A volta curta não tem voz para esperar, e quem tocou na tela também não quer esperar por ela.
  let hurry = again;
  let heard = false;
  main.addEventListener('click', () => (hurry = true));
  const caption = watch<boolean>((on) => visor.classList.toggle('com-legenda', on));
  const loading = watch<boolean>((on) => {
    if (!on) return;
    const text = `Carregando ${world.name}…`;
    facts.replaceChildren(text, leave);
    ctx.say(text);
  });
  const stuck = watch<boolean>((on) => (leave.hidden = !on));
  return {
    root: stage('viagem', 'Viagem', visor, main),
    main,
    update({ ready, time }) {
      // Uma voz que nem chega a tocar acaba antes do primeiro segundo.
      heard ||= ctx.speaking && time > SKIP;
      const late = !ready && time > SKIP && (hurry || (heard ? !ctx.speaking : time > SILENT));
      caption(!late && !again && time > NAME);
      loading(late);
      stuck(late && time > STUCK);
    },
  };
};

export const victory: Open<'victory'> = (ctx) => {
  const main = onward(ctx, aim(NEXT_HINT));
  const names = WORLDS.flatMap((world, i) => {
    const name = el('b', '', world.name);
    name.style.fontWeight = String(heft(world));
    return [name, i % 3 === 2 ? '\n' : ' '];
  });
  const title = el('h2', '', 'Parabéns! Sistema Solar explorado!');
  return { root: stage('vitoria', 'Vitória', el('header', 'topo', title, el('p', 'mundos', ...names)), el('div', 'base', main)), main };
};
