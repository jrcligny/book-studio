/** Positions: the runs that tie each text node to the source. */
import { alignText, sliceRuns, type ValueRun } from '../sourcemap.ts';
import type { HNode } from './types.ts';

/** Attaches to every text node the runs that link it to the source. */
export function attachRuns(tree: HNode, source: string) {
  const walk = (node: HNode, range: [number, number] | null, inCode: boolean) => {
    const pos = node.position?.start?.offset != null ? [node.position.start.offset, node.position.end.offset] as [number, number] : null;
    let r = pos ?? range;
    const code = inCode || (node.type === 'element' && node.tagName === 'pre');
    if (node.type === 'text') {
      if (r) {
        let [a, b] = r;
        // fenced code block: skip the opening ```lang line
        if (inCode && !pos && /^(```|~~~)/.test(source.slice(a, a + 3))) a = source.indexOf('\n', a) + 1;
        node.data = { ...(node.data ?? {}), runs: alignText(node.value, source, a, b) };
      } else node.data = { ...(node.data ?? {}), runs: [] };
      return;
    }
    for (const c of node.children ?? []) walk(c, r, code);
  };
  walk(tree, null, false);
}

export function runsOf(node: HNode): ValueRun[] {
  return node.data?.runs ?? [];
}

/** Replaces a text node with pieces, some of them wrapped in an element. */
export function splitText(parent: HNode, index: number, pieces: { start: number; end: number; wrap: (child: HNode) => HNode }[]): number {
  const node = parent.children[index];
  const value: string = node.value;
  const runs = runsOf(node);
  const out: HNode[] = [];
  let cur = 0;
  const textNode = (a: number, b: number) => ({ type: 'text', value: value.slice(a, b), data: { runs: sliceRuns(runs, a, b) } });
  for (const p of pieces.sort((x, y) => x.start - y.start)) {
    if (p.start > cur) out.push(textNode(cur, p.start));
    out.push(p.wrap(textNode(p.start, p.end)));
    cur = p.end;
  }
  if (cur < value.length) out.push(textNode(cur, value.length));
  parent.children.splice(index, 1, ...out);
  return out.length;
}
