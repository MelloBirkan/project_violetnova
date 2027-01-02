/**
 * Fotos do voo com o tempo controlado, para comparar uma rodada com a outra.
 *   node scripts/fotos.cjs <pasta> [url] [--mundo=lua] [--t=0,2,6] [--formatos=retrato,paisagem] [--q=2] [--semente=7] [--nivel=facil] [--dpr=1] [--bater]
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
      page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|KHR_parallel/i.test(m.text()) && console.log(name, m.type(), m.text().slice(0, 1500)));
      await page.goto(`${base}?parado&piloto&q=${opt('q', 2)}&semente=${opt('semente', 7)}&mundo=${opt('mundo', 'lua')}&nivel=${opt('nivel', 'facil')}`);
      await page.waitForFunction('window.jogo', null, { timeout: 90000 });
      let now = 0;
      for (const t of times) {
        const info = await page.evaluate(
          ([from, to, crash]) => {
            const { flight, stage } = jogo;
            const { sim } = flight;
            // No instante zero, a nave parada à espera do primeiro aperto.
            flight.bot = to > 0;
            const { render } = stage;
            // Só o último quadro precisa ser desenhado.
            stage.render = () => {};
            for (let s = from; s < to - 1e-6; s += 1 / 60) jogo.step(1 / 60);
            // Com --bater, o piloto solta o controle e a última foto é 1,5 s depois da batida que acaba a partida.
            if (crash) {
              flight.bot = false;
              sim.lives = 1;
              sim.release();
              while (sim.phase !== 'dead') jogo.step(1 / 60);
              for (let i = 0; i < 90; i++) jogo.step(1 / 60);
            }
            stage.render = render;
            jogo.step(1 / 240);
            const r = stage.renderer.info.render;
            return `${sim.phase} pontos=${sim.score} y=${sim.y.toFixed(1)} chamadas=${r.calls} triangulos=${r.triangles}`;
          },
          [now, t, args.includes('--bater') && t === times.at(-1)],
        );
        now = t;
        await page.screenshot({ path: `${out}/${name}-${t}.png` });
        console.log(name, `${t}s`, info);
      }
    }),
  );
  await browser.close();
})();
