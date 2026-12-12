// Previous / next buttons with the target title. Static (no hydration).
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface L { url: string; title: string }

export function Pager({ prev, next, contents, lang }: { prev: L | null; next: L | null; contents: L; lang: string }) {
  const item = (l: L | null, dir: 'prev' | 'next') => {
    const target = l ?? contents;
    const label = l ? (dir === 'prev' ? 'Previous' : 'Next') : 'Contents';
    const Icon = !l ? BookOpen : dir === 'prev' ? ArrowLeft : ArrowRight;
    return (
      <Button asChild variant="outline" className={`h-auto flex-1 basis-0 whitespace-normal py-2 ${dir === 'next' ? 'justify-end text-right' : 'justify-start text-left'}`}>
        <a href={target.url} rel={l ? dir : undefined} className="flex flex-col items-stretch gap-0.5">
          <span className={`flex items-center gap-1 text-xs text-muted-foreground ${dir === 'next' ? 'justify-end' : ''}`}>
            {dir === 'prev' && <Icon className="size-3" aria-hidden />}{label}{dir === 'next' && <Icon className="size-3" aria-hidden />}
          </span>
          <span className="font-medium text-primary" lang={lang}>{target.title}</span>
        </a>
      </Button>
    );
  };
  return (
    <nav aria-label="Previous and next pages" className="pager my-4 flex flex-col gap-3 sm:flex-row">
      {item(prev, 'prev')}
      {item(next, 'next')}
    </nav>
  );
}
