import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Md2MagicSites } from '../lib/md2magic-sites';
import { MarkdownPreview } from './markdown-preview';

const SITES: Md2MagicSites = { hub: 'https://hub.example', arch: 'https://arch.example', slides: 'https://slides.example', db: 'https://db.example', api: 'https://api.example' };
const sites = vi.hoisted(() => ({ now: undefined as unknown }));
vi.mock('../hooks/use-md2magic-sites', () => ({ useMd2MagicSites: () => sites.now }));
vi.mock('@/core/preferences/use-preferences', () => ({ usePreferences: () => ({ theme: 'light' }) }));

const PAGE = 'Before\n\n```dbml\nTable a {\n  id int\n}\n```\n\nAfter';
const DB = 'Table a {\n  id int\n}';
const frame = (title: string) => screen.getByTitle<HTMLIFrameElement>(title);
const spy = (of: HTMLIFrameElement) => vi.spyOn(of.contentWindow!, 'postMessage').mockImplementation(() => {});
const say = (from: HTMLIFrameElement, data: unknown, origin = SITES.db) => act(() => void window.dispatchEvent(new MessageEvent('message', { data, origin, source: from.contentWindow })));

describe('blocks drawn by Md2Magic', () => {
  beforeEach(() => {
    sites.now = SITES;
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { this.seen([{ isIntersecting: true }]); }
      disconnect() {}
    });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('draws a database in the page, and keeps its frame while you type around it', () => {
    const { container, rerender } = render(<MarkdownPreview content={PAGE} drawn />);
    const inside = frame('Database');
    expect(inside.src).toBe('https://db.example/embed');
    const post = spy(inside);
    say(inside, { type: 'md2magic:ready' }, 'https://elsewhere.example');
    expect(post).not.toHaveBeenCalled();
    say(inside, { type: 'md2magic:ready' });
    expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'md2magic:show', name: 'Database', md: DB, mode: 'view', dark: false }, SITES.db);
    say(inside, { type: 'md2magic:size', height: 480 });
    expect(inside.style.height).toBe('480px');
    expect(container.querySelector('pre')).toBeNull();

    rerender(<MarkdownPreview content={`${PAGE} more`} drawn />);
    act(() => void vi.runAllTimers());
    expect(frame('Database')).toBe(inside);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('opens it large, answers only with this block, and closes when the app says so', () => {
    render(<MarkdownPreview content={PAGE} drawn />);
    say(frame('Database'), { type: 'md2magic:ready' });
    say(frame('Database'), { type: 'md2magic:size', height: 480 });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const large = frame('Database, large');
    const post = spy(large);
    say(large, { type: 'md2magic:ready' });
    expect(post.mock.lastCall?.[0]).toMatchObject({ whole: true, mode: 'present', md: DB });
    say(large, { type: 'md2db:ask', id: 1, what: 'text' });
    expect(post).toHaveBeenLastCalledWith({ type: 'md2db:answer', id: 1, value: DB }, SITES.db);
    say(large, { type: 'md2db:ask', id: 2, what: 'text', path: 'secret.md' });
    expect(post.mock.lastCall?.[0]).toMatchObject({ id: 2, error: expect.any(String) });
    say(large, { type: 'md2magic:close' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the text when the app does not answer', () => {
    const { container } = render(<MarkdownPreview content={PAGE} drawn />);
    act(() => void vi.advanceTimersByTime(15_000));
    expect(screen.getByRole('status').textContent).toContain("can't be drawn");
    expect(container.querySelector('pre')?.textContent).toContain('Table a');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(frame('Database')).toBeTruthy();
  });

  it('loads nothing where Md2Magic is turned off, nor outside docs', () => {
    sites.now = null;
    const { container, unmount } = render(<MarkdownPreview content={PAGE} drawn />);
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toContain('Table a');
    unmount();
    sites.now = SITES;
    const chat = render(<MarkdownPreview content={PAGE} />).container;
    expect(chat.querySelector('iframe')).toBeNull();
    expect(chat.querySelector('pre')?.textContent).toContain('Table a');
  });
});
