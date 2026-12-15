/** Links for textual cross-references ("le Chapitre 4", "Figure 2-1"). */
import { romanToInt } from '../text.ts';
import { CAPTION_KIND } from './headings.ts';
import { splitText } from './positions.ts';
import type { CrossrefQuery, Ctx, HNode } from './types.ts';

export const NO_LINK_ANCESTORS = new Set(['a', 'code', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dfn']);

export const XREF_RE = new RegExp(
  [
    String.raw`(?<chap>(?<![\p{L}])(?:[Cc]hapitres?|[Cc]hap\.)\s(?<cn>\d+)(?<more>(?:(?:,\s|\s(?:et|à|ou)\s)\d+)*))`,
    String.raw`(?<num>(?<![\p{L}])(?<nk>Figure|Tableau|Exemple)s?\s(?<nkey>[A-Z0-9]+-\d+))`,
    String.raw`(?<part>(?<![\p{L}])[Pp]arties?\s(?<pn>[IVX]+)(?![\p{L}]))`,
    String.raw`(?<annex>(?<![\p{L}])[Aa]nnexe\s(?<al>[A-Z])(?![\p{L}]))`,
  ].join('|'),
  'gu',
);

export function crossrefs(tree: HNode, ctx: Ctx) {
  const resolve = ctx.opts.crossref as (q: CrossrefQuery) => string | null;
  eachLinkableText(tree, (parent, index, node) => {
    const pieces: { start: number; end: number; wrap: (c: HNode) => HNode }[] = [];
    const v: string = node.value;
    const link = (start: number, end: number, q: CrossrefQuery) => {
      const href = resolve(q);
      if (!href) return;
      ctx.crossrefs.push({ text: v.slice(start, end), href });
      pieces.push({ start, end, wrap: (c) => ({ type: 'element', tagName: 'a', properties: { href, className: ['xref'] }, children: [c] }) });
    };
    for (const m of v.matchAll(XREF_RE)) {
      const g = m.groups!;
      const at = m.index!;
      if (g.chap) {
        const headLen = g.chap.length - (g.more?.length ?? 0);
        link(at, at + headLen, { type: 'chapter', key: g.cn });
        if (g.more) {
          for (const mm of g.more.matchAll(/\d+/g)) {
            const s = at + headLen + mm.index!;
            link(s, s + mm[0].length, { type: 'chapter', key: mm[0] });
          }
        }
      } else if (g.num) {
        link(at, at + g.num.length, { type: CAPTION_KIND[g.nk], key: g.nkey });
      } else if (g.part) {
        link(at, at + g.part.length, { type: 'part', key: String(romanToInt(g.pn)) });
      } else if (g.annex) {
        link(at, at + g.annex.length, { type: 'appendix', key: g.al.toLowerCase() });
      }
    }
    return pieces.length ? splitText(parent, index, pieces) : 1;
  });
}

/** Walks the text nodes that may receive a link; the callback returns how many nodes it produced. */
export function eachLinkableText(tree: HNode, fn: (parent: HNode, index: number, node: HNode, ancestors: HNode[]) => number) {
  const walk = (node: HNode, ancestors: HNode[]) => {
    if (node.type === 'element') {
      if (NO_LINK_ANCESTORS.has(node.tagName)) return;
      const cls: string[] = node.properties?.className ?? [];
      if (cls.includes('caption') || cls.includes('mermaid-block')) return;
    }
    const kids = node.children ?? [];
    for (let i = 0; i < kids.length;) {
      const c = kids[i];
      if (c.type === 'text') i += fn(node, i, c, ancestors);
      else { walk(c, [...ancestors, node]); i++; }
    }
  };
  walk(tree, []);
}
