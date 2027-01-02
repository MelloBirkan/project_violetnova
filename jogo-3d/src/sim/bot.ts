import { INSIDE, TAPS } from './gates';
import type { Sim } from './sim';

/** Joga sozinho, com os mesmos comandos de uma pessoa: para testes e fotos. */
export function fly(sim: Sim): void {
  if (!wantsThrust(sim)) sim.release();
  else if (!sim.holding) sim.press();
}

/** O motor ajuda agora? Compara a velocidade da nave com a que a leva à altura certa. */
export function wantsThrust(sim: Sim): boolean {
  const { phase, y, v, holding, physics } = sim;
  if (phase !== 'playing') return phase === 'ready';
  const { gravity, kick, push } = physics;
  const taps = sim.control === 'toque' && !sim.auto;
  const { aim, next, time } = route(sim);
  // Com pouca gravidade a nave demora a descer: não sobe mais se assim perder o próximo vão.
  if (y + (v + (holding ? 0 : kick)) * time - (gravity * time * time) / 2 > next.y + 1) return false;
  const miss = aim - y - v * 0.05;
  const brake = (taps ? kick * TAPS : push) - gravity;
  const want = miss > 0 ? 0.8 * Math.sqrt(2 * gravity * miss) : -0.6 * Math.sqrt(-2 * brake * miss);
  // Ligar o motor custa pelo menos o tranco: só vale a pena com essa folga.
  return v + (holding ? 0 : 0.5 * (kick + (taps ? 0 : push * 0.075))) < want;
}

/** O próximo vão em que a nave vai entrar, em quanto tempo, e a altura a buscar até lá. */
function route({ auto, z, speed, gates, items }: Sim) {
  const i = gates.findIndex((g) => !g.passed);
  // O vão em que a nave está, se está em algum.
  const here = z > gates[i].z - INSIDE ? gates[i] : undefined;
  const next = here ? gates[i + 1] : gates[i];
  const time = (next.z - INSIDE - z) / Math.max(1, speed);
  let aim = next.y;
  const item = auto ? undefined : items.find((x) => !x.taken && x.z > z && x.z < next.z);
  // Encostar no colecionável já basta.
  if (item) aim = toward(item.y, aim, 0.8);
  // Dentro de um vão, só se inclina para o que vem depois, sem sair dele.
  if (here) aim = toward(here.y, aim, 1);
  return { aim, next, time };
}

/** De `from` na direção de `to`, no máximo `most` metros. */
const toward = (from: number, to: number, most: number) => from + Math.max(-most, Math.min(most, to - from));
