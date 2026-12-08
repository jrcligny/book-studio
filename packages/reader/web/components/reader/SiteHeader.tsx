// Top bar: mobile navigation (Sheet), site name, search, theme.
import * as React from 'react';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { NavTree, type NavTreeProps } from './NavTree';
import { SearchDialog } from './SearchDialog';
import { ThemeToggle } from './ThemeToggle';

export function SiteHeader({ base, ...nav }: NavTreeProps & { base: string }) {
  const [open, setOpen] = React.useState(false);
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 md:px-4">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open navigation">
            <Menu className="size-5" aria-hidden />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[min(22rem,90vw)] p-0">
          <SheetHeader className="border-b">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription className="sr-only">Books, parts and chapters</SheetDescription>
          </SheetHeader>
          <ScrollArea className="h-[calc(100vh-5rem)]">
            <div className="p-3" onClick={(e) => { if ((e.target as HTMLElement).closest('a')) setOpen(false); }}>
              <NavTree {...nav} />
            </div>
          </ScrollArea>
        </SheetContent>
      </Sheet>
      <a href={base} className="whitespace-nowrap font-semibold tracking-tight">AI-generated books</a>
      <div className="ml-auto flex items-center gap-1">
        <SearchDialog base={base} />
        <ThemeToggle />
      </div>
    </header>
  );
}
