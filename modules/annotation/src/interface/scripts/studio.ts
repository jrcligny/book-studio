import { codePointToUtf16, renderedRangeToSource, sourceRangeToRendered, type SourceMap } from '../../../../../packages/reader/src/sourcemap.ts';

interface PageData {
  source: string;
  sourceMap: SourceMap;
  sourcePath: string;
  sha: string;
  items: { id: string; color: string; start: number | null; end: number | null; triage: string }[];
}

function pageData(): PageData | null {
  const el = document.getElementById('page-data');
  if (!el?.textContent) return null;
  return JSON.parse(el.textContent) as PageData;
}

async function post(path: string, body: unknown): Promise<void> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-annot-request': '1' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error?.message || `request failed (${res.status})`);
}

function blockOffset(node: Node, offset: number): { sid: string; offset: number } | null {
  const host = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
  if (!host) return null;
  const el = host.closest('[data-sid]');
  if (!el) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(node, offset);
  return { sid: (el as HTMLElement).dataset.sid || '', offset: range.toString().length };
}

function wrapMark(el: Element, part: { start: number; end: number }, item: PageData['items'][number]): void {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0;
  let n: Node | null;
  let startSet = false;
  while ((n = walker.nextNode())) {
    const len = n.textContent?.length ?? 0;
    if (!startSet && part.start <= pos + len) {
      range.setStart(n, Math.max(0, part.start - pos));
      startSet = true;
    }
    if (startSet && part.end <= pos + len) {
      range.setEnd(n, Math.max(0, part.end - pos));
      const mark = document.createElement('mark');
      mark.className = 'ann-mark';
      mark.dataset.id = item.id;
      mark.dataset.triage = item.triage;
      mark.style.setProperty('--mark', item.color);
      try {
        range.surroundContents(mark);
      } catch {
        /* a range that crosses elements is left unwrapped */
      }
      break;
    }
    pos += len;
  }
}

function paint(data: PageData) {
  const root = document.getElementById('text');
  if (!root) return;
  const css = window.CSS && 'highlights' in CSS;
  if (!css) return;
  for (const item of data.items) {
    if (item.start == null || item.end == null) continue;
    const start = codePointToUtf16(data.source, item.start);
    const end = codePointToUtf16(data.source, item.end);
    const parts = sourceRangeToRendered(data.sourceMap, start, end);
    for (const part of parts) {
      const el = root.querySelector(`[data-sid="${part.sid}"]`);
      if (el) wrapMark(el, part, item);
    }
  }
}

function placeCapture(pop: HTMLElement, range: Range): void {
  const rect = range.getBoundingClientRect();
  if (window.innerWidth > 900) {
    const width = Math.min(448, window.innerWidth - 24);
    pop.style.width = `${width}px`;
    let left = rect.right + 12;
    if (left + width > window.innerWidth - 12) left = Math.max(12, window.innerWidth - width - 12);
    const height = Math.min(pop.scrollHeight || 560, window.innerHeight - 16);
    let top = rect.bottom + 8;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 8);
    if (top + height > window.innerHeight - 8) top = 8;
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
    pop.style.maxHeight = `${Math.max(240, window.innerHeight - top - 8)}px`;
  } else {
    pop.style.top = '';
    pop.style.left = '';
    pop.style.width = '';
  }
}

function openCapture(data: PageData) {
  const pop = document.getElementById('capture');
  const article = document.getElementById('text');
  if (!pop || !article) return;
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  if (!article.contains(range.commonAncestorContainer) || pop.contains(range.commonAncestorContainer)) return;
  const a = blockOffset(range.startContainer, range.startOffset);
  const z = blockOffset(range.endContainer, range.endOffset);
  if (!a || !z) return;
  const mapped = renderedRangeToSource(data.sourceMap, data.source, a.sid, a.offset, z.sid, z.offset);
  if (!mapped || mapped.endCp <= mapped.startCp) return;
  pop.hidden = false;
  pop.dataset.start = String(mapped.startCp);
  pop.dataset.end = String(mapped.endCp);
  const preview = pop.querySelector('[data-preview]');
  if (preview) preview.textContent = mapped.exact;
  const counts = pop.querySelector('[data-counts]');
  if (counts) {
    const prefix = Math.min(200, mapped.start);
    const suffix = Math.min(200, Array.from(data.source).length - mapped.endCp);
    counts.textContent = `prefix ${prefix}  exact ${mapped.endCp - mapped.startCp}  suffix ${suffix}`;
  }
  placeCapture(pop, range);
  const passage = pop.querySelector<HTMLButtonElement>('[data-scope="passage"]');
  passage?.click();
}

function sectionHeading(data: PageData, pop: HTMLElement): void {
  const start = codePointToUtf16(data.source, Number(pop.dataset.start || 0));
  const stack: string[] = [];
  for (const block of data.sourceMap.blocks) {
    if (!/^h[1-6]$/.test(block.tag) || block.start > start) continue;
    const level = Number(block.tag[1]);
    const text = data.source.slice(block.start, block.end).replace(/^#{1,6}\s*/, '').trim();
    stack.length = level - 1;
    stack[level - 1] = text;
  }
  pop.dataset.heading = JSON.stringify(stack.filter(Boolean));
}

function wireSelection(data: PageData): void {
  let timer = 0;
  document.addEventListener('selectionchange', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => openCapture(data), 200);
  });
}

