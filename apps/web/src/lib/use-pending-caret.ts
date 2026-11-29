import { useLayoutEffect, useRef, type RefObject } from 'react';

/**
 * Puts the caret where it belongs right after the text it follows is rendered (e.g. after an
 * inserted @mention). Not in a requestAnimationFrame: a fast typist's next keys can land before
 * the frame, and moving the caret then splits what they typed.
 */
export function usePendingCaret(field: RefObject<HTMLTextAreaElement | null>): (position: number) => void {
  const pending = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = field.current;
    if (pending.current === null || !element) return;
    element.setSelectionRange(pending.current, pending.current);
    pending.current = null;
  });
  return (position: number) => {
    pending.current = position;
  };
}
