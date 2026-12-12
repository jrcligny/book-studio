// Astro site for the reader. Pages are pre-rendered at build time; React islands
// (shadcn/ui) hydrate only the interactive chrome. Book content is injected as
// static HTML produced by the shared renderer in lib/.
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

// GitHub Pages project site: https://<owner>.github.io/<repo>/
const base = process.env.READER_BASE ?? '/ai-generated-books/';
const site = process.env.READER_SITE ?? 'https://jrcligny.github.io';

export default defineConfig({
  site,
  base,
  srcDir: './web',
  trailingSlash: 'always',
  build: { format: 'directory' },
  integrations: [react()],
  vite: { plugins: [tailwindcss()] },
  devToolbar: { enabled: false },
});
