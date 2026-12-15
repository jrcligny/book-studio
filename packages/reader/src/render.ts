// Markdown → HTML rendering shared by the site and the annotation tool.
// Pure function: no file access, all context comes through the options.
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { visit, SKIP } from 'unist-util-visit';
import { toString as hastToString } from 'hast-util-to-string';
import { GithubSlugger, normalizeSource, tolerantPattern, romanToInt } from './text.ts';
import { alignText, sliceRuns, type ValueRun, type SourceMap, type SourceMapBlock, type Run } from './sourcemap.ts';
import type { Density, GlossaryEntry } from './types.ts';

type HNode = any;

export type CrossrefType = 'chapter' | 'part' | 'appendix' | 'figure' | 'table' | 'example';
export interface CrossrefQuery { type: CrossrefType; /** chapter number, part number (Roman numeral converted), appendix letter (lower case) or "2-1" */ key: string }

export interface GlossaryState {
  /** Entries already linked in the book ("first" policy) */
  linkedInBook: Set<string>;
}

export interface RenderOptions {
  /** Source path, copied into the source map */
  path?: string;
  /** Glossary entries to recognise */
  glossary?: GlossaryEntry[];
  /** URL of a glossary entry (default: #id) */
  glossaryHref?: (entryId: string) => string;
  /** State shared by the pages of a book */
  glossaryState?: GlossaryState;
  /** Link density (default: chapter = first occurrence per page) */
  density?: Density;
  /** Rewrites Markdown links (e.g. 03-ch02.md#x → /book/chapter-2/#x). Returning null leaves the link unchanged. */
  resolveLink?: (href: string) => string | null;
  /** Resolves textual cross-references ("le Chapitre 4", "Figure 2-1"). null: no link. false: disabled. */
  crossref?: ((q: CrossrefQuery) => string | null) | false;
  /** Callout label → type ("Point clé" → key) */
  callouts?: Record<string, string>;
  /** Glossary page: ids on table rows, no links to itself */
  isGlossaryPage?: boolean;
}

export interface Heading { depth: number; id: string; text: string }

