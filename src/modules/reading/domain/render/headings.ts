/** Heading ids and figure, table, and example captions. */
import { toString as hastToString } from 'hast-util-to-string';
import { visit, SKIP } from 'unist-util-visit';
import { GithubSlugger } from '../text.ts';
import type { Ctx, HNode } from './types.ts';

export function headingIds(tree: HNode, ctx: Ctx) {
  const slugger = new GithubSlugger();
  visit(tree, 'element', (node: HNode) => {
    const m = /^h([1-6])$/.exec(node.tagName);
    if (!m) return;
    const text = hastToString(node);
    const id = slugger.slug(text);
    node.properties.id = id;
    const depth = Number(m[1]);
    if (depth === 1 && !ctx.title) ctx.title = text;
    ctx.headings.push({ depth, id, text });
    ctx.anchors.push(id);
    // anchor link without text: the heading's textContent is unchanged
    node.children.push({
      type: 'element', tagName: 'a',
      properties: { className: ['anchor'], href: `#${id}`, ariaLabel: `Link to section: ${text}`, dataGenerated: '' },
      children: [],
    });
  });
}

export const CAPTION_RE = /^(Figure|Tableau|Exemple)\s+([A-Z0-9]+-\d+)\s*[.—-]/;
/** French caption word → English id prefix */
export const CAPTION_KIND: Record<string, 'figure' | 'table' | 'example'> = { Figure: 'figure', Tableau: 'table', Exemple: 'example' };

export function captions(tree: HNode, ctx: Ctx) {
  visit(tree, 'element', (node: HNode) => {
    if (node.tagName !== 'p') return;
    const kids = node.children.filter((c: HNode) => !(c.type === 'text' && !c.value.trim()));
    if (kids.length !== 1 || kids[0].tagName !== 'em') return;
    const m = CAPTION_RE.exec(hastToString(kids[0]));
    if (!m) return;
    const kind = CAPTION_KIND[m[1]];
    const id = `${kind}-${m[2].toLowerCase()}`;
    node.properties.id = id;
    node.properties.className = ['caption', `caption-${kind}`];
    ctx.anchors.push(id);
    return SKIP;
  });
}
