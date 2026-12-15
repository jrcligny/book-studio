/** Callout blocks ("Point clé", "Attention", ...). */
import { toString as hastToString } from 'hast-util-to-string';
import { visit } from 'unist-util-visit';
import type { Ctx, HNode } from './types.ts';

export const DEFAULT_CALLOUTS: Record<string, string> = {
  'Point clé': 'key',
  'Attention': 'warning',
  'Warning': 'warning',
  'Note': 'note',
  'Tip': 'tip',
  'Sur le terrain': 'field',
  'Pour aller plus loin': 'further',
  "Zone d'incertitude": 'uncertain',
  "Attention — Zone d'incertitude": 'uncertain',
  'Encadré': 'sidebar',
};

export function callouts(tree: HNode, ctx: Ctx) {
  const map = { ...DEFAULT_CALLOUTS, ...(ctx.opts.callouts ?? {}) };
  visit(tree, 'element', (node: HNode) => {
    if (node.tagName !== 'blockquote') return;
    const p = node.children.find((c: HNode) => c.type === 'element');
    if (!p || p.tagName !== 'p') return;
    const strong = p.children[0];
    if (!strong || strong.tagName !== 'strong') return;
    const label = hastToString(strong).trim();
    let type: string | undefined = map[label];
    if (!type) {
      const key = Object.keys(map).sort((a, b) => b.length - a.length).find((k) => label.startsWith(k));
      type = key ? map[key] : undefined;
    }
    if (!type) return;
    node.properties.className = ['callout', `callout-${type}`];
    node.properties.role = 'note';
    strong.properties.className = ['callout-title'];
  });
}
