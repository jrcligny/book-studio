// src/sourcemap.ts with types stripped, served for the annotation tool.
import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

export const GET: APIRoute = () => {
  const emit = process.emitWarning;
  process.emitWarning = () => {}; // stripTypeScriptTypes is flagged experimental
  try {
    const js = stripTypeScriptTypes(readFileSync(join(process.cwd(), 'src', 'sourcemap.ts'), 'utf8'));
    return new Response(js, { headers: { 'content-type': 'text/javascript' } });
  } finally {
    process.emitWarning = emit;
  }
};
