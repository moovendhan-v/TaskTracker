import { Injectable } from '@nestjs/common';
import type { SpaceSidebarCountsResponse } from '@taskflow/shared-types';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import type { NewSpace, Space } from '../domain/space.js';
import { SpaceRepository } from '../domain/space.repository.js';
import { SpaceOrmEntity } from './space.orm-entity.js';

const CLOSED_BUG_STATES = ['verified', 'closed', 'duplicate', 'wont_fix'];
const num = (value: unknown) => Number(value ?? 0);

@Injectable()
export class TypeOrmSpaceRepository extends SpaceRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  private get repository() {
    return this.transactional.repository(SpaceOrmEntity);
  }

  listByWorkspace(workspaceId: string): Promise<Space[]> {
    return this.repository.find({ where: { workspaceId }, order: { createdAt: 'ASC' } });
  }

  findInWorkspace(workspaceId: string, spaceId: string): Promise<Space | null> {
    return this.repository.findOneBy({ id: spaceId, workspaceId });
  }

  create(space: NewSpace): Promise<Space> {
    return this.repository.save(this.repository.create(space));
  }

  save(space: Space): Promise<Space> {
    return this.repository.save(this.repository.create(space));
  }

  async delete(workspaceId: string, spaceId: string): Promise<void> {
    await this.repository.delete({ id: spaceId, workspaceId });
  }

  /**
   * One round trip for the whole sidebar. Workspace scope: tasks in spaces the caller can't see
   * are hidden by row-level security, so their counts never include them.
   */
  async sidebarCounts(workspaceId: string, userId: string): Promise<SpaceSidebarCountsResponse[]> {
    const rows: Record<string, unknown>[] = await this.transactional.manager.query(
      `WITH tasks AS (
         SELECT l.space_id, t.id, t.due_date, t.assignee_id, t.sprint_id, st.category IN ('done', 'cancelled') AS closed
         FROM task t
         JOIN task_list l ON l.id = t.list_id AND l.workspace_id = t.workspace_id
         JOIN task_status st ON st.id = t.status_id
         WHERE t.workspace_id = $1
       ),
       active_sprint AS (
         SELECT DISTINCT ON (s.space_id) s.space_id, s.id, s.name, to_char(s.end_date, 'YYYY-MM-DD') AS end_date
         FROM sprint s WHERE s.workspace_id = $1 AND s.status = 'active'
         ORDER BY s.space_id, s.start_date DESC
       )
       SELECT sp.id,
              (SELECT count(*) FROM tasks t WHERE t.space_id = sp.id AND NOT t.closed) AS open_tasks,
              (SELECT count(*) FROM tasks t WHERE t.space_id = sp.id AND NOT t.closed AND t.due_date < now()) AS overdue_tasks,
              (SELECT count(*) FROM tasks t WHERE t.space_id = sp.id AND NOT t.closed AND t.due_date >= now() AND t.due_date < now() + interval '7 days') AS due_soon_tasks,
              (SELECT count(*) FROM tasks t WHERE t.space_id = sp.id AND NOT t.closed AND t.assignee_id = $2) AS my_open_tasks,
              (SELECT count(*) FROM tasks t JOIN bug_report b ON b.task_id = t.id WHERE t.space_id = sp.id AND b.qa_state <> ALL($3::text[])) AS open_bugs,
              (SELECT count(*) FROM tasks t JOIN bug_report b ON b.task_id = t.id WHERE t.space_id = sp.id AND b.qa_state <> ALL($3::text[]) AND b.severity IN ('P0', 'P1')) AS urgent_bugs,
              a.name AS sprint_name, a.end_date AS sprint_end,
              (SELECT count(*) FROM tasks t WHERE t.sprint_id = a.id AND t.closed) AS sprint_done,
              (SELECT count(*) FROM tasks t WHERE t.sprint_id = a.id) AS sprint_total,
              (SELECT count(*) FROM automation_rule r WHERE r.workspace_id = $1 AND r.space_id = sp.id AND r.enabled) AS automations,
              (SELECT count(*) FROM qa_plan p WHERE p.workspace_id = $1 AND p.space_id = sp.id AND p.status = 'open') AS qa_plans,
              (SELECT count(*) FROM document d WHERE d.workspace_id = $1 AND d.space_id = sp.id AND d.kind = 'page') AS docs
       FROM space sp
       LEFT JOIN active_sprint a ON a.space_id = sp.id
       WHERE sp.workspace_id = $1
       ORDER BY sp.name`,
      [workspaceId, userId, CLOSED_BUG_STATES],
    );
    return rows.map((row) => ({
      spaceId: String(row['id']),
      openTasks: num(row['open_tasks']),
      overdueTasks: num(row['overdue_tasks']),
      dueSoonTasks: num(row['due_soon_tasks']),
      myOpenTasks: num(row['my_open_tasks']),
      openBugs: num(row['open_bugs']),
      urgentBugs: num(row['urgent_bugs']),
      activeSprintName: (row['sprint_name'] as string | null) ?? null,
      activeSprintEndDate: (row['sprint_end'] as string | null) ?? null,
      activeSprintDone: num(row['sprint_done']),
      activeSprintTotal: num(row['sprint_total']),
      enabledAutomations: num(row['automations']),
      openQaPlans: num(row['qa_plans']),
      docs: num(row['docs']),
    }));
  }
}
