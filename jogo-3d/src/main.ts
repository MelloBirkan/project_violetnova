import './ui/style.css';
import { App } from './app';
import { LEVELS, type LevelId } from './data/levels';
import { WORLDS } from './data/worlds';
import { loadSave, storeSave } from './flow/save';
import type { Save } from './flow/types';
import { listen } from './input';
import { guessTier } from './quality';
import { loadRecord, saveRecord } from './record';
import { modelUrl } from './render/ship';

const query = new URLSearchParams(location.search);
// Galeria das telas, só no desenvolvimento: o jogo nem começa.
if (import.meta.env.DEV && query.has('tela')) {
  (await import('./ui/gallery')).show(query);
  await new Promise(() => {});
}

const tier = guessTier();
// A nave começa a baixar já, enquanto o resto é montado.
document.head.append(Object.assign(document.createElement('link'), { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href: modelUrl('nave', tier) }));
// Um quadro de folga, para os pedidos saírem e o aviso de espera aparecer.
await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));

/**
 * Endereços de teste, que abrem direto no voo e não mexem no progresso guardado:
 * ?mundo=marte &nivel=medio &controle=toque &piloto &semente=7 &livre (sem fim, com recorde próprio) &parado (o tempo só anda por `jogo.step`).
 */
const endless = query.has('livre');
const place = WORLDS.find((w) => w.id === query.get('mundo')) ?? (endless || query.has('piloto') ? WORLDS[0] : undefined);
const save = loadSave();
let keep = storeSave;
if (place) {
  const level = query.get('nivel') as LevelId;
  Object.assign(save, {
    level: level in LEVELS ? level : 'facil',
    control: query.get('controle') === 'toque' ? 'toque' : 'segurar',
    met: true,
    ...(endless && { best: { [place.id]: loadRecord(place) } }),
  } satisfies Partial<Save>);
  keep = ({ best }) => void (endless && saveRecord(place, best[place.id] ?? 0));
}

const app = new App(document.getElementById('tela') as HTMLCanvasElement, {
  tier,
  autoQuality: !query.has('q'),
  save,
  keep,
  bot: query.has('piloto'),
  seed: query.has('semente') ? Number(query.get('semente')) : undefined,
  endless,
});
listen(document.getElementById('voar') as HTMLButtonElement, app);
// O som só destrava dentro de um gesto, e cada navegador aceita um tipo. Antes de tudo: o pedido que vem no mesmo gesto já toca.
for (const gesture of ['pointerdown', 'pointerup', 'click', 'keydown']) window.addEventListener(gesture, () => app.sound.unlock(), true);

await app.load();
if (place) await app.jump(place.id);
if (import.meta.env.DEV && query.has('cena')) (await import('./ui/gallery')).enter(app, query);
document.documentElement.classList.add('pronto');
Object.assign(window, { jogo: app });
if (!query.has('parado')) app.run();
