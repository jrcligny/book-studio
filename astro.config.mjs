import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  srcDir: './modules/annotation/src/interface',
  publicDir: './modules/annotation/public',
  trailingSlash: 'never',
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { '@': new URL('./modules/annotation/src/interface', import.meta.url).pathname } },
    ssr: { external: ['pg', 'jose'] },
  },
  server: { port: 3000, host: true },
  devToolbar: { enabled: false },
});
