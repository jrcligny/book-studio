// Desktop sidebar: scrollable navigation tree.
import * as React from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { NavTree, type NavTreeProps } from './NavTree';

export function SideNav(props: NavTreeProps) {
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    ref.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'center' });
  }, []);
  return (
    <ScrollArea className="h-full">
      <div ref={ref} className="p-3 pr-4">
        <NavTree {...props} />
      </div>
    </ScrollArea>
  );
}
