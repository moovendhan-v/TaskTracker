import { Injectable } from '@nestjs/common';
import type { TaskPullRequestSummary } from '@taskflow/shared-types';
import { In, type SelectQueryBuilder } from 'typeorm';
import { found } from '../../../core/domain/found.js';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import { applyResourceQuery } from '../../../core/query/apply-resource-query.js';
import type { NormalizedQuery } from '../../../core/query/normalize-query.js';
import type { NewTask, Task } from '../domain/task.js';
import { TaskRepository, type TaskPage, type TaskCursor, type TaskSearchScope } from '../domain/task.repository.js';
import { TaskOrmEntity } from './task.orm-entity.js';
import { filterKind, timeTaskQuery } from './task.metrics.js';
import { CLOSED_STATUS_SQL, PRIORITY_RANK_SQL } from './task.query-resource.js';

const NEXT_NUMBER_SQL = 'UPDATE workspace SET next_task_number = next_task_number + 1 WHERE id = $1 RETURNING next_task_number - 1 AS number';

/**
 * With a search term, only tasks the search index returns for this workspace are read
 * (task_search_ids, see the TaskSearchIndex migration), so the trigram index does the work. The
 * search's own ILIKE (`:qs0`, from compileSearch) still decides the match, under row-level security.
 */
function withSearchIndex<B extends SelectQueryBuilder<TaskOrmEntity>>(builder: B, query: NormalizedQuery): B {
  if (query.search) builder.andWhere('task.id IN (SELECT public.task_search_ids(:workspaceId, :qs0))');
  return builder;
}

/** Never written from here: identity, timestamps the database keeps, and the trigger-kept space. */
const FIXED_FIELDS = new Set<keyof Task>(['id', 'workspaceId', 'createdAt', 'updatedAt', 'spaceId']);

/** The fields of `after` whose value differs from `before` (dates by time, arrays and JSON by content). */
function changedFields(before: Task, after: Task): Partial<Task> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(after) as (keyof Task)[]) {
    if (FIXED_FIELDS.has(key)) continue;
    if (!sameValue(before[key], after[key])) patch[key] = after[key];
  }
  return patch as Partial<Task>;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  if (a !== null && b !== null && typeof a === 'object' && typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/** TypeORM's Postgres driver returns [rows, rowCount] for UPDATE ... RETURNING. */
function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as T[];
}

