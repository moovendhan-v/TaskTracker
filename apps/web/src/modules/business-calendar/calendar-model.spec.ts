import { expect, it } from 'vitest';
import { dueDate, nextDue, readPlan } from './calendar-model';

const first = 'a0000000-0000-4000-8000-000000000010';
const plan = { date: '2028-03-02', owner: '', prerequisites: [{ taskId: first, days: 2 }] };
it('counts calendar days across leap days and year boundaries', () => {
  expect(dueDate(plan.date, 2)).toBe('2028-02-29');
  expect(dueDate('2027-01-01', 1)).toBe('2026-12-31');
});
it('moves the next due date forward as prerequisites close', () => {
  expect(nextDue(plan, new Set())).toBe('2028-02-29');
  expect(nextDue(plan, new Set([first]))).toBe(plan.date);
});
it('validates persisted events and rejects impossible dates or duplicate prerequisites', () => {
  const encoded = { version: 1, ...plan };
  expect(readPlan(JSON.stringify(encoded))).toEqual(encoded);
  expect(readPlan(JSON.stringify({ ...encoded, date: '2027-02-29' }))).toBeNull();
  expect(readPlan(JSON.stringify({ ...encoded, prerequisites: [...plan.prerequisites, ...plan.prerequisites] }))).toBeNull();
});
