export const EVENT_PREFIX = 'Business calendar · ';
export interface Prerequisite {
  taskId: string;
  days: number;
}
export interface EventPlan {
  date: string;
  owner: string;
  prerequisites: Prerequisite[];
}

export function readPlan(content: string): EventPlan | null {
  try {
    const plan = JSON.parse(content);
    if (
      plan.version !== 1 ||
      typeof plan.date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(plan.date) ||
      new Date(plan.date).toISOString().slice(0, 10) !== plan.date ||
      typeof plan.owner !== 'string' ||
      !Array.isArray(plan.prerequisites) ||
      plan.prerequisites.length > 25
    )
      return null;
    const ids = new Set<string>();
    for (const item of plan.prerequisites) {
      if (
        typeof item.taskId !== 'string' ||
        !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(item.taskId) ||
        ids.has(item.taskId) ||
        !Number.isInteger(item.days) ||
        item.days < 0 ||
        item.days > 3650
      )
        return null;
      ids.add(item.taskId);
    }
    return plan;
  } catch {
    return null;
  }
}

export function dueDate(date: string, days: number) {
  const due = new Date(date);
  due.setUTCDate(due.getUTCDate() - days);
  return due.toISOString().slice(0, 10);
}
export function nextDue(plan: EventPlan, closed: Set<string>) {
  const remaining = plan.prerequisites.filter((item) => !closed.has(item.taskId));
  return dueDate(plan.date, Math.max(0, ...remaining.map((item) => item.days)));
}
export function localToday() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
export function displayDate(date: string) {
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(date));
}
