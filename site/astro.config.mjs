import { defineConfig } from 'astro/config';

// GitHub Pages project site: https://jrcligny.github.io/book-studio/
const base = process.env.SPECS_BASE ?? '/book-studio';

export default defineConfig({
  site: 'https://jrcligny.github.io',
  base,
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
