import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskExceptions1730260000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE task_exception_event (
      workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
      task_id uuid NOT NULL REFERENCES task(id) ON DELETE CASCADE,
      version integer NOT NULL CHECK (version > 0),
      action text NOT NULL CHECK (action IN ('approve','renew','retire','permanent')),
      reason varchar(500) NOT NULL CHECK (length(trim(reason)) > 0),
      expiry date, actor_id text REFERENCES "user"(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (workspace_id,task_id,version),
      CHECK ((action IN ('approve','renew')) = (expiry IS NOT NULL))
    )`);
    await q.query('ALTER TABLE task_exception_event ENABLE ROW LEVEL SECURITY');
    await q.query('ALTER TABLE task_exception_event FORCE ROW LEVEL SECURITY');
    await q.query(`CREATE POLICY visible_task ON task_exception_event USING (
      app_can_access_workspace(workspace_id) AND EXISTS (
        SELECT 1 FROM task t WHERE t.id = task_id AND t.workspace_id = task_exception_event.workspace_id
      ))`);
  }
  async down(q: QueryRunner) { await q.query('DROP TABLE task_exception_event'); }
}
