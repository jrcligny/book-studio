// Breadcrumb: Books › book › part › page. Static (no hydration).
import * as React from 'react';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb';

export interface Crumb { title: string; url?: string; lang?: string }

export function SiteBreadcrumb({ items }: { items: Crumb[] }) {
  return (
    <Breadcrumb className="mb-4">
      <BreadcrumbList>
        {items.map((c, i) => (
          <React.Fragment key={i}>
            {i > 0 && <BreadcrumbSeparator />}
            <BreadcrumbItem>
              {i === items.length - 1
                ? <BreadcrumbPage lang={c.lang}>{c.title}</BreadcrumbPage>
                : c.url ? <BreadcrumbLink href={c.url} lang={c.lang}>{c.title}</BreadcrumbLink> : <span lang={c.lang}>{c.title}</span>}
            </BreadcrumbItem>
          </React.Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
