// DOM selection → (block, offset) for the annotation tool.
// Offsets are counted in the textContent of the [data-sid] block, as in page.json.
// Then: renderedRangeToSource(sourceMap, source, startSid, startOffset, endSid, endOffset).

/** Offset of a DOM point (node, offset) in the textContent of its [data-sid] block. */
export function pointToBlockOffset(node, offset) {
  const el = (node.nodeType === Node.TEXT_NODE ? node.parentElement : node).closest('[data-sid]');
  if (!el) return null;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.setEnd(node, offset);
  return { sid: el.dataset.sid, offset: r.toString().length };
}

/** DOM Range → { startSid, startOffset, endSid, endOffset } */
export function rangeToBlockOffsets(range) {
  const a = pointToBlockOffset(range.startContainer, range.startOffset);
  const z = pointToBlockOffset(range.endContainer, range.endOffset);
  return a && z ? { startSid: a.sid, startOffset: a.offset, endSid: z.sid, endOffset: z.offset } : null;
}

/** (block, start, end) → DOM Range, to highlight an annotation (see sourceRangeToRendered). */
export function blockOffsetsToRange(root, sid, start, end) {
  const el = root.querySelector(`[data-sid="${sid}"]`);
  if (!el) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0, n, startSet = false;
  while ((n = walker.nextNode())) {
    const len = n.data.length;
    if (!startSet && start <= pos + len) { range.setStart(n, start - pos); startSet = true; }
    if (startSet && end <= pos + len) { range.setEnd(n, end - pos); return range; }
    pos += len;
  }
  return null;
}
