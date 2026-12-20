import { BanIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/** A small pill marking a task that has at least one unfinished blocker. */
export function BlockedBadge({ className, showLabel = true }: { className?: string; showLabel?: boolean }) {
  return (
    <span
      title="Blocked by an unfinished task"
      className={cn('inline-flex shrink-0 items-center gap-1 rounded-full bg-critical/10 px-1.5 py-0.5 text-[10.5px] font-medium text-critical', className)}
    >
      <BanIcon className="size-3" aria-hidden />
      {showLabel ? 'Blocked' : <span className="sr-only">Blocked</span>}
    </span>
  );
}