export interface RenderResult {
  html: string;
  sourceMap: SourceMap;
  /** Normalised source (LF, NFC) that positions refer to */
  source: string;
  title: string;
  headings: Heading[];
  /** Ids present in the page (headings, captions, definitions) */
  anchors: string[];
  /** Glossary links emitted: entry → count */
  glossaryLinks: Record<string, number>;
  /** Definitions found: entry → anchor */
  definitions: Record<string, string>;
  /** Links produced by textual cross-references */
  crossrefs: { text: string; href: string }[];
}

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

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'pre']);
const CONTAINER_TAGS = new Set(['ul', 'ol', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'div', 'section', 'li']);
const NO_LINK_ANCESTORS = new Set(['a', 'code', 'pre', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dfn']);

/** Renders one Markdown file. */
export function render(markdown: string, opts: RenderOptions = {}): RenderResult {
  const source = normalizeSource(markdown);
  const ctx: Ctx = {
    source, opts,
    headings: [], anchors: [], glossaryLinks: {}, definitions: {}, crossrefs: [],
    title: '',
  };
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype)
    .use(() => (tree: HNode) => transform(tree, ctx));
  const mdast = processor.parse(source);
  const hast = processor.runSync(mdast) as HNode;
  const sourceMap = collectSourceMap(hast, ctx);
  const html = unified().use(rehypeStringify).stringify(hast);
  return {
    html, sourceMap, source, title: ctx.title, headings: ctx.headings, anchors: ctx.anchors,
    glossaryLinks: ctx.glossaryLinks, definitions: ctx.definitions, crossrefs: ctx.crossrefs,
  };
}

interface Ctx {
  source: string;
  opts: RenderOptions;
  headings: Heading[];
  anchors: string[];
  glossaryLinks: Record<string, number>;
  definitions: Record<string, string>;
  crossrefs: { text: string; href: string }[];
  title: string;
}

function transform(tree: HNode, ctx: Ctx) {
  attachRuns(tree, ctx.source);
  headingIds(tree, ctx);
  captions(tree, ctx);
  rewriteLinks(tree, ctx);
  callouts(tree, ctx);
  mermaid(tree);
  if (ctx.opts.isGlossaryPage) glossaryRowIds(tree, ctx);
  if (ctx.opts.crossref) crossrefs(tree, ctx);
  if (ctx.opts.glossary?.length && !ctx.opts.isGlossaryPage && ctx.opts.density !== 'none') glossaryLinks(tree, ctx);
  blockify(tree, ctx);
}

// ---------------------------------------------------------------- positions

/** Attaches to every text node the runs that link it to the source. */
function attachRuns(tree: HNode, source: string) {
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

function runsOf(node: HNode): ValueRun[] {
  return node.data?.runs ?? [];
}

/** Replaces a text node with pieces, some of them wrapped in an element. */
function splitText(parent: HNode, index: number, pieces: { start: number; end: number; wrap: (child: HNode) => HNode }[]): number {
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

// ---------------------------------------------------------------- headings, captions

function headingIds(tree: HNode, ctx: Ctx) {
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

const CAPTION_RE = /^(Figure|Tableau|Exemple)\s+([A-Z0-9]+-\d+)\s*[.—-]/;
/** French caption word → English id prefix */
const CAPTION_KIND: Record<string, 'figure' | 'table' | 'example'> = { Figure: 'figure', Tableau: 'table', Exemple: 'example' };

function captions(tree: HNode, ctx: Ctx) {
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

// ---------------------------------------------------------------- links

function rewriteLinks(tree: HNode, ctx: Ctx) {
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

// ---------------------------------------------------------------- callouts

function callouts(tree: HNode, ctx: Ctx) {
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

// ---------------------------------------------------------------- Mermaid

function mermaid(tree: HNode) {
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

// ---------------------------------------------------------------- glossary page

function glossaryRowIds(tree: HNode, ctx: Ctx) {
  const entries = ctx.opts.glossary ?? [];
  const byTerm = new Map(entries.map((e) => [e.term.replace(/\*/g, '').trim(), e.id]));
  let first = true;
  visit(tree, 'element', (node: HNode) => {
    if (node.tagName !== 'table') return;
    if (!first) return SKIP; // main table only
    first = false;
    visit(node, 'element', (tr: HNode) => {
      if (tr.tagName !== 'tr') return;
      const td = tr.children.find((c: HNode) => c.tagName === 'td');
      if (!td) return;
      const id = byTerm.get(hastToString(td).trim());
      if (id) { tr.properties.id = id; ctx.anchors.push(id); }
    });
    return SKIP;
  });
}

// ---------------------------------------------------------------- textual cross-references

const XREF_RE = new RegExp(
  [
    String.raw`(?<chap>(?<![\p{L}])(?:[Cc]hapitres?|[Cc]hap\.)\s(?<cn>\d+)(?<more>(?:(?:,\s|\s(?:et|à|ou)\s)\d+)*))`,
    String.raw`(?<num>(?<![\p{L}])(?<nk>Figure|Tableau|Exemple)s?\s(?<nkey>[A-Z0-9]+-\d+))`,
    String.raw`(?<part>(?<![\p{L}])[Pp]arties?\s(?<pn>[IVX]+)(?![\p{L}]))`,
    String.raw`(?<annex>(?<![\p{L}])[Aa]nnexe\s(?<al>[A-Z])(?![\p{L}]))`,
  ].join('|'),
  'gu',
);

function crossrefs(tree: HNode, ctx: Ctx) {
  const resolve = ctx.opts.crossref as (q: CrossrefQuery) => string | null;
  eachLinkableText(tree, (parent, index, node) => {
    const pieces: { start: number; end: number; wrap: (c: HNode) => HNode }[] = [];
    const v: string = node.value;
    const link = (start: number, end: number, q: CrossrefQuery) => {
      const href = resolve(q);
      if (!href) return;
      ctx.crossrefs.push({ text: v.slice(start, end), href });
      pieces.push({ start, end, wrap: (c) => ({ type: 'element', tagName: 'a', properties: { href, className: ['xref'] }, children: [c] }) });
    };
    for (const m of v.matchAll(XREF_RE)) {
      const g = m.groups!;
      const at = m.index!;
      if (g.chap) {
        const headLen = g.chap.length - (g.more?.length ?? 0);
        link(at, at + headLen, { type: 'chapter', key: g.cn });
        if (g.more) {
          for (const mm of g.more.matchAll(/\d+/g)) {
            const s = at + headLen + mm.index!;
            link(s, s + mm[0].length, { type: 'chapter', key: mm[0] });
          }
        }
      } else if (g.num) {
        link(at, at + g.num.length, { type: CAPTION_KIND[g.nk], key: g.nkey });
      } else if (g.part) {
        link(at, at + g.part.length, { type: 'part', key: String(romanToInt(g.pn)) });
      } else if (g.annex) {
        link(at, at + g.annex.length, { type: 'appendix', key: g.al.toLowerCase() });
      }
    }
    return pieces.length ? splitText(parent, index, pieces) : 1;
  });
}

/** Walks the text nodes that may receive a link; the callback returns how many nodes it produced. */
function eachLinkableText(tree: HNode, fn: (parent: HNode, index: number, node: HNode, ancestors: HNode[]) => number) {
  const walk = (node: HNode, ancestors: HNode[]) => {
    if (node.type === 'element') {
      if (NO_LINK_ANCESTORS.has(node.tagName)) return;
      const cls: string[] = node.properties?.className ?? [];
      if (cls.includes('caption') || cls.includes('mermaid-block')) return;
    }
    const kids = node.children ?? [];
    for (let i = 0; i < kids.length;) {
      const c = kids[i];
      if (c.type === 'text') i += fn(node, i, c, ancestors);
      else { walk(c, [...ancestors, node]); i++; }
    }
  };
  walk(tree, []);
}

// ---------------------------------------------------------------- glossary

interface Matcher { entry: GlossaryEntry; target: string; re: RegExp }

export function buildMatchers(entries: GlossaryEntry[]): Matcher[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const out: Matcher[] = [];
  for (const e of entries) {
    const target = e.see && byId.has(e.see) ? e.see : e.id;
    const plain = e.term.replace(/\*/g, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
    const forms = [...new Set([plain, ...(e.forms ?? [])])].sort((a, b) => b.length - a.length);
    const B = String.raw`(?<![\p{L}\p{N}_\-])`, A = String.raw`(?![\p{L}\p{N}_\-])`;
    const pats = forms.map(tolerantPattern);
    if (pats.length) out.push({ entry: e, target, re: new RegExp(`${B}(?:${pats.join('|')})${A}`, e.case_sensitive ? 'gu' : 'giu') });
    const aliases = (e.aliases ?? []).sort((a, b) => b.length - a.length).map(tolerantPattern);
    if (aliases.length) out.push({ entry: e, target, re: new RegExp(`${B}(?:${aliases.join('|')})${A}`, 'gu') });
  }
  return out;
}

const matcherCache = new WeakMap<GlossaryEntry[], Matcher[]>();

function glossaryLinks(tree: HNode, ctx: Ctx) {
  const entries = ctx.opts.glossary!;
  let matchers = matcherCache.get(entries);
  if (!matchers) { matchers = buildMatchers(entries); matcherCache.set(entries, matchers); }
  const density = ctx.opts.density ?? 'chapter';
  const state = ctx.opts.glossaryState ?? { linkedInBook: new Set<string>() };
  const href = ctx.opts.glossaryHref ?? ((id: string) => `#${id}`);
  let scope = new Set<string>();
  const byId = new Map(entries.map((e) => [e.id, e]));

  const eligible = (target: string) => {
    const e = byId.get(target)!;
    const policy = e.link ?? 'auto';
    if (policy === 'never') return false;
    if (policy === 'first') return !state.linkedInBook.has(target);
    if (density === 'all') return true;
    return !scope.has(target);
  };

  // definitions: <strong>term</strong> (<em>English</em>) or <em>term</em> (<em>English</em>)
  const isDefinition = (parent: HNode, node: HNode, ancestors: HNode[]): boolean => {
    if (!['strong', 'em'].includes(parent.tagName)) return false;
    const gp = ancestors[ancestors.length - 1];
    if (!gp) return false;
    const i = gp.children.indexOf(parent);
    const next = gp.children[i + 1], after = gp.children[i + 2];
    return parent.children.length === 1 && next?.type === 'text' && /^\s\($/.test(next.value.slice(0, 2)) && after?.tagName === 'em';
  };

  const walkRoot = (node: HNode) => {
    // "section" density: reset at every h2
    if (density === 'section') {
      for (const c of node.children) {
        if (c.tagName === 'h2') scope = new Set();
        linkIn(c);
      }
    } else linkIn(node);
  };

  const linkIn = (root: HNode) => eachLinkableText({ type: 'root', children: [root] }, (parent, index, node, ancestors) => {
    const v: string = node.value;
    const found: { start: number; end: number; m: Matcher }[] = [];
    for (const m of matchers!) {
      m.re.lastIndex = 0;
      for (const r of v.matchAll(m.re)) found.push({ start: r.index!, end: r.index! + r[0].length, m });
    }
    if (!found.length) return 1;
    found.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
    const taken: typeof found = [];
    for (const f of found) if (!taken.some((t) => f.start < t.end && t.start < f.end)) taken.push(f);
    // definition: the whole node is the term
    if (taken.length === 1 && taken[0].start === 0 && taken[0].end === v.length && isDefinition(parent, node, ancestors)) {
      const t = taken[0].m.target;
      const anchor = `def-${t}`;
      if (!ctx.definitions[t] && !ctx.anchors.includes(anchor)) {
        parent.properties.id = anchor;
        parent.properties.className = [...(parent.properties.className ?? []), 'gloss-def'];
        parent.properties.dataGloss = t;
        ctx.definitions[t] = anchor;
        ctx.anchors.push(anchor);
        scope.add(t);
        state.linkedInBook.add(t);
        return 1;
      }
    }
    const pieces: { start: number; end: number; wrap: (c: HNode) => HNode }[] = [];
    for (const f of taken.sort((a, b) => a.start - b.start)) {
      const t = f.m.target;
      if (!eligible(t)) continue;
      scope.add(t);
      state.linkedInBook.add(t);
      ctx.glossaryLinks[t] = (ctx.glossaryLinks[t] ?? 0) + 1;
      pieces.push({
        start: f.start, end: f.end,
        wrap: (c) => ({ type: 'element', tagName: 'a', properties: { href: href(t), className: ['gloss'], dataGloss: t }, children: [c] }),
      });
    }
    return pieces.length ? splitText(parent, index, pieces) : 1;
  });

  walkRoot(tree);
}

// ---------------------------------------------------------------- blocks and source map

/** Sets data-sid / data-src on leaf blocks; wraps list item text. */
function blockify(tree: HNode, ctx: Ctx) {
  let n = 0;
  const range = (node: HNode): [number, number] | null => {
    if (node.position?.start?.offset != null) return [node.position.start.offset, node.position.end.offset];
    let lo = Infinity, hi = -Infinity;
    visit(node, 'text', (t: HNode) => {
      for (const [, s, l] of runsOf(t)) { lo = Math.min(lo, s); hi = Math.max(hi, s + l); }
    });
    return lo < hi ? [lo, hi] : null;
  };
  const mark = (node: HNode) => {
    node.properties.dataSid = `b${++n}`;
    const r = range(node);
    if (r) node.properties.dataSrc = `${r[0]}-${r[1]}`;
  };
  const walk = (node: HNode) => {
    if (node.type !== 'element' && node.type !== 'root') return;
    if (node.type === 'element' && BLOCK_TAGS.has(node.tagName)) { mark(node); return; }
    if (node.type === 'element' && node.tagName === 'li') {
      // group consecutive inline children into <span class="li-text">
      const out: HNode[] = [];
      let group: HNode[] = [];
      const flush = () => {
        if (group.some((g) => !(g.type === 'text' && !g.value.trim()))) {
          const span = { type: 'element', tagName: 'span', properties: { className: ['li-text'] }, children: group };
          mark(span);
          out.push(span);
        } else out.push(...group);
        group = [];
      };
      for (const c of node.children) {
        const isBlock = c.type === 'element' && (BLOCK_TAGS.has(c.tagName) || CONTAINER_TAGS.has(c.tagName));
        if (isBlock) { flush(); out.push(c); walk(c); } else group.push(c);
      }
      flush();
      node.children = out;
      return;
    }
    for (const c of node.children ?? []) walk(c);
  };
  walk(tree);
}

function collectSourceMap(tree: HNode, ctx: Ctx): SourceMap {
  const blocks: SourceMapBlock[] = [];
  visit(tree, 'element', (node: HNode) => {
    const sid = node.properties?.dataSid;
    if (!sid) return;
    const runs: Run[] = [];
    let off = 0;
    visit(node, 'text', (t: HNode) => {
      for (const [v, s, l] of runsOf(t)) {
        const last = runs[runs.length - 1];
        if (last && last[0] + last[2] === off + v && last[1] + last[2] === s) last[2] += l;
        else runs.push([off + v, s, l]);
      }
      off += t.value.length;
    });
    const [start, end] = String(node.properties.dataSrc ?? '0-0').split('-').map(Number);
    blocks.push({ sid, tag: node.tagName, start, end, length: off, runs });
    return SKIP;
  });
  return { version: 1, source: ctx.opts.path, unit: 'utf16', length: ctx.source.length, blocks };
}
