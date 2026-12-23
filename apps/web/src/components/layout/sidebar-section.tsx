import { ChevronDownIcon } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

interface SidebarSectionProps {
  title: string;
  action?: ReactNode;
  collapsible?: boolean;
  children: ReactNode;
}

export function SidebarSection({ title, action, collapsible, children }: SidebarSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const contentId = useId();
  return (
    <section className="px-2 py-2">
      <div className="flex items-center justify-between px-2 pb-1">
        <h2 className="text-[11px] font-semibold tracking-wider text-sidebar-muted uppercase">
          {collapsible ? (
            <button type="button" aria-expanded={expanded} aria-controls={contentId} onClick={() => setExpanded(!expanded)}
              className="flex items-center gap-1 rounded py-1 uppercase hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-ring">
              {title}<ChevronDownIcon aria-hidden className={expanded ? 'size-3' : 'size-3 -rotate-90'} />
            </button>
          ) : title}
        </h2>
        {action}
      </div>
      <div id={contentId} hidden={!expanded} className={expanded ? 'grid grid-cols-[minmax(0,1fr)] gap-0.5' : undefined}>{children}</div>
    </section>
  );
}
