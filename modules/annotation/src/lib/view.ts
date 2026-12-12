import { chaptersOf, getCategories, listBooks, loadBook, render, type Category } from '@jrcligny/reader';
import { locateQuote, type Quote } from '@book-studio/anchoring';
import { mirrorOf, readSource, treeAt } from './books.ts';
import { config as loadConfig } from './config.ts';
import { ensureReady, withTx } from './db.ts';
import { eventsFor, getAnnotation, listAnnotations, type Projection } from './store.ts';
import { repoStatus } from './reconcile.ts';
import { publicAnnotation } from './http.ts';

export interface ShellData {
  repo: Awaited<ReturnType<typeof repoStatus>>;
  books: { id: string; title: string; dir: string; status?: string }[];
  counts: { triage: number; verdicts: number };
  shortSha: string;
}

export async function shell(): Promise<ShellData> {
  await ensureReady();
  const cfg = loadConfig();
  const repo = await withTx((c) => repoStatus(c, cfg));
  let books: ShellData['books'] = [];
  if (repo.tip && cfg.booksPath) {
    try {
      books = listBooks(treeAt(cfg, repo.tip)).map((b) => ({ id: b.id, title: b.title, dir: b.dir, status: b.status }));
    } catch {
      books = [];
    }
  }
  const counts = await withTx(async (c) => {
    const triage = await c.query(
      `SELECT count(*)::int AS n FROM annotation.annotations WHERE triage <> 'none' AND status IN ('open', 'in_progress')`,
    );
    const verdicts = await c.query(
      `SELECT count(*)::int AS n FROM annotation.annotations a
       WHERE EXISTS (SELECT 1 FROM annotation.events e WHERE e.annotation_id = a.annotation_id AND e.payload ? 'verdict')
         AND NOT EXISTS (
           SELECT 1 FROM annotation.events h
           WHERE h.annotation_id = a.annotation_id
             AND h.payload->'actor'->>'kind' = 'human'
             AND h.payload->>'type' IN ('commented', 'resolved', 'status_changed', 'triaged', 'reopened', 'recategorized')
             AND h.seq > (SELECT max(v.seq) FROM annotation.events v WHERE v.annotation_id = a.annotation_id AND v.payload ? 'verdict')
         )`,
    );
    return { triage: triage.rows[0].n as number, verdicts: verdicts.rows[0].n as number };
  });
  return { repo, books, counts, shortSha: (repo.processed_sha || repo.tip || '').slice(0, 7) };
}

function quoteOf(ann: Projection): Quote | null {
  return ((ann.target?.selector as { quote?: Quote } | undefined)?.quote) ?? null;
}

export interface PanelItem {
  id: string;
  category: string;
  label: string;
  color: string;
  action: string;
  severity: string;
  status: string;
  triage: string;
  anchorState: string;
  body: string;
  start: number | null;
  end: number | null;
  exact: string | null;
}

function panelItem(ann: Projection, categories: Category[], sourceText: string | null): PanelItem {
  const cat = categories.find((c) => c.id === ann.category);
  const quote = quoteOf(ann);
  let start: number | null = (ann.target?.selector as { position?: { start: number } } | undefined)?.position?.start ?? null;
  let end: number | null = (ann.target?.selector as { position?: { end: number } } | undefined)?.position?.end ?? null;
  if (quote && sourceText) {
    const located = locateQuote(sourceText, quote);
    if (located) {
      start = located.start;
      end = located.end;
    }
  }
  return {
    id: ann.annotationId,
    category: ann.category,
    label: cat?.label ?? ann.category,
    color: cat?.color ?? '#2563eb',
    action: ann.action,
    severity: ann.severity,
    status: ann.status,
    triage: ann.triage,
    anchorState: ann.anchorState,
    body: ann.body,
    start,
    end,
    exact: quote?.exact ?? null,
  };
}

export async function bookView(bookId: string) {
  const data = await shell();
  const cfg = loadConfig();
  if (!data.repo.tip) return { ...data, book: null, chapters: [] as { id: string; title: string; file: string; kind: string }[] };
  const root = treeAt(cfg, data.repo.tip);
  const entry = listBooks(root).find((b) => b.id === bookId);
  if (!entry) return { ...data, book: null, chapters: [] };
  const model = loadBook(root, entry);
  return {
    ...data,
    book: { id: model.id, title: model.title, lang: model.lang },
    chapters: chaptersOf(model).map((c) => ({ id: c.id, title: c.title, file: c.file, kind: c.kind, status: c.status })),
    categories: getCategories(bookId, root),
  };
}

