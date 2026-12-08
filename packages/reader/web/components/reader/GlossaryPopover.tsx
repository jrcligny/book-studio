// Glossary tooltips: one Popover anchored on the hovered / focused / tapped glossary link.
// The links stay plain <a class="gloss"> in the static article, so the annotatable text is untouched.
import * as React from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import type { GlossaryTip } from '../../../src/site/model.ts';

export function GlossaryPopover({ dataUrl }: { dataUrl: string }) {
  const [tips, setTips] = React.useState<Record<string, GlossaryTip> | null>(null);
  const [anchor, setAnchor] = React.useState<HTMLAnchorElement | null>(null);
  const anchorRef = React.useRef<HTMLAnchorElement | null>(null);
  const closeTimer = React.useRef<number | undefined>(undefined);
  const load = React.useCallback(() => {
    if (tips) return;
    fetch(dataUrl).then((r) => r.json()).then(setTips).catch(() => setTips({}));
  }, [tips, dataUrl]);

  const open = React.useCallback((a: HTMLAnchorElement) => {
    window.clearTimeout(closeTimer.current);
    load();
    anchorRef.current = a;
    setAnchor(a);
  }, [load]);
  const close = React.useCallback((delay = 200) => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setAnchor(null), delay);
  }, []);

  React.useEffect(() => {
    const target = (e: Event) => (e.target as HTMLElement)?.closest?.('a.gloss') as HTMLAnchorElement | null;
    const over = (e: Event) => { const a = target(e); if (a) open(a); };
    const out = (e: Event) => { if (target(e)) close(); };
    const focus = (e: Event) => { const a = target(e); if (a) open(a); };
    const blur = (e: Event) => { if (target(e)) close(150); };
    const click = (e: MouseEvent) => {
      const a = target(e);
      // touch screens: first tap opens the tooltip, second tap follows the link
      if (a && matchMedia('(hover: none)').matches && anchorRef.current !== a) { e.preventDefault(); open(a); }
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mouseout', out);
    document.addEventListener('focusin', focus);
    document.addEventListener('focusout', blur);
    document.addEventListener('click', click);
    return () => {
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mouseout', out);
      document.removeEventListener('focusin', focus);
      document.removeEventListener('focusout', blur);
      document.removeEventListener('click', click);
    };
  }, [open, close]);

  React.useEffect(() => {
    if (!anchor) return;
    anchor.setAttribute('aria-describedby', 'gloss-tip');
    return () => anchor.removeAttribute('aria-describedby');
  }, [anchor]);

  const tip = anchor && tips ? tips[anchor.dataset.gloss ?? ''] : null;
  const here = typeof location !== 'undefined' ? location.pathname : '';
  return (
    <Popover open={!!tip} onOpenChange={(o) => { if (!o) { anchorRef.current = null; setAnchor(null); } }}>
      <PopoverAnchor virtualRef={{ current: anchor! }} />
      {tip && (
        <PopoverContent
          id="gloss-tip"
          role="tooltip"
          side="bottom"
          align="start"
          className="w-[min(24rem,calc(100vw-1rem))] text-sm leading-relaxed"
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onMouseEnter={() => window.clearTimeout(closeTimer.current)}
          onMouseLeave={() => close()}
        >
          <p className="font-semibold" lang="fr">
            {tip.term}
            {tip.en && tip.en !== tip.term && <span className="ml-1 font-normal italic text-muted-foreground" lang="en">({tip.en})</span>}
          </p>
          <p className="mt-1" lang="fr">{tip.definition}</p>
          <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
            {tip.url && <a className="text-primary underline underline-offset-2" href={tip.url}>Glossary entry</a>}
            {tip.def && !tip.def.url.startsWith(here + '#') && (
              <a className="text-primary underline underline-offset-2" href={tip.def.url}>Defined in: <span lang="fr">{tip.def.title}</span></a>
            )}
            {tip.introduced && <span className="text-muted-foreground">Introduced: <span lang="fr">{tip.introduced}</span></span>}
          </p>
        </PopoverContent>
      )}
    </Popover>
  );
}
