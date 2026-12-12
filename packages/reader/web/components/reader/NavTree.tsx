// Navigation tree: books › parts › chapters. Current page highlighted, planned pieces greyed out.
import * as React from 'react';
import { ChevronRight } from 'lucide-react';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import type { NavBook, NavChapter } from '../../../src/site/model.ts';

export interface NavTreeProps {
  nav: NavBook[];
  currentBook?: string;
  currentChapter?: string;
}

function ChapterItem({ c, current, lang }: { c: NavChapter; current: boolean; lang: string }) {
  if (!c.url) {
    return (
      <li className="flex items-baseline gap-2 rounded-md px-2 py-1 text-sm text-muted-foreground/70" aria-disabled="true">
        <span lang={lang}>{c.title}</span>
        <span className="shrink-0 text-[0.65rem] uppercase tracking-wide">planned</span>
      </li>
    );
  }
  return (
    <li>
      <a
        href={c.url}
        aria-current={current ? 'page' : undefined}
        lang={lang}
        className={cn(
          'block rounded-md px-2 py-1 text-sm text-foreground/80 hover:bg-accent hover:text-accent-foreground',
          current && 'bg-accent font-medium text-foreground ring-1 ring-border',
        )}
      >
        {c.title}
      </a>
    </li>
  );
}

function Toggle({ open, children, className }: { open: boolean; children: React.ReactNode; className?: string }) {
  return (
    <CollapsibleTrigger className={cn('group flex w-full items-start gap-1 rounded-md px-1 py-1 text-left hover:bg-accent', className)}>
      <ChevronRight aria-hidden className={cn('mt-0.5 size-4 shrink-0 transition-transform', open && 'rotate-90')} />
      <span className="min-w-0 flex-1">{children}</span>
    </CollapsibleTrigger>
  );
}

function PartNode({ part, book, currentChapter }: { part: NavBook['parts'][number]; book: NavBook; currentChapter?: string }) {
  const hasCurrent = part.chapters.some((c) => c.id === currentChapter);
  const planned = part.chapters.every((c) => !c.url);
  const [open, setOpen] = React.useState(hasCurrent);
  const items = (
    <ul className="space-y-0.5">
      {part.chapters.map((c) => <ChapterItem key={c.id} c={c} lang={book.lang} current={c.id === currentChapter} />)}
    </ul>
  );
  if (!part.title) return <div className="pl-5">{items}</div>;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="pl-3">
      <Toggle open={open} className={cn('text-sm', planned ? 'text-muted-foreground/70' : 'text-muted-foreground')}>
        <span lang={book.lang}>{part.title}</span>
      </Toggle>
      <CollapsibleContent className="pl-4">{items}</CollapsibleContent>
    </Collapsible>
  );
}

function BookNode({ book, currentBook, currentChapter }: { book: NavBook; currentBook?: string; currentChapter?: string }) {
  const isCurrent = book.id === currentBook;
  const [open, setOpen] = React.useState(isCurrent);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex items-start">
        <Toggle open={open} className="w-auto shrink-0 px-1"><span className="sr-only">Toggle {book.title}</span></Toggle>
        <a
          href={book.url}
          lang={book.lang}
          aria-current={isCurrent && !currentChapter ? 'page' : undefined}
          className={cn('min-w-0 flex-1 rounded-md px-1 py-1 text-sm font-semibold hover:underline', isCurrent && 'text-foreground')}
        >
          {book.title}
        </a>
      </div>
      <CollapsibleContent className="space-y-1 pb-2">
        {book.parts.map((p) => <PartNode key={p.id} part={p} book={book} currentChapter={isCurrent ? currentChapter : undefined} />)}
      </CollapsibleContent>
    </Collapsible>
  );
}

export function NavTree({ nav, currentBook, currentChapter }: NavTreeProps) {
  return (
    <nav aria-label="Books and chapters" className="space-y-1">
      {nav.map((b) => <BookNode key={b.id} book={b} currentBook={currentBook} currentChapter={currentChapter} />)}
    </nav>
  );
}
