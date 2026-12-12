// Site model: renders every written piece of every book once and computes everything
// the site needs (URLs, navigation tree, previous/next, glossary tooltips, categories,
// statistics, broken cross-references). Framework-free: the Astro pages and the tests
// both consume it.
import { readFileSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { render, type CrossrefQuery, type GlossaryState, type RenderResult } from '../render.ts';
import { listBooks, loadBook, loadReaderConfig, chaptersOf } from '../books.ts';
import { loadGlossary } from '../glossary.ts';
import { getCategories } from '../categories.ts';
import { stripMd } from '../text.ts';
import type { Book, Category, Chapter, Glossary, Part, ReaderConfig } from '../types.ts';

export interface SiteOptions {
  root: string;
  /** URL base path, with leading and trailing slash (GitHub Pages project site: /<repo>/) */
  base?: string;
  /** owner/repo, for "view source on GitHub" links */
  repo?: string;
  branch?: string;
}

export interface Link { url: string; title: string }

export interface PageModel {
  book: Book;
  chapter: Chapter;
  part: Part;
  url: string;
  /** Source path relative to the repository root */
  srcPath: string;
  githubUrl: string;
  result: RenderResult;
  prev: Link | null;
  next: Link | null;
}

export interface GlossaryTip {
  term: string; en: string; definition: string; introduced: string;
  /** URL of the glossary entry */
  url: string | null;
  /** Where the term is defined in the text */
  def: Link | null;
  see: string | null;
}

export interface NavChapter { id: string; title: string; url: string | null; status: Chapter['status'] }
export interface NavPart { id: string; title: string | null; chapters: NavChapter[] }
export interface NavBook { id: string; title: string; url: string; lang: string; parts: NavPart[] }

export interface BookStats {
  id: string; pages: number; glossaryEntries: number; glossaryLinks: number;
  linkedEntries: number; definitions: number; crossrefs: number;
}

export interface BookModel {
  book: Book;
  config: ReaderConfig;
  glossary: Glossary | null;
  url: string;
  homeHtml: string;
  firstPage: Link | null;
  tips: Record<string, GlossaryTip>;
  categories: Category[];
  stats: BookStats;
}

export interface SiteModel {
  base: string;
  repo: string;
  branch: string;
  homeHtml: string;
  books: BookModel[];
  pages: PageModel[];
  nav: NavBook[];
  brokenLinks: { page: string; href: string; text: string }[];
}

const cache = new Map<string, SiteModel>();

/** Builds (once per root/base) the model of the whole site. */
export function buildSiteModel(opts: SiteOptions): SiteModel {
  const base = opts.base ?? '/';
  const repo = opts.repo ?? process.env.GITHUB_REPOSITORY ?? 'jrcligny/ai-generated-books';
  const branch = opts.branch ?? 'main';
  const key = `${opts.root}|${base}|${repo}|${branch}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const { root } = opts;
  const blob = (p: string) => `https://github.com/${repo}/blob/${branch}/${p}`;
  const books = listBooks(root).map((e) => loadBook(root, e));
  const pageUrl = (b: Book, c: Chapter) => `${base}${b.id}/${c.id}/`;

  // source file (relative to the repository) → page URL
  const fileToUrl = new Map<string, string>([['README.md', base]]);
  for (const b of books) {
    fileToUrl.set(`${b.dir}/README.md`, `${base}${b.id}/`);
    for (const c of chaptersOf(b)) {
      if (c.status !== 'written') continue;
      fileToUrl.set(`${b.dir}/${c.file}`, pageUrl(b, c));
      for (const a of c.aliases ?? []) fileToUrl.set(`${b.dir}/${a}`, pageUrl(b, c));
    }
  }
  const linkResolver = (srcDir: string) => (href: string) => {
    const [path, hash] = href.split('#');
    if (!path) return null;
    const target = posix.normalize(posix.join(srcDir, decodeURI(path)));
    const url = fileToUrl.get(target);
    if (url != null) return url + (hash ? `#${hash}` : '');
    if (existsSync(join(root, target))) return blob(target) + (hash ? `#${hash}` : '');
    return null;
  };

  const pages: PageModel[] = [];
  const bookModels: BookModel[] = [];
  const pending: { page: PageModel; href: string; text: string }[] = [];

  for (const book of books) {
    const config = loadReaderConfig(root, book.dir);
    const glossary = loadGlossary(join(root, book.dir));
    const entries = glossary?.entries ?? [];
    const written = chaptersOf(book).filter((c) => c.status === 'written');
    const glossaryChapter = written.find((c) => c.kind === 'glossary');
    const state: GlossaryState = { linkedInBook: new Set() };
    const definitions: Record<string, Link & { anchor: string }> = {};
    const stats: BookStats = { id: book.id, pages: 0, glossaryEntries: entries.length, glossaryLinks: 0, linkedEntries: 0, definitions: 0, crossrefs: 0 };
    const linked = new Set<string>();
    const partOf = (c: Chapter) => book.parts.find((p) => p.chapters.includes(c))!;
    const link = (c: Chapter | undefined): Link | null => (c ? { url: pageUrl(book, c), title: c.title } : null);

    for (const chapter of written) {
      const url = pageUrl(book, chapter);
      const srcPath = `${book.dir}/${chapter.file}`;
      const crossref = (q: CrossrefQuery): string | null => {
        let target: Chapter | undefined, hash = '';
        if (q.type === 'chapter') target = written.find((c) => c.kind === 'chapter' && String(c.number) === q.key);
        else if (q.type === 'part') target = written.find((c) => c.kind === 'part' && String(c.number) === q.key);
        else if (q.type === 'appendix') target = written.find((c) => c.id === `appendix-${q.key}`);
        else {
          const [prefix] = q.key.split('-');
          target = /^\d+$/.test(prefix)
            ? written.find((c) => c.kind === 'chapter' && String(c.number) === prefix)
            : prefix === 'G' ? glossaryChapter : written.find((c) => c.id === `appendix-${prefix.toLowerCase()}`);
          hash = `#${q.type}-${q.key.toLowerCase()}`;
        }
        if (!target) return null;
        if (target === chapter) return hash || null;
        return pageUrl(book, target) + hash;
      };
      const result = render(readFileSync(join(root, srcPath), 'utf8'), {
        path: srcPath,
        glossary: entries,
        glossaryState: state,
        glossaryHref: (id) => (glossaryChapter ? (glossaryChapter === chapter ? '' : pageUrl(book, glossaryChapter)) : '') + `#${id}`,
        density: config.glossary_link_density,
        resolveLink: linkResolver(book.dir),
        crossref: config.crossrefs ? crossref : false,
        callouts: config.callouts,
        isGlossaryPage: chapter === glossaryChapter,
      });
      const i = written.indexOf(chapter);
      const page: PageModel = {
        book, chapter, part: partOf(chapter), url, srcPath, githubUrl: blob(srcPath), result,
        prev: link(written[i - 1]), next: link(written[i + 1]),
      };
      pages.push(page);
      for (const x of result.crossrefs) pending.push({ page, href: x.href, text: x.text });
      for (const [id, anchor] of Object.entries(result.definitions)) {
        definitions[id] ??= { url: `${url}#${anchor}`, title: chapter.title, anchor };
      }
      for (const [id, n] of Object.entries(result.glossaryLinks)) { stats.glossaryLinks += n; linked.add(id); }
      stats.crossrefs += result.crossrefs.length;
      stats.pages++;
    }
    stats.definitions = Object.keys(definitions).length;
    stats.linkedEntries = linked.size;

    const tips: Record<string, GlossaryTip> = {};
    for (const e of entries) {
      tips[e.id] = {
        term: stripMd(e.term), en: stripMd(e.en), definition: stripMd(e.definition), introduced: stripMd(e.introduced),
        url: glossaryChapter ? `${pageUrl(book, glossaryChapter)}#${e.id}` : null,
        def: definitions[e.id] ? { url: definitions[e.id].url, title: definitions[e.id].title } : null,
        see: e.see ?? null,
      };
    }
    let categories: Category[] = [];
    try { categories = getCategories(book.id, root); } catch { /* reported by npm run check */ }
    const home = render(readFileSync(join(root, book.dir, 'README.md'), 'utf8'), { resolveLink: linkResolver(book.dir), crossref: false });
    bookModels.push({
      book, config, glossary, url: `${base}${book.id}/`, homeHtml: home.html,
      firstPage: link(written[0]), tips, categories, stats,
    });
  }

  // cross-references pointing to a missing anchor
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const brokenLinks: SiteModel['brokenLinks'] = [];
  for (const l of pending) {
    const [path, hash] = l.href.split('#');
    const target = path ? byUrl.get(path) : l.page;
    if (!target || (hash && !target.result.anchors.includes(hash))) brokenLinks.push({ page: l.page.url, href: l.href, text: l.text });
  }

  const nav: NavBook[] = books.map((b) => ({
    id: b.id, title: b.title, url: `${base}${b.id}/`, lang: b.lang,
    parts: b.parts.map((p) => ({
      id: p.id, title: p.title,
      chapters: p.chapters.map((c) => ({ id: c.id, title: c.title, status: c.status, url: c.status === 'written' ? pageUrl(b, c) : null })),
    })),
  }));

  const homeHtml = render(readFileSync(join(root, 'README.md'), 'utf8'), { resolveLink: linkResolver(''), crossref: false }).html;
  const model: SiteModel = { base, repo, branch, homeHtml, books: bookModels, pages, nav, brokenLinks };
  cache.set(key, model);
  return model;
}
