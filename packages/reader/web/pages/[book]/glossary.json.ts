// Glossary tooltip data of one book.
import type { APIRoute } from 'astro';
import { getSite } from '@/lib/site';

export function getStaticPaths() {
  return getSite().books.map((b) => ({ params: { book: b.book.id } }));
}

export const GET: APIRoute = ({ params }) => {
  const b = getSite().books.find((x) => x.book.id === params.book)!;
  return new Response(JSON.stringify(b.tips), { headers: { 'content-type': 'application/json' } });
};
