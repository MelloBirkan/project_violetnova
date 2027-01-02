import type { Mood } from '../flow/types';

export interface Line {
  readonly who: 'nova' | 'violet';
  readonly mood: Mood;
  /** O que acontece na cena enquanto a fala toca. É ação para ver, não para ouvir. */
  readonly action?: string;
  /** Só o que é dito, com as palavras da gravação. */
  readonly text: string;
}

/**
 * A conversa que abre a missão. As dez falas da NOVA-22 têm gravação, de `nova-1` a `nova-10`, nesta ordem: mudar
 * uma palavra aqui pede gravar de novo.
 */
export const DIALOGUE: readonly Line[] = [
  { who: 'nova', mood: 'normal', text: 'Sistemas online. Preparando missão de exploração do Sistema Solar. Cadete Violet, você está pronta para iniciar?' },
  { who: 'violet', mood: 'excited', action: 'Ajustando o capacete espacial', text: 'Miau!' },
  { who: 'nova', mood: 'happy', text: 'Excelente! Detectei seu entusiasmo nos sensores. Lembre-se que nossa missão é educacional: vamos explorar as diferenças gravitacionais entre os planetas e coletar dados científicos.' },
  { who: 'nova', mood: 'normal', text: 'A começar pela Terra, com gravidade padrão de 1\u00a0g.' },
  { who: 'violet', mood: 'curious', action: 'Olhando pela janela da nave com olhos arregalados', text: 'Miau miau...' },
  { who: 'nova', mood: 'happy', action: 'Tom divertido', text: 'Sim, eu sei que você preferiria começar por Júpiter, mas precisamos calibrar os controles no ambiente terrestre primeiro.' },
  { who: 'nova', mood: 'normal', text: 'Além disso, sua aptidão para navegação em alta gravidade ainda precisa de... aperfeiçoamento, digamos assim. Lembra do incidente no simulador?' },
  { who: 'violet', mood: 'warning', action: 'Cruza os braços e faz uma cara emburrada', text: 'Miaaau!' },
  { who: 'nova', mood: 'happy', action: 'Luzes piscando em padrão de riso', text: 'Entendo sua indignação, mas as regras de segurança da Academia Espacial Felina são claras.' },
  { who: 'nova', mood: 'alert', text: 'Agora prepare-se! Vamos iniciar a descida para a órbita terrestre. Use o propulsor para controlar a nave e desvie dos obstáculos.' },
  { who: 'nova', mood: 'curious', text: 'A cada módulo de dados que coletarmos, aprenderemos mais sobre nosso próprio planeta antes de seguir para os próximos.' },
  { who: 'nova', mood: 'normal', action: 'Painel de controle ilumina-se, mostrando os botões de comando', text: 'Controles ativados, sistemas de coleta prontos.' },
  { who: 'nova', mood: 'excited', action: 'Painel avisa: gravidade terrestre calibrada', text: 'Cadete Violet, a exploração espacial começa agora!' },
];
