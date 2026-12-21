import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TaskRowWindow } from './task-row-window';

afterEach(() => vi.unstubAllGlobals());

it('mounts only nearby rows and pins dragging and keyboard-focused chunks', () => {
  const observers: ((visible: boolean) => void)[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
      observers.push((isIntersecting) => callback([{ isIntersecting }]));
    }
    observe() {}
    disconnect() {}
  });
  const items = Array.from({ length: 1000 }, (_, i) => i);
  const { container } = render(
    <TaskRowWindow items={items} render={(id) => <div key={id} data-task-row={id} tabIndex={-1}>{id}</div>} />,
  );
  const rows = () => container.querySelectorAll<HTMLElement>('[data-task-row]');
  act(() => observers[0]!(true));
  expect(rows()).toHaveLength(20);
  fireEvent.dragStart(rows()[0]!);
  act(() => observers[0]!(false));
  expect(rows()).toHaveLength(20);
  fireEvent.dragEnd(rows()[0]!);
  expect(rows()).toHaveLength(0);
  act(() => observers[1]!(true));
  act(() => rows()[0]!.focus());
  act(() => observers[1]!(false));
  expect(document.activeElement?.textContent).toBe('20');
  const gap = container.querySelector<HTMLElement>('[data-task-gap]')!;
  act(() => gap.focus());
  expect(document.activeElement?.textContent).toBe('19');
});
