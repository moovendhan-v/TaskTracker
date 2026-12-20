import { describe, expect, it } from 'vitest';
import { parseQuickTask } from '@taskflow/shared-types';

// A fixed reference so weekday/relative math is deterministic.
// 2026-12-18 is a Friday (UTC).
const NOW = new Date('2026-12-18T09:30:00.000Z');

describe('parseQuickTask', () => {
  it('returns the plain title when there are no tokens', () => {
    const parsed = parseQuickTask('Write the release notes', NOW);
    expect(parsed.title).toBe('Write the release notes');
    expect(parsed.priority).toBeUndefined();
    expect(parsed.type).toBeUndefined();
    expect(parsed.dueDate).toBeUndefined();
    expect(parsed.recognized).toEqual([]);
  });

  it('parses priority, type and due together and strips them from the title', () => {
    const parsed = parseQuickTask('Fix login crash !high #bug @tomorrow', NOW);
    expect(parsed.title).toBe('Fix login crash');
    expect(parsed.priority).toBe('high');
    expect(parsed.type).toBe('bug');
    expect(parsed.dueDate).toBe('2026-12-19');
    expect(parsed.recognized.map((t) => t.kind)).toEqual(['priority', 'type', 'due']);
  });

  it('keeps token order and labels for the preview regardless of position', () => {
    const parsed = parseQuickTask('@fri !urgent Ship it', NOW);
    expect(parsed.title).toBe('Ship it');
    expect(parsed.priority).toBe('urgent');
    // Friday the 18th → the next Friday is the 25th (today's own weekday rolls to next week).
    expect(parsed.dueDate).toBe('2026-12-25');
    expect(parsed.recognized).toEqual([
      { kind: 'due', source: '@fri', label: 'Fri, Dec 25' },
      { kind: 'priority', source: '!urgent', label: 'Urgent' },
    ]);
  });

  it('resolves today, tomorrow and weekday aliases', () => {
    expect(parseQuickTask('a @today', NOW).dueDate).toBe('2026-12-18');
    expect(parseQuickTask('a @tod', NOW).dueDate).toBe('2026-12-18');
    expect(parseQuickTask('a @tmr', NOW).dueDate).toBe('2026-12-19');
    expect(parseQuickTask('a @mon', NOW).dueDate).toBe('2026-12-21');
    expect(parseQuickTask('a @monday', NOW).dueDate).toBe('2026-12-21');
  });

  it('handles "next <weekday>" and "in <n> day|week"', () => {
    expect(parseQuickTask('a @next mon', NOW).dueDate).toBe('2026-12-28');
    expect(parseQuickTask('a @in 3 days', NOW).dueDate).toBe('2026-12-21');
    expect(parseQuickTask('a @in 2 weeks', NOW).dueDate).toBe('2027-01-01');
    const next = parseQuickTask('Plan @next monday offsite', NOW);
    expect(next.title).toBe('Plan offsite');
    expect(next.recognized[0]).toEqual({ kind: 'due', source: '@next monday', label: 'Mon, Dec 28' });
  });

  it('accepts an explicit ISO day', () => {
    const parsed = parseQuickTask('Launch @2027-03-01', NOW);
    expect(parsed.dueDate).toBe('2027-03-01');
    expect(parsed.title).toBe('Launch');
  });

  it('leaves unrecognized tokens untouched in the title', () => {
    const parsed = parseQuickTask('Email @someday !later #widget about @2027-13-40', NOW);
    expect(parsed.title).toBe('Email @someday !later #widget about @2027-13-40');
    expect(parsed.priority).toBeUndefined();
    expect(parsed.type).toBeUndefined();
    expect(parsed.dueDate).toBeUndefined();
  });

  it('takes the first token of each kind and leaves later duplicates as text', () => {
    const parsed = parseQuickTask('Thing !high !low #bug #feature', NOW);
    expect(parsed.priority).toBe('high');
    expect(parsed.type).toBe('bug');
    expect(parsed.title).toBe('Thing !low #feature');
  });

  it('does not treat a lone symbol as a token', () => {
    const parsed = parseQuickTask('Cost is 5 ! and # and @', NOW);
    expect(parsed.title).toBe('Cost is 5 ! and # and @');
    expect(parsed.recognized).toEqual([]);
  });
});
