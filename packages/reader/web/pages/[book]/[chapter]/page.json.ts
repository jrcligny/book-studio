// Per-page data for the annotation tool: { book, chapter, source, title, headings, sourceMap }.
import type { APIRoute } from 'astro';
import { getSite } from '@/lib/site';

export function getStaticPaths() {
  return getSite().pages.map((p) => ({ params: { book: p.book.id, chapter: p.chapter.id }, props: { url: p.url } }));
}

export const GET: APIRoute = ({ props }) => {
  const p = getSite().pages.find((x) => x.url === props.url)!;
  const { title, headings, sourceMap } = p.result;
  return new Response(JSON.stringify({ book: p.book.id, chapter: p.chapter.id, source: p.srcPath, title, headings, sourceMap }), {
    headers: { 'content-type': 'application/json' },
  });
};
