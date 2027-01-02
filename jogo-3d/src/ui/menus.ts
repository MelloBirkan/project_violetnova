import { COPYRIGHT, CREDITS } from '../data/credits';
import { LEVELS } from '../data/levels';
import { SONGS } from '../data/songs';
import { order, type WorldId, WORLDS, worldOf } from '../data/worlds';
import { fleet, playing } from './art';
import { el, watch } from './dom';
import { aim, back, big, gap, glue, List, mouse, onward, type Open, Options, route, stage } from './parts';

const logo = () => big('h1', 'titulo', 'VioletNova');

export const opening: Open<'opening'> = (ctx) => {
  const main = onward(ctx, aim(mouse ? 'Aperte espaço para jogar' : 'Toque para jogar'));
  return { root: stage('abertura', 'Abertura', el('header', 'topo', logo()), el('div', 'base', main)), main };
};

export const menu: Open<'menu'> = (ctx, { options }, { world }) => {
  const choices = new Options(options, (index) => ctx.send({ type: 'choose', index }));
  const voice = el('div', 'vozes');
  const keys = mouse ? el('p', 'teclas', glue('Setas para navegar, espaço para selecionar. Em voo, espaço impulsiona e W usa a arma. C troca o modo de controle.')) : '';
  return {
    root: stage('menu', 'Menu', el('header', 'topo', logo(), route(order(world))), voice, el('div', 'base', choices.root, keys)),
    voice,
    update: (screen) => choices.update(screen.options, screen.cursor),
  };
};

export const level: Open<'level'> = (ctx, _screen, { save }) => {
  const levels = Object.values(LEVELS);
  const rows = levels.map((l) => {
    const ships = el('span', 'vidas', ...fleet(l.lives, l.maxLives));
    const facts = l.lines.flatMap((line) => [' ', el('span', '', glue(`${line}.`))]);
    return [aim(l.name, ships), ' ', el('span', 'detalhe', el('em', '', `${l.tagline}.`), ...facts)];
  });
  const choices = new List('niveis', rows, (index) => ctx.send({ type: 'choose', index }));
  choices.items[levels.findIndex((l) => l.id === save.level)].setAttribute('aria-current', 'true');
  return {
    root: stage('nivel', 'Dificuldade', el('header', 'topo', big('h2', 'titulo', 'Dificuldade')), el('div', 'base', choices.root, back(ctx))),
    update: (screen) => choices.move(screen.cursor),
  };
};

export const music: Open<'music'> = (ctx, { unlocked }) => {
  // As barras ficam na faixa que toca: tocar nela de novo é parar.
  const rows = unlocked.map((id) => [aim(worldOf(id).name, gap(), el('span', 'valor', SONGS[id].title), playing())]);
  const tracks = new List('faixas', rows, (index) => ctx.send({ type: 'choose', index }));
  const now = el('p');
  const song = watch<WorldId | null>((id) => {
    now.textContent = id ? `Tocando agora: ${SONGS[id].title}` : 'Nenhuma música tocando';
    unlocked.forEach((world, i) => tracks.items[i].setAttribute('aria-pressed', String(world === id)));
  });
  const more = unlocked.length < WORLDS.length ? el('p', 'mais', 'Explore o Sistema Solar para desbloquear mais faixas!') : '';
  // Deitado, a lista tem duas colunas, e a saída ocupa o que sobrou da segunda.
  tracks.root.append(el('li', 'saida', more, back(ctx)));
  return {
    root: stage('musica', 'Player de Música', el('header', 'topo', big('h2', 'titulo', 'Músicas'), now), el('div', 'base', tracks.root)),
    update(screen) {
      tracks.move(screen.cursor);
      song(screen.playing);
    },
  };
};

export const credits: Open<'credits'> = (ctx) => {
  const main = back(ctx);
  const people = CREDITS.map(({ role, names }) => el('div', '', el('dt', '', role), ...names.map((name) => el('dd', '', name))));
  // De quem são os mapas e a letra. Abre em outra aba: ninguém sai do jogo para ler.
  const licenses = Object.assign(el('a', 'voltar', 'Licenças'), { href: 'licencas.txt', target: '_blank', rel: 'noopener' });
  licenses.setAttribute('aria-label', 'Licenças, em outra aba');
  const foot = el('div', 'pe', el('p', 'direitos', COPYRIGHT), main, licenses);
  return { root: stage('creditos', 'Créditos', el('header', 'topo', big('h2', 'titulo', 'Créditos')), el('div', 'base', el('dl', '', ...people), foot)), main };
};
