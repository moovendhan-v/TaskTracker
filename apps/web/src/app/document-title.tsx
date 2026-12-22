import { useRouterState } from '@tanstack/react-router';
import { useEffect } from 'react';
import { documentTitle, pageTitle } from '@/app/page-titles';

/** Keeps the browser tab title in step with the page: "My tasks · TaskFlow". */
export function DocumentTitle() {
  const fullPath = useRouterState({ select: (state) => state.matches.at(-1)?.fullPath });
  useEffect(() => {
    if (fullPath === undefined) return;
    document.title = documentTitle(pageTitle(fullPath));
  }, [fullPath]);
  return null;
}
