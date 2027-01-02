import { defineConfig } from 'vite';

// Quem recebe o link por mensagem vê a imagem do convite. Ela precisa do endereço completo, que a Vercel conta na hora de montar.
const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const meta = (key: 'property' | 'name', value: string, content: string) => ({ tag: 'meta', attrs: { [key]: value, content }, injectTo: 'head' as const });

export default defineConfig({
  // Caminhos relativos: o jogo funciona em qualquer pasta do servidor.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  plugins: [
    {
      name: 'convite',
      transformIndexHtml: () =>
        site
          ? [
              meta('property', 'og:url', `https://${site}/`),
              meta('property', 'og:image', `https://${site}/convite.jpg`),
              meta('property', 'og:image:width', '1200'),
              meta('property', 'og:image:height', '630'),
              meta('property', 'og:image:alt', 'A gata Violet flutua no espaço, de capacete, com um planeta de anéis vermelhos e a NOVA-22 ao fundo.'),
              meta('name', 'twitter:card', 'summary_large_image'),
            ]
          : [],
    },
  ],
});
