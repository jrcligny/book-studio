/** Markdown to HTML for the annotation app. Pure: no file access; every input comes through the options. */
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import { normalizeSource } from '../text.ts';
import { blockify, collectSourceMap } from './blocks.ts';
import { callouts } from './callouts.ts';
import { crossrefs } from './crossrefs.ts';
import { captions, headingIds } from './headings.ts';
import { rewriteLinks } from './links.ts';
import { mermaid } from './mermaid.ts';
import { attachRuns } from './positions.ts';
import type { Ctx, HNode, RenderOptions, RenderResult } from './types.ts';

/** Renders one Markdown file. */
export function render(markdown: string, opts: RenderOptions = {}): RenderResult {
  const source = normalizeSource(markdown);
  const ctx: Ctx = {
    source, opts,
    headings: [], anchors: [], crossrefs: [],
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
    crossrefs: ctx.crossrefs,
  };
}

function transform(tree: HNode, ctx: Ctx) {
  attachRuns(tree, ctx.source);
  headingIds(tree, ctx);
  captions(tree, ctx);
  rewriteLinks(tree, ctx);
  callouts(tree, ctx);
  mermaid(tree);
  if (ctx.opts.crossref) crossrefs(tree, ctx);
  blockify(tree, ctx);
}

export { DEFAULT_CALLOUTS } from './callouts.ts';
export type { CrossrefQuery, CrossrefType, Heading, RenderOptions, RenderResult } from './types.ts';
