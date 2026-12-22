import { Counter, Gauge, Histogram } from 'prom-client';
import { metricsRegistry } from './registry.js';

export type JobName = 'automation' | 'chat_retention';
/** ok: every workspace succeeded; partial: some failed; failed: the run itself failed. */
export type JobOutcome = 'ok' | 'partial' | 'failed';

const runs = new Histogram({
  name: 'taskflow_job_run_duration_seconds',
  help: 'Duration of one background job pass, by job and outcome.',
  labelNames: ['job', 'outcome'] as const,
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 120],
  registers: [metricsRegistry],
});
const lastSuccess = new Gauge({
  name: 'taskflow_job_last_success_timestamp_seconds',
  help: 'Unix time the job last finished a pass without failures.',
  labelNames: ['job'] as const,
  registers: [metricsRegistry],
});
export const jobItems = new Counter({
  name: 'taskflow_job_items_total',
  help: 'Work items a background job handled, by kind and outcome (ok, retry, failed).',
  labelNames: ['job', 'item', 'outcome'] as const,
  registers: [metricsRegistry],
});
const backlog = new Gauge({
  name: 'taskflow_job_backlog',
  help: 'Items due at the start of the last pass.',
  labelNames: ['job', 'queue'] as const,
  registers: [metricsRegistry],
});
const oldest = new Gauge({
  name: 'taskflow_job_backlog_oldest_seconds',
  help: 'How long the oldest due item had been waiting at the start of the last pass.',
  labelNames: ['job', 'queue'] as const,
  registers: [metricsRegistry],
});

export interface QueueBacklog {
  queue: string;
  due: number;
  oldestSeconds: number;
}

export function recordJobRun(job: JobName, outcome: JobOutcome, seconds: number): void {
  runs.observe({ job, outcome }, seconds);
  if (outcome === 'ok') lastSuccess.set({ job }, Date.now() / 1000);
}

export function recordBacklog(job: JobName, queues: readonly QueueBacklog[]): void {
  for (const { queue, due, oldestSeconds } of queues) {
    backlog.set({ job, queue }, due);
    oldest.set({ job, queue }, oldestSeconds);
  }
}

export function jobOutcome(failures: number, fatal: boolean): JobOutcome {
  return fatal ? 'failed' : failures ? 'partial' : 'ok';
}
