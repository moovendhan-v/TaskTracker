import type { NormalizedQuery } from '../../../core/query/normalize-query.js';
import type { TaskPullRequestSummary } from '@taskflow/shared-types';
import type { NewTask, Task } from './task.js';

export type TaskCursor = Pick<Task, 'position' | 'id'>;

export interface TaskPage {
  items: Task[];
  total: number;
}

/** Fixed limits a view puts on a search, on top of the user's filters. */
export interface TaskSearchScope {
  listId?: string;
  spaceId?: string;
}

export abstract class TaskRepository {
  abstract findInWorkspace(workspaceId: string, taskId: string): Promise<Task | null>;
  abstract findByNumber(workspaceId: string, number: number): Promise<Task | null>;
  /** Tasks by id in the workspace; missing ids are left out. */
  abstract findMany(workspaceId: string, taskIds: readonly string[]): Promise<Task[]>;
  /** Highest position in the list, or 0 when it's empty. */
  abstract maxPosition(workspaceId: string, listId: string): Promise<number>;
  /** Tasks planned into a sprint, across every list in its space. */
  abstract listInSprint(workspaceId: string, sprintId: string, limit: number): Promise<Task[]>;
  /** Unfinished tasks in a space's lists that aren't in any sprint. */
  abstract backlogInSpace(workspaceId: string, spaceId: string, limit: number): Promise<Task[]>;
  /** One page of tasks matching a validated resource query, within the scope. */
  /** Unfinished tasks in a space (subtasks included), oldest first. */
  abstract openInSpace(workspaceId: string, spaceId: string, limit: number): Promise<Task[]>;
  abstract window(workspaceId: string, listId: string, query: NormalizedQuery, after: TaskCursor | null): Promise<Task[]>;
  abstract search(workspaceId: string, scope: TaskSearchScope, query: NormalizedQuery): Promise<TaskPage>;
  /** The next number in the workspace's sequence; locks the counter until the transaction ends. */
  abstract nextNumber(workspaceId: string): Promise<number>;
  /** How many direct subtasks each task has. */
  abstract countSubtasks(workspaceId: string, taskIds: readonly string[]): Promise<Map<string, number>>;
  /** Linked GitHub pull requests by state, for the tasks that have any (a read of the integration's links). */
  abstract pullRequestSummaries(workspaceId: string, taskIds: readonly string[]): Promise<Map<string, TaskPullRequestSummary>>;
  /** Direct subtasks, in position order. */
  abstract listSubtasks(workspaceId: string, parentId: string, limit: number): Promise<Task[]>;
  /** How many ancestors a task has (0 for a top-level task). */
  /** Moves a task and all its subtasks to another list; the task itself goes to `position`. Returns how many moved. */
  abstract lockSubtree(workspaceId: string, taskId: string): Promise<Task[]>;
  abstract moveSubtree(workspaceId: string, taskId: string, listId: string, position: number): Promise<number>;
  abstract depthOf(workspaceId: string, taskId: string): Promise<number>;
  abstract create(task: NewTask): Promise<Task>;
  abstract save(task: Task): Promise<Task>;

  /**
   * Writes only the fields that differ between `before` (as read) and `after`, in one statement:
   * no read-back first, as `save` does. Returns `after` with its new `updatedAt`.
   */
  abstract saveChanges(before: Task, after: Task): Promise<Task>;

  /**
   * Locks these tasks for the rest of the transaction, in id order, before a change to several of
   * them: two such changes then lock in the same order and can't deadlock. Ids not in the workspace
   * are skipped.
   */
  abstract lockForUpdate(workspaceId: string, taskIds: readonly string[]): Promise<void>;
  abstract delete(workspaceId: string, taskId: string): Promise<void>;
}
