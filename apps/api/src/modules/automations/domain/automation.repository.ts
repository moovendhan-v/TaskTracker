import type { AutomationConditions } from '@taskflow/shared-types';
import type { AutomationJob, AutomationRule, AutomationRun, DueTask, NewAutomationJob, NewAutomationRule, NewAutomationRun, WebhookDeliveryJob } from './automation-rule.js';

export interface DueBacklog {
  queue: 'wait' | 'webhook';
  due: number;
  oldestSeconds: number;
}

export abstract class AutomationRepository {
  abstract listInSpace(workspaceId: string, spaceId: string): Promise<AutomationRule[]>;
  abstract countInSpace(workspaceId: string, spaceId: string): Promise<number>;
  /** Enabled rules listening for any of these triggers. */
  abstract listEnabledFor(workspaceId: string, triggerTypes: readonly string[]): Promise<AutomationRule[]>;
  abstract findInWorkspace(workspaceId: string, ruleId: string): Promise<AutomationRule | null>;
  abstract create(rule: NewAutomationRule): Promise<AutomationRule>;
  abstract save(rule: AutomationRule): Promise<AutomationRule>;
  abstract delete(workspaceId: string, ruleId: string): Promise<void>;
  abstract markRun(workspaceId: string, ruleId: string, at: Date): Promise<void>;
  /**
   * Records a run and keeps only the newest ones per rule; returns its id. With
   * `runId`, updates that run instead (a waiting run carrying on), or records a
   * new one if it was already dropped.
   */
  abstract recordRun(run: NewAutomationRun, runId?: string | null): Promise<string>;
  abstract findRun(workspaceId: string, runId: string): Promise<AutomationRun | null>;

  // ── Time (E1 phase 2) ──
  abstract scheduleJob(job: NewAutomationJob): Promise<void>;
  /**
   * Due jobs of the workspace, locked for this transaction (FOR UPDATE SKIP LOCKED),
   * so two schedulers never resume the same run.
   */
  abstract claimDueJobs(workspaceId: string, now: Date, limit: number): Promise<AutomationJob[]>;
  abstract deleteJob(workspaceId: string, jobId: string): Promise<void>;
  /** Platform scope: workspaces with due jobs or enabled scheduled rules. */
  /** Due waits and webhook deliveries across all workspaces (platform scope), for monitoring. */
  abstract backlog(now: Date): Promise<DueBacklog[]>;
  abstract workspacesToSweep(now: Date, scheduledTriggers: readonly string[], limit: number, after: string | null): Promise<string[]>;
  /** Open tasks of the space due from `from` to `to` (YYYY-MM-DD, inclusive), not yet fired for this rule. */
  abstract dueTasks(workspaceId: string, spaceId: string, ruleId: string, keyPrefix: string, from: string | null, to: string, limit: number): Promise<DueTask[]>;
  /** True when this is the first fire of the rule for this task and key. */
  /**
   * Open tasks of the space that match the rule's conditions and have no fire with
   * this exact key yet (for on_schedule: one fire per task and run date).
   */
  abstract openTasksToFire(workspaceId: string, spaceId: string, ruleId: string, key: string, conditions: AutomationConditions, limit: number): Promise<string[]>;
  /** Tasks in a sprint: those in it now (started), or those it held when it completed (end snapshot), still existing. */
  abstract sprintTaskIds(workspaceId: string, sprintId: string, phase: 'start' | 'end', limit: number): Promise<string[]>;
  abstract claimFire(workspaceId: string, ruleId: string, taskId: string, key: string): Promise<boolean>;
  /** Claims a fire that has no task (a run-once schedule); false if this rule already fired for the key. */
  abstract claimOnceFire(workspaceId: string, ruleId: string, key: string): Promise<boolean>;
  /** Takes a transaction-level advisory lock; false when another scheduler holds it. */
  abstract tryLock(key: string): Promise<boolean>;

  // ── Webhooks (E1 phase 3) ──
  /** Queues a call; returns its id. Runs inside the run's savepoint, so a failed run queues nothing. */
  abstract queueWebhook(delivery: { workspaceId: string; ruleId: string; stepId: string; url: string; body: string }): Promise<string>;
  abstract attachWebhooks(workspaceId: string, deliveryIds: readonly string[], runId: string): Promise<void>;
  /** Due deliveries, leased (next try pushed out) so no other scheduler takes them while this one sends. */
  abstract leaseWebhooks(workspaceId: string, now: Date, leaseUntil: Date, limit: number): Promise<WebhookDeliveryJob[]>;
  abstract finishWebhook(workspaceId: string, id: string, result: { status: 'pending' | 'sent' | 'failed'; nextAttemptAt: Date; detail: string }): Promise<void>;
  /** Writes a step's outcome into a run's trace (a webhook's delivery result). */
  abstract setTraceDetail(workspaceId: string, runId: string, stepId: string, detail: string): Promise<void>;
  abstract saveWebhookSecret(workspaceId: string, ruleId: string, sealed: string): Promise<void>;

  abstract listRuns(workspaceId: string, ruleId: string, limit: number): Promise<AutomationRun[]>;
}
