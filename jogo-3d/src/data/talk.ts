import type { Mood } from '../flow/types';
import type { Control } from './levels';
import type { World } from './worlds';

/** Uma fala da NOVA-22, pronta para o balão. */
export interface Talk {
  readonly mood: Mood;
  readonly text: string;
}

const talk = (mood: Mood, text: string): Talk => ({ mood, text });

/** Terra e Lua levam artigo, e a preposição muda com ele: "na Lua", mas "em Marte". */
export const at = ({ to, name }: World): string => `${to === 'à' ? 'na' : 'em'} ${name}`;
const of = ({ to, name }: World) => `${to === 'à' ? 'da' : 'de'} ${name}`;
const toward = ({ to, name }: World) => `para ${to === 'à' ? 'a ' : ''}${name}`;

/**
 * Tudo que a NOVA-22 diz durante o jogo, com as palavras e o humor do original. A fala que cita uma tecla muda
 * para quem joga no toque.
 */
export const TALK = {
  control: (control: Control) => talk('normal', `Modo de controle: ${control === 'segurar' ? 'Segurando' : 'Toque'}`),

  /** Na chegada a cada mundo. */
  travel: (world: World) => talk('excited', `Entrando na órbita ${of(world)}!`),
  /** Fora da Terra o número é arredondado. Nela, dizer só "100% da Terra" não ensinaria nada. */
  gravity: (world: World) =>
    talk('alert', `Gravidade ${at(world)}: ${world.id === 'terra' ? '100%. É com ela que vamos comparar as outras.' : `cerca de ${Math.round(world.factor * 100)}% da Terra`}`),
  /** De volta ao mesmo mundo depois do fim de jogo. */
  again: (world: World) => talk('normal', `Reabastecendo e retornando ${world.to} ${world.name}...`),

  /** Bateu e ainda tem vidas: quantas restam. Sem nenhuma, é `over`. */
  hit: (lives: number) => talk('alert', `Integridade do casco comprometida!${lives === 1 ? ' Última vida restante!' : lives === 2 ? ' Duas vidas restantes!' : ''}`),
  /** O escudo da batida acabou: a nave volta a poder bater. */
  shield: talk('normal', 'Sistemas de escudo restaurados'),
  over: talk('alert', 'Dano crítico! Fim de jogo!'),

  life: talk('excited', 'Vida extra adquirida!'),
  full: talk('normal', 'Já está com o máximo de vidas!'),
  weapon: (touch: boolean) => talk('excited', `Sistemas defensivos ativados! ${touch ? 'Toque no botão de atirar.' : 'Pressione W para usar.'}`),
  unarmed: talk('normal', 'Sistemas defensivos offline'),
  blast: talk('alert', 'Obstáculo destruído!'),

  /** O módulo de dados rende uma curiosidade do mundo, de facts.ts. */
  fact: (fact: string) => talk('curious', fact),

  /** Os pontos do mundo chegaram: a nave segue sozinha para o próximo. */
  goal: (next: World) => talk('excited', `Navegação automática engajada! Indo ${toward(next)}!`),
  victory: talk('excited', 'Parabéns! Missão completa! Sistema Solar explorado!'),
};