export async function chapterView(bookId: string, piece: string) {
  const data = await bookView(bookId);
  if (!data.book) return null;
  const chapter = data.chapters.find((c) => c.id === piece);
  if (!chapter || chapter.status === 'planned') return null;
  const cfg = loadConfig();
  const sourcePath = `${bookId}/${chapter.file}`;
  const sha = data.repo.tip!;
  const text = readSource(cfg, sha, sourcePath);
  const rendered = render(text, { path: sourcePath });
  rendered.sourceMap.source = sourcePath;
  const categories = getCategories(bookId, treeAt(cfg, sha));
  const anns = await withTx(async (c) => {
    const { ensureRepo } = await import('./store.ts');
    const repo = await ensureRepo(c, cfg.booksOwner, cfg.booksName, cfg.booksBranch);
    const page = await listAnnotations(c, { repoId: repo.id, chapter: sourcePath, limit: 200 });
    return page.items;
  });
  const items = anns.map((a) => panelItem(a, categories, rendered.source)).sort((a, b) => (a.start ?? 1e12) - (b.start ?? 1e12));
  return { ...data, chapter, sourcePath, sha, rendered, categories, items };
}

export async function triageView() {
  const data = await shell();
  const cfg = loadConfig();
  const rows = await withTx(async (c) => {
    const res = await c.query(
      `SELECT annotation_id FROM annotation.annotations WHERE triage <> 'none' AND status IN ('open', 'in_progress') ORDER BY last_seq DESC`,
    );
    const items = [];
    for (const row of res.rows) {
      const ann = await getAnnotation(c, row.annotation_id);
      if (!ann) continue;
      let original: string | null = null;
      let proposed: string | null = null;
      const events = await eventsFor(c, ann.annotationId);
      const created = events.find((e) => e.payload.type === 'created');
      const quote = (created?.payload.target as { selector?: { quote?: Quote } } | undefined)?.selector?.quote;
      original = quote?.exact ?? null;
      proposed = quoteOf(ann)?.exact ?? null;
      let current = '';
      if (ann.source && data.repo.tip) {
        try {
          current = readSource(cfg, data.repo.tip, ann.source);
        } catch {
          current = '';
        }
      }
      items.push({ annotation: publicAnnotation(ann), original, proposed, missing: !current.includes(proposed ?? '\u0000') && ann.anchorState === 'orphaned' });
    }
    return items;
  });
  return { ...data, items: rows };
}

export async function verdictView() {
  const data = await shell();
  const rows = await withTx(async (c) => {
    const res = await c.query(
      `SELECT a.annotation_id FROM annotation.annotations a
       WHERE EXISTS (SELECT 1 FROM annotation.events e WHERE e.annotation_id = a.annotation_id AND e.payload ? 'verdict')
         AND NOT EXISTS (
           SELECT 1 FROM annotation.events h
           WHERE h.annotation_id = a.annotation_id
             AND h.payload->'actor'->>'kind' = 'human'
             AND h.payload->>'type' IN ('commented', 'resolved', 'status_changed', 'triaged', 'reopened', 'recategorized')
             AND h.seq > (SELECT max(v.seq) FROM annotation.events v WHERE v.annotation_id = a.annotation_id AND v.payload ? 'verdict')
         )
       ORDER BY a.last_seq DESC`,
    );
    const items = [];
    for (const row of res.rows) {
      const ann = await getAnnotation(c, row.annotation_id);
      if (!ann) continue;
      const events = await eventsFor(c, ann.annotationId);
      const verdict = [...events].reverse().find((e) => e.payload.verdict);
      items.push({ annotation: publicAnnotation(ann), verdict: verdict?.payload ?? null, seq: verdict?.seq ?? null });
    }
    return items;
  });
  return { ...data, items: rows };
}

export async function detailView(id: string) {
  const data = await shell();
  const found = await withTx(async (c) => {
    const ann = await getAnnotation(c, id);
    if (!ann) return null;
    return { annotation: publicAnnotation(ann), events: await eventsFor(c, id) };
  });
  return found ? { ...data, ...found } : null;
}

export async function searchView(q: string) {
  const data = await shell();
  const query = q.trim();
  const items = await withTx(async (c) => {
    if (!query) return [];
    const res = await c.query(
      `SELECT annotation_id FROM annotation.annotations
       WHERE body ILIKE $1 OR coalesce(suggested_text, '') ILIKE $1 OR category ILIKE $1
       ORDER BY last_seq DESC LIMIT 50`,
      [`%${query.replace(/[%_]/g, '')}%`],
    );
    const out = [];
    for (const row of res.rows) {
      const ann = await getAnnotation(c, row.annotation_id);
      if (ann) out.push(publicAnnotation(ann));
    }
    return out;
  });
  return { ...data, query, items };
}
