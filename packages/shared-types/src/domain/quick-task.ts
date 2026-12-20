import { TASK_PRIORITIES, TASK_TYPES, type TaskPriority, type TaskType } from './task.js';

/**
 * Natural-language "quick add" for tasks. People type a single line and the
 * recognized shorthand tokens become structured fields, so a task can be
 * created without opening the full dialog:
 *
 *   Fix login crash !high #bug @tomorrow
 *   Ship the newsletter @fri !urgent
 *   Draft Q1 plan @in 2 weeks
 *
 * Grammar (tokens are whole, space-separated words; case-insensitive):
 *   - `!<priority>`  — one of urgent | high | normal | low | none
 *   - `#<type>`      — one of task | bug | feature | phase | milestone
 *   - `@<due>`       — today | tomorrow (and tod/tmr/tom); a weekday
 *                      (mon…sun or monday…sunday, the next such day);
 *                      `next <weekday>`; `in <n> day[s]|week[s]`; or an
 *                      ISO day `YYYY-MM-DD`.
 *
 * First recognized token of each kind wins; anything not recognized (e.g.
 * `@someday` or `!later`) is left untouched in the title, so the parser never
 * silently drops words it doesn't understand. The result is only a
 * suggestion — the server still validates every field on create.
 */

export type QuickTaskTokenKind = 'priority' | 'type' | 'due';

export interface QuickTaskToken {
  kind: QuickTaskTokenKind;
  /** The exact source text matched, e.g. `!high`, `#bug`, `@next monday`. */
  source: string;
  /** A short human label for a preview chip, e.g. `High`, `Bug`, `Tue, Dec 23`. */
  label: string;
}

export interface ParsedQuickTask {
  /** The task name with every recognized token removed and whitespace collapsed. */
  title: string;
  priority?: TaskPriority;
  type?: TaskType;
  /** Due date as a `YYYY-MM-DD` day string (convert to ISO before sending). */
  dueDate?: string;
  /** Recognized tokens in the order they appeared, for a live preview. */
  recognized: QuickTaskToken[];
}

const PRIORITIES = new Set<string>(TASK_PRIORITIES);
const TYPES = new Set<string>(TASK_TYPES);

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, weds: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;

function cap(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** UTC midnight of `now`, so day math never drifts with the local clock. */
function startOfUtcDay(now: Date): number {
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function toDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** `Tue, Dec 23` — a dependency-free short label for a day string. */
function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  return `${DAY_NAMES[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

/** Days ahead to the next given weekday; today's own weekday means next week (+7), never 0. */
function daysToWeekday(todayDow: number, target: number): number {
  const delta = (target - todayDow + 7) % 7;
  return delta === 0 ? 7 : delta;
}

function isValidIsoDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** How many words a `@…` token spans, and the day it resolves to — or null if not a date. */
function parseDue(words: string[], index: number, todayMs: number): { consumed: number; day: string } | null {
  const first = words[index]!.slice(1).toLowerCase();
  const todayDow = new Date(todayMs).getUTCDay();

  if (first === 'today' || first === 'tod') return { consumed: 1, day: toDay(todayMs) };
  if (first === 'tomorrow' || first === 'tmr' || first === 'tom') return { consumed: 1, day: toDay(todayMs + MS_PER_DAY) };

  const firstDow = WEEKDAYS[first];
  if (firstDow !== undefined) {
    return { consumed: 1, day: toDay(todayMs + daysToWeekday(todayDow, firstDow) * MS_PER_DAY) };
  }

  if (first === 'next') {
    const wd = words[index + 1]?.toLowerCase();
    const wdDow = wd ? WEEKDAYS[wd] : undefined;
    if (wdDow !== undefined) {
      const ahead = daysToWeekday(todayDow, wdDow) + 7;
      return { consumed: 2, day: toDay(todayMs + ahead * MS_PER_DAY) };
    }
    return null;
  }

  if (first === 'in') {
    const n = Number(words[index + 1]);
    const unit = words[index + 2]?.toLowerCase();
    if (Number.isInteger(n) && n > 0 && unit) {
      if (unit === 'day' || unit === 'days') return { consumed: 3, day: toDay(todayMs + n * MS_PER_DAY) };
      if (unit === 'week' || unit === 'weeks') return { consumed: 3, day: toDay(todayMs + n * 7 * MS_PER_DAY) };
    }
    return null;
  }

  if (ISO_DAY.test(first) && isValidIsoDay(first)) return { consumed: 1, day: first };

  return null;
}

/**
 * Parse one line of quick-add text relative to `now` (defaults to the current
 * time; pass a fixed Date in tests). Pure and side-effect-free.
 */
export function parseQuickTask(input: string, now: Date = new Date()): ParsedQuickTask {
  const todayMs = startOfUtcDay(now);
  const words = input.split(/\s+/).filter(Boolean);
  const titleWords: string[] = [];
  const recognized: QuickTaskToken[] = [];
  const result: ParsedQuickTask = { title: '', recognized };

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]!;

    if (word.length > 1 && word[0] === '!' && result.priority === undefined) {
      const name = word.slice(1).toLowerCase();
      if (PRIORITIES.has(name)) {
        result.priority = name as TaskPriority;
        recognized.push({ kind: 'priority', source: word, label: cap(name) });
        continue;
      }
    }

    if (word.length > 1 && word[0] === '#' && result.type === undefined) {
      const name = word.slice(1).toLowerCase();
      if (TYPES.has(name)) {
        result.type = name as TaskType;
        recognized.push({ kind: 'type', source: word, label: cap(name) });
        continue;
      }
    }

    if (word.length > 1 && word[0] === '@' && result.dueDate === undefined) {
      const due = parseDue(words, i, todayMs);
      if (due) {
        result.dueDate = due.day;
        recognized.push({ kind: 'due', source: words.slice(i, i + due.consumed).join(' '), label: dayLabel(due.day) });
        i += due.consumed - 1;
        continue;
      }
    }

    titleWords.push(word);
  }

  result.title = titleWords.join(' ');
  return result;
}
