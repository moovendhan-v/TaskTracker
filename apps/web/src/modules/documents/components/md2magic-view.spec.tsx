import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Md2MagicView } from './md2magic-view';

const MD2MAGIC_ORIGIN = 'https://md2magic.example';
vi.mock('@/core/preferences/use-preferences', () => ({ usePreferences: () => ({ theme: 'dark' }) }));

const live = vi.hoisted(() => ({ cards: {} as Record<string, unknown>, open: vi.fn() }));
vi.mock('../hooks/use-md2magic-cards', () => ({ useMd2MagicCards: () => live }));

const frameOf = () => screen.getByTitle<HTMLIFrameElement>('Plan in Md2Magic');
const say = (init: MessageEventInit) => act(() => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'md2magic:ready' }, ...init })));

describe('Md2MagicView', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('hands over the page only when its own frame asks, and only to that address', () => {
    const { rerender } = render(<Md2MagicView origin={MD2MAGIC_ORIGIN} title="Plan" content="Text" />);
    const inside = frameOf().contentWindow!;
    const post = vi.spyOn(inside, 'postMessage').mockImplementation(() => {});
    say({ source: inside, origin: 'https://elsewhere.example' });
    say({ source: window, origin: MD2MAGIC_ORIGIN });
    say({ source: inside, origin: MD2MAGIC_ORIGIN, data: null });
    expect(post).not.toHaveBeenCalled();

    say({ source: inside, origin: MD2MAGIC_ORIGIN });
    expect(post).toHaveBeenLastCalledWith({ type: 'md2magic:file', text: '# Plan\n\nText', name: 'Plan', app: 'docs', cards: {}, dark: true }, MD2MAGIC_ORIGIN);
    expect(screen.queryByRole('status')).toBeNull();

    // Typing sends it once, after a pause.
    act(() => void vi.runAllTimers());
    post.mockClear();
    for (const content of ['Text a', 'Text ab', 'Text abc']) rerender(<Md2MagicView origin={MD2MAGIC_ORIGIN} title="Plan" content={content} />);
    expect(post).not.toHaveBeenCalled();
    act(() => void vi.runAllTimers());
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]![0]).toMatchObject({ text: '# Plan\n\nText abc' });
  });

  it('hands over tasks beside the text, again when one changes, and opens the one that is chosen', () => {
    const { rerender } = render(<Md2MagicView origin={MD2MAGIC_ORIGIN} title="Plan" content="Text" />);
    const inside = frameOf().contentWindow!;
    const post = vi.spyOn(inside, 'postMessage').mockImplementation(() => {});
    say({ source: inside, origin: MD2MAGIC_ORIGIN });
    live.cards = { 'task-7': { title: 'Done now' } };
    rerender(<Md2MagicView origin={MD2MAGIC_ORIGIN} title="Plan" content="Text" />);
    act(() => void vi.runAllTimers());
    expect(post.mock.lastCall?.[0]).toMatchObject({ text: '# Plan\n\nText', cards: { 'task-7': { title: 'Done now' } } });
    say({ source: inside, origin: 'https://elsewhere.example', data: { type: 'md2magic:card', id: 'a' } });
    expect(live.open).not.toHaveBeenCalled();
    say({ source: inside, origin: MD2MAGIC_ORIGIN, data: { type: 'md2magic:card', id: 'a' } });
    expect(live.open).toHaveBeenCalledExactlyOnceWith('a');
  });

  it('says so when Md2Magic does not answer, and tries again', () => {
    render(<Md2MagicView origin={MD2MAGIC_ORIGIN} title="Plan" content="Text" />);
    const first = frameOf();
    act(() => void vi.advanceTimersByTime(15_000));
    expect(screen.getByRole('alert').textContent).toContain("can't be reached");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByRole('status')).toBeTruthy();
    expect(frameOf()).not.toBe(first);
  });
});
