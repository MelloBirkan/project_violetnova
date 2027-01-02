import { order, worldOf } from '../data/worlds';
import { el } from './dom';
import { aim, big, item, list, type Open, route, stage } from './parts';

export const over: Open<'over'> = (ctx, { score, best, isNew, retry }, { save }) => {
  const main = item(() => ctx.send({ type: 'confirm' }), aim(retry ? 'Continuar a missão' : 'Nova missão desde a Terra'));
  const leave = item(() => ctx.send({ type: 'back' }), aim('Menu'));
  const points = `${score === 1 ? 'ponto' : 'pontos'}${isNew ? ', novo recorde' : best ? `, recorde ${best}` : ''}`;
  // O número não sai do lugar em que estava no voo. Os pontos ficam onde estava a meta; a missão, onde estavam as vidas.
  const board = el('div', 'placar', el('h2', '', 'Missão fracassada'), big('b', 'pontos', String(score)), el('p', 'recorde', points));
  ctx.say(`Missão fracassada. ${score} ${points}.`);
  return {
    root: stage('fim', 'Fim de jogo',
      el('header', 'topo', board, route(order(save.furthest)), el('p', '', `Mundo mais distante: ${worldOf(save.furthest).name}`)),
      el('div', 'base', list('opcoes', main, leave))),
    main,
  };
};
