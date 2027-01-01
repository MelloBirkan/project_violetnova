/**
 * Fotos do jogo com o tempo controlado, para comparar uma rodada com a outra.
 *   node scripts/fotos.cjs <pasta> [url] [--t=0,2,6] [--formatos=retrato,paisagem] [--q=2] [--semente=7] [--mundo=lua] [--dpr=1] [--bater]
 * Precisa do Playwright instalado no computador e do servidor (bun run dev) ligado.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split('=')[1];
const [out = 'fotos', base = 'http://127.0.0.1:5173/'] = args.filter((a) => !a.startsWith('--'));
const times = opt('t', '0,2.5,6').split(',').map(Number);
const sizes = { retrato: [390, 844], paisagem: [1280, 720], celular: [844, 390] };

(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  await Promise.all(
    opt('formatos', 'retrato,paisagem').split(',').map(async (name) => {
      const [width, height] = sizes[name];
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(opt('dpr', 1)) });
      page.on('pageerror', (e) => console.log(name, 'ERRO', e.message));
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text()) && console.log(name, m.type(), m.text().slice(0, 1500)));
      await page.goto(`${base}?parado&piloto&q=${opt('q', 2)}&semente=${opt('semente', 7)}&mundo=${opt('mundo', 'lua')}`);
      await page.waitForFunction('window.jogo', null, { timeout: 60000 });
      let now = 0;
      for (const t of times) {
        const info = await page.evaluate(
          ([from, to, crash]) => {
            const g = window.jogo;
            g.options.bot = from > 0 || to > 0;
            if (from === 0 && to === 0) g.hud.ready(g.record);
            // Com --bater, o piloto solta o controle 1,5 s antes da última foto.
            for (let s = from; s < to - 1e-6; s += 1 / 60) {
              if (crash && s > crash - 2 && g.options.bot) {
                g.options.bot = false;
                g.release();
              }
              g.advance(1 / 60);
            }
            g.stage.render();
            const r = g.stage.renderer.info;
            return `${g.sim.phase} pontos=${g.sim.score} y=${g.sim.y.toFixed(1)} chamadas=${r.render.calls} triangulos=${r.render.triangles}`;
          },
          [now, t, args.includes('--bater') ? times.at(-1) : 0],
        );
        now = t;
        await page.screenshot({ path: `${out}/${name}-${t}.png` });
        console.log(name, `${t}s`, info);
      }
    }),
  );
  await browser.close();
})();
