import './ui/style.css';
import { WORLDS } from './config';
import { Game } from './game';
import { guessTier } from './quality';
import { modelUrl } from './render/ship';

const query = new URLSearchParams(location.search);
const canvas = document.getElementById('tela') as HTMLCanvasElement;
const button = document.getElementById('voar') as HTMLButtonElement;

const tier = guessTier();
// Os modelos começam a baixar já, enquanto o cenário é montado.
for (const name of ['nave', 'violet']) {
  const link = Object.assign(document.createElement('link'), { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href: modelUrl(name, tier) });
  document.head.append(link);
}
// Um quadro de folga, para os pedidos saírem e o aviso de espera aparecer.
await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

let world = WORLDS[query.get('mundo') ?? 'lua'] ?? WORLDS.lua;
// Para sentir outra força do motor; 1 é a do original. O recorde fica separado.
const thrust = Number(query.get('forca'));
if (thrust > 0) world = { ...world, id: `${world.id}-${thrust}`, thrust };

const game = new Game(canvas, {
  world,
  tier,
  autoQuality: !query.has('q'),
  bot: query.has('piloto'),
  seed: query.has('semente') ? Number(query.get('semente')) : undefined,
});

// O que está apertado agora. O motor só desliga quando tudo foi solto.
const down = new Set<number | string>();
const press = (source: number | string) => {
  // Com o motor desligado, um dedo esquecido na tela não conta: vale o que acabou de apertar.
  if (!game.sim.holding) down.clear();
  down.add(source);
  if (down.size > 1) return;
  game.unlockSound();
  game.press();
};
const release = (source: number | string) => {
  if (down.delete(source) && !down.size) game.release();
};

button.addEventListener('pointerdown', (e) => {
  if (!(e.buttons & 1)) return;
  e.preventDefault();
  button.focus({ preventScroll: true });
  // O dedo ou o mouse pode sair do botão sem soltar: o fim do gesto chega aqui mesmo assim.
  button.setPointerCapture(e.pointerId);
  press(e.pointerId);
});
// Com dois botões do mouse apertados, o navegador só avisa do botão esquerdo por aqui.
button.addEventListener('pointermove', (e) => {
  if (e.button === 0) (e.buttons & 1 ? press : release)(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, (e) => release(e.pointerId));
button.addEventListener('pointerup', () => game.unlockSound());
// Segurar o dedo não pode abrir a lupa do iPhone nem o menu do Android.
button.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
button.addEventListener('contextmenu', (e) => e.preventDefault());
// Leitores de tela e controles assistivos mandam só o clique, sem dizer quando a pessoa solta.
button.addEventListener('click', (e) => {
  if (e.detail > 0) return;
  press('clique');
  setTimeout(() => release('clique'), 150);
});

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp') {
    e.preventDefault();
    if (!e.repeat) press(e.code);
  } else if (e.code === 'KeyM' && !e.repeat) game.toggleSound();
});
window.addEventListener('keyup', (e) => release(e.code));
button.addEventListener('keyup', (e) => e.preventDefault());
// Fora da janela, o aviso de que a pessoa soltou se perde.
window.addEventListener('blur', () => down.clear());
document.addEventListener('visibilitychange', () => document.hidden && down.clear());

await game.load();
document.documentElement.classList.add('pronto');
// Os testes automáticos controlam o tempo por aqui, com ?parado.
Object.assign(window, { jogo: game });
if (!query.has('parado')) game.run();
