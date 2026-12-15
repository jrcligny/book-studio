/** Markdown link rewriting. */
import { visit } from 'unist-util-visit';
import type { Ctx, HNode } from './types.ts';

export function rewriteLinks(tree: HNode, ctx: Ctx) {
  const resolve = ctx.opts.resolveLink;
  if (!resolve) return;
  visit(tree, 'element', (node: HNode) => {
    if (node.tagName !== 'a' || node.properties?.dataGenerated !== undefined) return;
    const href = node.properties.href as string;
    if (!href || /^[a-z]+:/i.test(href) || href.startsWith('#')) return;
    const r = resolve(href);
    if (r) node.properties.href = r;
  });
}
