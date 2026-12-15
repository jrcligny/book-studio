/** Block ids (data-sid) and the source map. */
import { visit, SKIP } from 'unist-util-visit';
import type { SourceMap, SourceMapBlock, Run } from '../sourcemap.ts';
import { runsOf } from './positions.ts';
import type { Ctx, HNode } from './types.ts';

export const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'pre']);
export const CONTAINER_TAGS = new Set(['ul', 'ol', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'div', 'section', 'li']);

/** Sets data-sid / data-src on leaf blocks; wraps list item text. */
export function blockify(tree: HNode, ctx: Ctx) {
  let n = 0;
  const range = (node: HNode): [number, number] | null => {
    if (node.position?.start?.offset != null) return [node.position.start.offset, node.position.end.offset];
    let lo = Infinity, hi = -Infinity;
    visit(node, 'text', (t: HNode) => {
      for (const [, s, l] of runsOf(t)) { lo = Math.min(lo, s); hi = Math.max(hi, s + l); }
    });
    return lo < hi ? [lo, hi] : null;
  };
  const mark = (node: HNode) => {
    node.properties.dataSid = `b${++n}`;
    const r = range(node);
    if (r) node.properties.dataSrc = `${r[0]}-${r[1]}`;
  };
  const walk = (node: HNode) => {
    if (node.type !== 'element' && node.type !== 'root') return;
    if (node.type === 'element' && BLOCK_TAGS.has(node.tagName)) { mark(node); return; }
    if (node.type === 'element' && node.tagName === 'li') {
      // group consecutive inline children into <span class="li-text">
      const out: HNode[] = [];
      let group: HNode[] = [];
      const flush = () => {
        if (group.some((g) => !(g.type === 'text' && !g.value.trim()))) {
          const span = { type: 'element', tagName: 'span', properties: { className: ['li-text'] }, children: group };
          mark(span);
          out.push(span);
        } else out.push(...group);
        group = [];
      };
      for (const c of node.children) {
        const isBlock = c.type === 'element' && (BLOCK_TAGS.has(c.tagName) || CONTAINER_TAGS.has(c.tagName));
        if (isBlock) { flush(); out.push(c); walk(c); } else group.push(c);
      }
      flush();
      node.children = out;
      return;
    }
    for (const c of node.children ?? []) walk(c);
  };
  walk(tree);
}

export function collectSourceMap(tree: HNode, ctx: Ctx): SourceMap {
  const blocks: SourceMapBlock[] = [];
  visit(tree, 'element', (node: HNode) => {
    const sid = node.properties?.dataSid;
    if (!sid) return;
    const runs: Run[] = [];
    let off = 0;
    visit(node, 'text', (t: HNode) => {
      for (const [v, s, l] of runsOf(t)) {
        const last = runs[runs.length - 1];
        if (last && last[0] + last[2] === off + v && last[1] + last[2] === s) last[2] += l;
        else runs.push([off + v, s, l]);
      }
      off += t.value.length;
    });
    const [start, end] = String(node.properties.dataSrc ?? '0-0').split('-').map(Number);
    blocks.push({ sid, tag: node.tagName, start, end, length: off, runs });
    return SKIP;
  });
  return { version: 1, source: ctx.opts.path, unit: 'utf16', length: ctx.source.length, blocks };
}
