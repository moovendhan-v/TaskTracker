import { describe, expect, it } from 'vitest';
import { ARCH_PREFIX, ARCH_STARTER, archPage, archToMarkdown, isArchLanguage } from './arch';

describe('architecture diagram pages', () => {
  it.each([ARCH_STARTER, '', 'A -> B\n', '\n\nA -> B', 'A -> B\n\n\n'])('reads back what it writes: %j', (code) => {
    expect(archToMarkdown(code).startsWith(ARCH_PREFIX)).toBe(true);
    expect(archPage(archToMarkdown(code))).toBe(code);
  });

  it('is a diagram page only when there is nothing else on it', () => {
    expect(archPage('```arch\nA -> B\n```')).toBe('A -> B');
    expect(archPage('\n```architecture\nA -> B\n```\n')).toBe('A -> B');
    expect(archPage('# Title\n\n```arch\nA -> B\n```')).toBeNull();
    expect(archPage('```arch\nA -> B\n```\n\ntext')).toBeNull();
    expect(archPage('```arch\nA\n```\n\n```arch\nB\n```')).toBeNull();
    expect(archPage('```ts\nA\n```')).toBeNull();
    expect(archPage('')).toBeNull();
  });

  it('never lets the text close its own block', () => {
    expect(archPage(archToMarkdown('A -> B\n```\n# out'))).toBe('A -> B\n\n# out');
  });

  it('knows its language', () => {
    expect(['arch', 'Architecture', ' arch '].every(isArchLanguage)).toBe(true);
    expect(['', 'archive', 'ts', undefined].some(isArchLanguage)).toBe(false);
  });
});
