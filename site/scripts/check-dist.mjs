#!/usr/bin/env node
/**
 * Checks the built site: base path, internal links, theme hook, and accent colour.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const siteRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(siteRoot, 'dist');
const base = '/book-studio/';
const errors = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith('.html') || name.endsWith('.css')) out.push(path);
  }
  return out;
}

function fail(message) {
  errors.push(message);
}

if (!existsSync(join(dist, 'index.html'))) fail('dist/index.html is missing');

const files = existsSync(dist) ? walk(dist) : [];
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const required = [
  'index.html',
  'specs/reader/index.html',
  'specs/annotations/index.html',
  'specs/anchoring/index.html',
  'specs/reconcile/index.html',
  'specs/mcp/index.html',
  'specs/exports/index.html',
  'specs/translation/index.html',
  'docs/annotations/index.html',
  'docs/reader/index.html',
  'docs/translation/index.html',
  'docs/exports/index.html',
  'docs/schema/index.html',
  'docs/example/index.html',
];
for (const rel of required) {
  if (!existsSync(join(dist, rel))) fail(`missing ${rel}`);
}

const home = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : '';
if (!home.includes('book-studio-theme')) fail('home page has no theme script');
if (!home.includes(`${base}specs/reader/`)) fail('home page does not link specs with the /book-studio/ base');
if (!home.includes('requirements')) fail('home page does not show requirement counts');
const filterText = [...home.matchAll(/data-text="([^"]+)"/g)].map((match) => match[1]);
const transMatches = filterText.filter((text) => text.includes('trans'));
if (transMatches.length !== 1 || !transMatches[0].startsWith('translation')) {
  fail(`filter text for "trans" should match only Translation, got ${JSON.stringify(transMatches)}`);
}
if (!readFileSync(join(dist, '_astro', readdirSync(join(dist, '_astro')).find((name) => name.endsWith('.css'))), 'utf8').includes('.card[hidden]')) {
  fail('stylesheet does not hide filtered cards');
}
if (/href="\/specs\//.test(home) || /href="\/docs\//.test(home)) fail('home page has a root-absolute link missing the base path');

for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  const rel = relative(dist, file);
  if (html.includes('oklch(0.55 0.15 150)') || /#(?:00ff00|16a34a|15803d)\b/i.test(html)) {
    fail(`${rel} contains a green accent`);
  }
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  for (const href of hrefs) {
    if (!href.startsWith(base)) continue;
    const path = href.slice(base.length).split('#')[0].split('?')[0];
    if (!path || path.endsWith('.svg')) {
      const asset = path ? join(dist, path) : join(dist, 'index.html');
      if (path && !existsSync(asset)) fail(`${rel} missing asset ${href}`);
      continue;
    }
    const index = join(dist, path, 'index.html');
    const filePath = join(dist, path);
    if (!existsSync(index) && !existsSync(filePath)) fail(`${rel} broken link ${href}`);
  }
}

for (const file of files.filter((item) => item.endsWith('.css'))) {
  const css = readFileSync(file, 'utf8');
  const colours = [...css.matchAll(/oklch\(\s*([0-9.]+)\s+([0-9.]+)\s+([0-9.]+)/g)];
  for (const match of colours) {
    const chroma = Number(match[2]);
    const hue = Number(match[3]);
    if (chroma >= 0.08 && hue >= 110 && hue <= 165) {
      fail(`${relative(dist, file)} uses a green oklch accent ${match[0]}`);
    }
  }
}

if (errors.length) {
  console.error(`Site check failed (${errors.length}):`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`Site check ok (${htmlFiles.length} HTML files, base ${base})`);