@Injectable()
export class TypeOrmTaskRepository extends TaskRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  private get repository() {
    return this.transactional.repository(TaskOrmEntity);
  }

  findInWorkspace(workspaceId: string, taskId: string): Promise<Task | null> {
    return this.repository.findOneBy({ id: taskId, workspaceId });
  }

  findByNumber(workspaceId: string, number: number): Promise<Task | null> {
    return this.repository.findOneBy({ workspaceId, number });
  }

  findMany(workspaceId: string, taskIds: readonly string[]): Promise<Task[]> {
    if (taskIds.length === 0) return Promise.resolve([]);
    return this.repository.findBy({ workspaceId, id: In([...taskIds]) });
  }

  async window(workspaceId: string, listId: string, query: NormalizedQuery, after: TaskCursor | null): Promise<Task[]> {
    const builder = this.repository.createQueryBuilder('task')
      .where('task.workspace_id = :workspaceId AND task.list_id = :listId', { workspaceId, listId });
    if (after) {
      builder.andWhere('(task.position, task.id) > (:cursorPosition, :cursorId)', { cursorPosition: after.position, cursorId: after.id });
    }
    const labels = { query: 'window', scope: { listId }, page: after ? 'next' : 'first', filter: filterKind(query) } as const;
    return timeTaskQuery(labels, () => withSearchIndex(applyResourceQuery(builder, query), query).getMany());
  }

  async search(workspaceId: string, scope: TaskSearchScope, query: NormalizedQuery): Promise<TaskPage> {
    const builder = this.repository.createQueryBuilder('task').where('task.workspace_id = :workspaceId', { workspaceId });
    if (scope.listId) builder.andWhere('task.list_id = :scopeListId', { scopeListId: scope.listId });
    // task.space_id is kept from its list by a trigger (and indexed), so no join: a join made TypeORM
    // page with DISTINCT and count with COUNT(DISTINCT), which tripled the cost of a project's view.
    if (scope.spaceId) builder.andWhere('task.space_id = :scopeSpaceId', { scopeSpaceId: scope.spaceId });
    withSearchIndex(applyResourceQuery(builder, query), query);
    const labels = { query: 'search', scope, page: query.page > 1 ? 'deep' : 'first', filter: filterKind(query) } as const;
    const [sort] = query.sort;
    if (scope.listId && !scope.spaceId && query.page > 1 && query.sort.length === 1 && sort?.field.name === 'position' && sort.direction === 'asc') {
      return timeTaskQuery(labels, () => this.orderedListPage(workspaceId, builder));
    }
    return timeTaskQuery(labels, async () => {
      const [items, total] = await builder.getManyAndCount();
      return { items, total };
    });
  }

  /** Count visible rows in the same scan and sort only IDs and positions before loading the page. */
  private async orderedListPage(workspaceId: string, builder: SelectQueryBuilder<TaskOrmEntity>): Promise<TaskPage> {
    const page = builder.select('task.id', 'id').addSelect('COUNT(*) OVER ()', 'total');
    const { raw, entities } = await this.repository.createQueryBuilder('task')
      .innerJoin(`(${page.getQuery()})`, 'page', 'page.id = task.id')
      .setParameters(page.getParameters())
      .where('task.workspace_id = :workspaceId', { workspaceId })
      .addSelect('page.total', 'page_total')
      .orderBy('task.position', 'ASC')
      .addOrderBy('task.id', 'ASC')
      .getRawAndEntities<{ page_total: string }>();
    // Beyond the last page there is no row carrying the window count.
    const total = raw[0] ? Number(raw[0].page_total) : await builder.getCount();
    return { items: entities, total };
  }

  async maxPosition(workspaceId: string, listId: string): Promise<number> {
    const row = await this.repository
      .createQueryBuilder('task')
      .select('MAX(task.position)', 'max')
      .where('task.workspace_id = :workspaceId AND task.list_id = :listId', { workspaceId, listId })
      .getRawOne<{ max: number | null }>();
    return Number(row?.max ?? 0);
  }

  listInSprint(workspaceId: string, sprintId: string, limit: number): Promise<Task[]> {
    return this.repository.find({ where: { workspaceId, sprintId }, order: { position: 'ASC', createdAt: 'ASC' }, take: limit });
  }

  openInSpace(workspaceId: string, spaceId: string, limit: number): Promise<Task[]> {
    return this.repository
      .createQueryBuilder('task')
      .innerJoin('task_list', 'list', 'list.id = task.list_id AND list.workspace_id = task.workspace_id')
      .where('task.workspace_id = :workspaceId AND list.space_id = :spaceId', { workspaceId, spaceId })
      .andWhere(`NOT ${CLOSED_STATUS_SQL}`)
      .orderBy('task.created_at', 'ASC')
      .limit(limit)
      .getMany();
  }

  backlogInSpace(workspaceId: string, spaceId: string, limit: number): Promise<Task[]> {
    return this.repository
      .createQueryBuilder('task')
      .innerJoin('task_list', 'list', 'list.id = task.list_id AND list.workspace_id = task.workspace_id')
      .where('task.workspace_id = :workspaceId AND list.space_id = :spaceId', { workspaceId, spaceId })
      .andWhere(`task.sprint_id IS NULL AND NOT ${CLOSED_STATUS_SQL}`)
      .addSelect(PRIORITY_RANK_SQL, 'priority_rank')
      .orderBy('priority_rank', 'ASC')
      .addOrderBy('task.created_at', 'ASC')
      .limit(limit)
      .getMany();
  }

  async nextNumber(workspaceId: string): Promise<number> {
    // The UPDATE locks the workspace row only for this one statement (committed apart from the
    // request), so concurrent creates don't queue behind each other's whole transaction. Numbers stay
    // unique (uq_task_number); a create that fails afterwards leaves a gap, as a deleted task does.
    const [row] = await this.transactional.commitApart<{ number: number }>(NEXT_NUMBER_SQL, [workspaceId]).catch(() => [])
      // A workspace created in this same request isn't visible apart from it yet, and a request that
      // already holds the workspace row would wait on itself: number inside the request's transaction.
      .then(async (rows) => (rows.length ? rows : rowsOf<{ number: number }>(await this.transactional.manager.query(NEXT_NUMBER_SQL, [workspaceId]))));
    if (!row) throw new Error('Workspace not found while numbering a task');
    return Number(row.number);
  }

  async pullRequestSummaries(workspaceId: string, taskIds: readonly string[]): Promise<Map<string, TaskPullRequestSummary>> {
    if (taskIds.length === 0) return new Map();
    const rows: { task_id: string; open: string; merged: string; closed: string }[] = await this.transactional.manager.query(
      `SELECT task_id,
              COUNT(*) FILTER (WHERE state = 'open') AS open,
              COUNT(*) FILTER (WHERE state = 'merged') AS merged,
              COUNT(*) FILTER (WHERE state = 'closed') AS closed
         FROM github_pull_request
        WHERE workspace_id = $1 AND task_id = ANY($2::uuid[])
        GROUP BY task_id`,
      [workspaceId, [...taskIds]],
    );
    return new Map(rows.map((row) => [row.task_id, { open: Number(row.open), merged: Number(row.merged), closed: Number(row.closed) }]));
  }

  async countSubtasks(workspaceId: string, taskIds: readonly string[]): Promise<Map<string, number>> {
    if (taskIds.length === 0) return new Map();
    const rows = await this.repository
      .createQueryBuilder('task')
      .select('task.parent_id', 'parent_id')
      .addSelect('COUNT(*)', 'count')
      .where('task.workspace_id = :workspaceId AND task.parent_id IN (:...taskIds)', { workspaceId, taskIds: [...taskIds] })
      .groupBy('task.parent_id')
      .getRawMany<{ parent_id: string; count: string }>();
    return new Map(rows.map((row) => [row.parent_id, Number(row.count)]));
  }

  listSubtasks(workspaceId: string, parentId: string, limit: number): Promise<Task[]> {
    return this.repository.find({ where: { workspaceId, parentId }, order: { position: 'ASC', createdAt: 'ASC' }, take: limit });
  }

  async lockSubtree(workspaceId: string, taskId: string): Promise<Task[]> {
    const rows: { id: string }[] = await this.transactional.manager.query(
      `WITH RECURSIVE tree(id) AS (
        SELECT id FROM task WHERE workspace_id=$1 AND id=$2
        UNION SELECT child.id FROM task child JOIN tree ON tree.id=child.parent_id WHERE child.workspace_id=$1
      ) SELECT t.id FROM task t JOIN tree ON tree.id=t.id WHERE t.workspace_id=$1 ORDER BY t.id FOR UPDATE OF t`,
      [workspaceId, taskId],
    );
    return this.findMany(workspaceId, rows.map(row => row.id));
  }

  async moveSubtree(workspaceId: string, taskId: string, listId: string, position: number): Promise<number> {
    const result: unknown = await this.transactional.manager.query(
      `WITH RECURSIVE tree AS (
         SELECT id, 0 AS depth FROM task WHERE workspace_id = $1 AND id = $2
         UNION ALL
         SELECT t.id, tree.depth + 1 FROM task t JOIN tree ON t.parent_id = tree.id
         WHERE t.workspace_id = $1 AND tree.depth < 10
       )
       UPDATE task SET list_id = $3, position = CASE WHEN task.id = $2 THEN $4 ELSE task.position END, updated_at = now()
         FROM tree WHERE task.workspace_id = $1 AND task.id = tree.id
       RETURNING task.id`,
      [workspaceId, taskId, listId, position],
    );
    // UPDATE … RETURNING comes back as [rows, count].
    return Array.isArray(result) && Array.isArray(result[0]) ? result[0].length : 0;
  }

  async depthOf(workspaceId: string, taskId: string): Promise<number> {
    const rows: { depth: number }[] = await this.transactional.manager.query(
      `WITH RECURSIVE chain AS (
         SELECT id, parent_id, 0 AS depth FROM task WHERE workspace_id = $1 AND id = $2
         UNION ALL
         SELECT t.id, t.parent_id, chain.depth + 1 FROM task t JOIN chain ON t.id = chain.parent_id
         WHERE t.workspace_id = $1 AND chain.depth < 10
       )
       SELECT max(depth) AS depth FROM chain`,
      [workspaceId, taskId],
    );
    return Number(rows[0]?.depth ?? 0);
  }

  create(task: NewTask): Promise<Task> {
    return this.repository.save(this.repository.create(task));
  }

  save(task: Task): Promise<Task> {
    return this.repository.save(this.repository.create(task));
  }

  async lockForUpdate(workspaceId: string, taskIds: readonly string[]): Promise<void> {
    if (taskIds.length === 0) return;
    // NO KEY UPDATE is the lock an UPDATE takes: comments and activity that reference a task can
    // still be added meanwhile.
    await this.transactional.manager.query(
      'SELECT id FROM task WHERE workspace_id = $1 AND id = ANY($2::uuid[]) ORDER BY id FOR NO KEY UPDATE',
      [workspaceId, [...taskIds]],
    );
  }

  async saveChanges(before: Task, after: Task): Promise<Task> {
    const patch = changedFields(before, after);
    if (Object.keys(patch).length === 0) return after;
    const result = await this.repository
      .createQueryBuilder()
      .update(TaskOrmEntity)
      .set(patch)
      .where('id = :id AND workspace_id = :workspaceId', { id: after.id, workspaceId: after.workspaceId })
      .returning('updated_at')
      .execute();
    const row = found((result.raw as { updated_at: Date }[])[0], 'Task');
    return { ...after, updatedAt: row.updated_at };
  }

  async delete(workspaceId: string, taskId: string): Promise<void> {
    await this.repository.delete({ id: taskId, workspaceId });
  }
}
