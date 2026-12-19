import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import { ExceptionRepository, type ExceptionInput, type ExceptionEntry } from '../domain/exception.repository.js';

@Injectable()
export class ExceptionStore extends ExceptionRepository {
  constructor(private readonly db: TransactionalManager) {
    super();
  }

  history(workspace: string, task: string): Promise<ExceptionEntry[]> {
    return this.db.manager.query(
      `SELECT version, action, reason, expiry::text, COALESCE(u.name,'Former member') AS "actorName",
      to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "createdAt"
      FROM task_exception_event e LEFT JOIN "user" u ON u.id=e.actor_id
      WHERE workspace_id=$1 AND task_id=$2 ORDER BY version DESC LIMIT 100`,
      [workspace, task],
    );
  }

  reviews(workspace: string, user: string): Promise<{ taskId: string; title: string; expiry: string }[]> {
    return this.db.manager.query(
      `SELECT t.id AS "taskId", t.title, latest.expiry::text
      FROM task t JOIN LATERAL (SELECT expiry FROM task_exception_event e
        WHERE e.workspace_id=t.workspace_id AND e.task_id=t.id ORDER BY version DESC LIMIT 1) latest ON true
      WHERE t.workspace_id=$1 AND COALESCE(t.assignee_id,t.created_by_id)=$2 AND latest.expiry <= CURRENT_DATE + 7
      ORDER BY latest.expiry,t.id LIMIT 100`,
      [workspace, user],
    );
  }

  async append(workspace: string, task: string, user: string, change: ExceptionInput) {
    const [row] = await this.db.manager.query(
      'SELECT coalesce(assignee_id,created_by_id) AS owner FROM task WHERE workspace_id=$1 AND id=$2 FOR UPDATE',
      [workspace, task],
    );
    if (!row) throw DomainError.notFound('Task');
    const [last] = await this.history(workspace, task);
    if ((last?.version ?? 0) !== change.version) throw DomainError.conflict('The exception changed. Refresh and review it again.');
    if (last && row.owner !== user) throw DomainError.forbidden('Only the cleanup owner can review this exception.');
    if ((!last && change.action !== 'approve') || (last && (!last.expiry || change.action === 'approve')))
      throw DomainError.invalid('This action is unavailable.');
    const dated = change.action === 'approve' || change.action === 'renew';
    const expiry = change.expiry;
    if (dated) {
      const parsed = new Date(String(expiry) + 'T00:00:00Z');
      if (
        !expiry ||
        !Number.isFinite(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== expiry ||
        expiry < new Date().toISOString().slice(0, 10) ||
        (last?.expiry && expiry <= last.expiry)
      )
        throw DomainError.invalid('Choose a valid expiry after the previous expiry and on or after today.');
    } else if (expiry) throw DomainError.invalid('A closed exception has no expiry.');
    await this.db.manager.query(
      `INSERT INTO task_exception_event(workspace_id,task_id,version,action,reason,expiry,actor_id)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [workspace, task, change.version + 1, change.action, change.reason.trim(), expiry ?? null, user],
    );
    return true;
  }
}
