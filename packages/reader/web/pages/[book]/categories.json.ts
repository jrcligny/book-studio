// Resolved annotation categories of one book (annotation SPEC §6.1), read by the capture form.
import type { APIRoute } from 'astro';
import { getSite } from '@/lib/site';

export function getStaticPaths() {
  return getSite().books.map((b) => ({ params: { book: b.book.id } }));
}

export const GET: APIRoute = ({ params }) => {
  const b = getSite().books.find((x) => x.book.id === params.book)!;
  return new Response(JSON.stringify(b.categories), { headers: { 'content-type': 'application/json' } });
};
