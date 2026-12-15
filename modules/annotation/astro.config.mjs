import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  srcDir: './src/interface',
  trailingSlash: 'never',
  integrations: [react()],
  vite: {
    plugins: [tailwindcss()],
    resolve: { alias: { '@': new URL('./src/interface', import.meta.url).pathname } },
    ssr: { external: ['pg', 'jose'] },
    server: { fs: { allow: ['../..'] } },
  },
  server: { port: 3000, host: true },
  devToolbar: { enabled: false },
});
