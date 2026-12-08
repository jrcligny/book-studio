// client/anchor.js (DOM range ↔ block offsets), served for the annotation tool.
import type { APIRoute } from 'astro';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const GET: APIRoute = () =>
  new Response(readFileSync(join(process.cwd(), 'client', 'anchor.js'), 'utf8'), { headers: { 'content-type': 'text/javascript' } });
