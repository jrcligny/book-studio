import { chaptersOf, getCategories, listBooks, loadBook, render, type Category } from '@jrcligny/reader';
import { locateQuote, type Quote } from '@book-studio/anchoring';
import { readSource, treeAt } from './books.ts';
import type { AppConfig } from './config.ts';
import { ensureReady, withTx } from './db.ts';
import { listAnnotations } from '../application/list-annotations.ts';
import { pendingVerdicts } from '../application/pending-verdicts.ts';
import { searchAnnotations } from '../application/search-annotations.ts';
import { shellCounts } from '../application/shell-counts.ts';
import { annotationThread } from '../application/annotation-thread.ts';
import { triageQueue } from '../application/triage-queue.ts';
import type { Projection } from '../domain/projection.ts';
import { annotationRepo, booksSource } from './write-ports.ts';
import { repoStatus } from './reconcile.ts';
import { publicAnnotation } from './http.ts';

export interface ShellData {
  repo: Awaited<ReturnType<typeof repoStatus>>;
  books: { id: string; title: string; dir: string; status?: string }[];
  counts: { triage: number; verdicts: number };
  shortSha: string;
}

export async function shell(cfg: AppConfig): Promise<ShellData> {
  await ensureReady(cfg);
  const repo = await withTx((c) => repoStatus(c, cfg));
  let books: ShellData['books'] = [];
  if (repo.tip && cfg.booksPath) {
    try {
      books = listBooks(treeAt(cfg, repo.tip)).map((b) => ({ id: b.id, title: b.title, dir: b.dir, status: b.status }));
    } catch {
      books = [];
    }
  }
  const counts = await withTx((c) => shellCounts(annotationRepo(c, cfg)));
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

export async function bookView(bookId: string, cfg: AppConfig) {
  const data = await shell(cfg);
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

export async function chapterView(bookId: string, piece: string, cfg: AppConfig) {
  const data = await bookView(bookId, cfg);
  if (!data.book) return null;
  const chapter = data.chapters.find((c) => c.id === piece);
  if (!chapter || chapter.status === 'planned') return null;
  const sourcePath = `${bookId}/${chapter.file}`;
  const sha = data.repo.tip!;
  const text = readSource(cfg, sha, sourcePath);
  const rendered = render(text, { path: sourcePath });
  rendered.sourceMap.source = sourcePath;
  const categories = getCategories(bookId, treeAt(cfg, sha));
  const anns = await withTx(async (c) => {
    const page = await listAnnotations(annotationRepo(c, cfg), { repoId: 0, chapter: sourcePath, limit: 200 });
    return page.items;
  });
  const items = anns.map((a) => panelItem(a, categories, rendered.source)).sort((a, b) => (a.start ?? 1e12) - (b.start ?? 1e12));
  return { ...data, chapter, sourcePath, sha, rendered, categories, items };
}

export async function triageView(cfg: AppConfig) {
  const data = await shell(cfg);
  const rows = await withTx(async (c) => {
    const queue = await triageQueue(annotationRepo(c, cfg), booksSource(cfg), data.repo.tip);
    return queue.map((item) => ({ ...item, annotation: publicAnnotation(item.annotation) }));
  });
  return { ...data, items: rows };
}

export async function verdictView(cfg: AppConfig) {
  const data = await shell(cfg);
  const rows = await withTx(async (c) => {
    const queue = await pendingVerdicts(annotationRepo(c, cfg));
    return queue.map((item) => ({ annotation: publicAnnotation(item.annotation), verdict: item.verdict, seq: item.seq }));
  });
  return { ...data, items: rows };
}

export async function detailView(id: string, cfg: AppConfig) {
  const data = await shell(cfg);
  const found = await withTx(async (c) => {
    const thread = await annotationThread(annotationRepo(c, cfg), id);
    if (!thread) return null;
    return { annotation: publicAnnotation(thread.annotation), events: thread.events };
  });
  return found ? { ...data, ...found } : null;
}

export async function searchView(q: string, cfg: AppConfig) {
  const data = await shell(cfg);
  const query = q.trim();
  const items = await withTx(async (c) => {
    const found = await searchAnnotations(annotationRepo(c, cfg), query);
    return found.map(publicAnnotation);
  });
  return { ...data, query, items };
}