function wireScopes(data: PageData | null): void {
  document.querySelectorAll<HTMLButtonElement>('[data-scope]').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-scope]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      button.setAttribute('aria-pressed', 'true');
      const pop = document.getElementById('capture');
      if (!pop) return;
      pop.dataset.scope = button.dataset.scope || 'passage';
      if (button.dataset.scope === 'section' && data) sectionHeading(data, pop);
    });
  });
}

function capturePayload(pop: HTMLElement, data: PageData): Record<string, unknown> {
  const scope = pop.dataset.scope || 'passage';
  const body = (pop.querySelector('textarea[name="body"]') as HTMLTextAreaElement).value.trim();
  const category = (pop.querySelector('select[name="category"]') as HTMLSelectElement).value;
  const action = (pop.querySelector('select[name="action"]') as HTMLSelectElement).value;
  const severity = (pop.querySelector('[data-severity][aria-pressed="true"]') as HTMLButtonElement | null)?.dataset.severity || 'minor';
  const criteria = (pop.querySelector('textarea[name="criteria"]') as HTMLTextAreaElement | null)?.value.trim();
  const payload: Record<string, unknown> = {
    source: data.sourcePath,
    scope,
    category,
    action,
    severity,
    body,
    base_sha: data.sha,
  };
  if (scope === 'passage') {
    payload.start = Number(pop.dataset.start);
    payload.end = Number(pop.dataset.end);
  }
  if (scope === 'section') payload.heading_path = JSON.parse(pop.dataset.heading || '[]');
  if (scope === 'book') {
    delete payload.source;
    payload.book = data.sourcePath.split('/')[0];
  }
  if (criteria) payload.acceptance_criteria = criteria;
  return payload;
}

function wireSave(data: PageData | null): void {
  document.getElementById('capture-save')?.addEventListener('click', async () => {
    if (!data) return;
    const pop = document.getElementById('capture')!;
    const error = pop.querySelector('[data-error]');
    try {
      await post('/api/v1/annotations', capturePayload(pop, data));
      location.reload();
    } catch (err) {
      if (error) error.textContent = (err as Error).message;
    }
  });
}

function wireSeverity(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-severity]').forEach((button) => {
    button.addEventListener('click', () => {
      document.querySelectorAll('[data-severity]').forEach((b) => b.setAttribute('aria-pressed', 'false'));
      button.setAttribute('aria-pressed', 'true');
    });
  });
}

function annotationEvent(target: HTMLElement): Record<string, unknown> | null {
  const action = target.dataset.annotAction;
  const card = target.closest('[data-card]');
  if (action === 'keep') return { type: 'triaged', decision: 'keep', note: 'Kept after review.' };
  if (action === 'modify') {
    const body = (card?.querySelector('textarea[name="body"]') as HTMLTextAreaElement | null)?.value.trim();
    return { type: 'triaged', decision: 'modify', body };
  }
  if (action === 'resolve') {
    const resolution_type = (card?.querySelector('select[name="resolution_type"]') as HTMLSelectElement | null)?.value || 'fixed';
    const note = (card?.querySelector('textarea[name="note"]') as HTMLTextAreaElement | null)?.value.trim();
    return {
      type: 'resolved', resolution_type, resolved_in_sha: target.dataset.sha,
      note: note || undefined, pr: target.dataset.pr ? Number(target.dataset.pr) : undefined,
    };
  }
  if (action === 'accept') {
    return {
      type: 'resolved', resolution_type: 'fixed', resolved_in_sha: target.dataset.sha,
      pr: target.dataset.pr ? Number(target.dataset.pr) : undefined, pr_url: target.dataset.prUrl || undefined,
    };
  }
  if (action === 'dismiss') {
    return { type: 'commented', body: 'Verdict dismissed. The annotation stays open.', reply_to: target.dataset.reply };
  }
  if (action === 'comment') {
    const form = target.closest('form');
    const body = (form?.querySelector('textarea') as HTMLTextAreaElement | null)?.value.trim();
    return { type: 'commented', body };
  }
  return null;
}

async function postAnnotAction(target: HTMLElement): Promise<boolean> {
  const action = target.dataset.annotAction;
  const id = target.dataset.id;
  if (action === 'reconcile') {
    await post('/api/v1/reconcile', {});
    return true;
  }
  if (!id) return false;
  const event = annotationEvent(target);
  if (event) await post(`/api/v1/annotations/${id}/events`, event);
  return true;
}

function wireAnnotActions(): void {
  document.body.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-annot-action]');
    if (!target) return;
    const error = document.querySelector('[data-error]');
    try {
      if (await postAnnotAction(target)) location.reload();
    } catch (err) {
      if (error) error.textContent = (err as Error).message;
      else alert((err as Error).message);
    }
  });
}

function boot() {
  const data = pageData();
  if (data) {
    paint(data);
    wireSelection(data);
  }
  document.getElementById('capture-close')?.addEventListener('click', () => {
    const pop = document.getElementById('capture');
    if (pop) pop.hidden = true;
  });
  wireScopes(data);
  wireSave(data);
  wireSeverity();
  wireAnnotActions();
}

boot();
