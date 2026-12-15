/** Mermaid code blocks. */
import { visit, SKIP } from 'unist-util-visit';
import type { HNode } from './types.ts';

export function mermaid(tree: HNode) {
  visit(tree, 'element', (node: HNode, index, parent: HNode) => {
    if (node.tagName !== 'pre' || parent == null || index == null) return;
    const code = node.children[0];
    const cls: string[] = code?.properties?.className ?? [];
    if (!cls.includes('language-mermaid')) return;
    node.properties.className = ['mermaid-src'];
    parent.children[index] = {
      type: 'element', tagName: 'div', properties: { className: ['mermaid-block'] }, position: node.position,
      children: [node, { type: 'element', tagName: 'div', properties: { className: ['mermaid-svg'], dataGenerated: '' }, children: [] }],
    };
    return SKIP;
  });
}
