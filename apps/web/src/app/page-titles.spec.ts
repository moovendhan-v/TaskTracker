import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { documentTitle, pageTitle } from './page-titles';
import { createAppRouter } from './routes';

describe('page titles', () => {
  it('gives every page in the router its own title', () => {
    const router = createAppRouter(new QueryClient());
    const pages = Object.values(router.routesById)
      .filter((route) => !route.children && !route.isRoot)
      .map((route) => route.fullPath);
    expect(pages.length).toBeGreaterThan(40);
    expect(pages.filter((path) => pageTitle(path) === undefined)).toEqual([]);
  });

  it('reads index routes with or without their trailing slash', () => {
    expect(pageTitle('/admin/')).toBe('Admin');
    expect(pageTitle('/w/$workspaceId/')).toBe('Home');
  });

  it('names the app after the page, or alone', () => {
    expect(documentTitle('My tasks')).toBe('My tasks · TaskFlow');
    expect(documentTitle(undefined)).toBe('TaskFlow');
  });
});
