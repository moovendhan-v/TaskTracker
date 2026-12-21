import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

const CHUNK = 20;

/** Defer expensive row controls while retaining the full scroll range and selection model. */
export function TaskRowWindow<T>({ items, render }: { items: readonly T[]; render: (item: T, index: number) => ReactNode }) {
  if (items.length <= CHUNK * 2 || typeof IntersectionObserver === 'undefined') return items.map(render);
  return Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, index) => {
    const start = index * CHUNK;
    const end = Math.min(start + CHUNK, items.length);
    return (
      <RowChunk key={start} count={end - start}>
        {() => items.slice(start, end).map((item, offset) => render(item, start + offset))}
      </RowChunk>
    );
  });
}

function RowChunk({ count, children }: { count: number; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const mounted = nearby || focused || dragging;

  useEffect(() => {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) setNearby(entry.isIntersecting);
    }, { rootMargin: '500px 0px' });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      role="rowgroup"
      ref={ref}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onDragStartCapture={() => setDragging(true)}
      onDragEndCapture={() => setDragging(false)}
    >
      {mounted ? children() : (
        <div
          data-task-gap=""
          tabIndex={0}
          aria-label="Show more tasks"
          style={{ height: `calc((var(--row-height) + 2px) * ${count})` }}
          onFocus={(event) => {
            // Keyboard navigation can reach an unmounted chunk before the observer fires.
            const previous = event.relatedTarget;
            const backwards = previous instanceof Node && Boolean(event.target.compareDocumentPosition(previous) & Node.DOCUMENT_POSITION_FOLLOWING);
            flushSync(() => setFocused(true));
            const rows = ref.current?.querySelectorAll<HTMLElement>('[data-task-row]');
            const row = rows?.[backwards ? rows.length - 1 : 0];
            row?.focus();
            row?.scrollIntoView?.({ block: 'nearest' });
          }}
        />
      )}
    </div>
  );
}
