import { expect, it } from 'vitest';
import { jobOutcome, recordBacklog, recordJobRun } from './job.metrics.js';
import { metricsRegistry } from './registry.js';

it('classifies a pass and only stamps last success for a clean one', async () => {
  expect(jobOutcome(0, false)).toBe('ok');
  expect(jobOutcome(2, false)).toBe('partial');
  expect(jobOutcome(1, true)).toBe('failed');

  recordJobRun('chat_retention', 'partial', 0.2);
  const before = await metricsRegistry.getSingleMetricAsString('taskflow_job_last_success_timestamp_seconds');
  expect(before).not.toContain('job="chat_retention"');
  recordJobRun('chat_retention', 'ok', 0.1);
  expect(await metricsRegistry.getSingleMetricAsString('taskflow_job_last_success_timestamp_seconds')).toContain('job="chat_retention"');
});

it('reports backlog size and age per queue', async () => {
  recordBacklog('automation', [{ queue: 'webhook', due: 3, oldestSeconds: 42 }]);
  expect(await metricsRegistry.getSingleMetricAsString('taskflow_job_backlog')).toContain('taskflow_job_backlog{job="automation",queue="webhook"} 3');
  expect(await metricsRegistry.getSingleMetricAsString('taskflow_job_backlog_oldest_seconds')).toContain('} 42');
});
