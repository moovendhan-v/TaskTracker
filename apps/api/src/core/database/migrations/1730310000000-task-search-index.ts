import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Task text search that can use its trigram index.
 *
 * Under row-level security Postgres applies the policies before any condition that isn't leakproof,
 * and ILIKE isn't, so `title ILIKE '%…%'` on `task` could never use idx_task_title_trgm: every search
 * scanned the workspace's tasks (about 0.7 s at 100k tasks, and most of the database's time under
 * load). Marking ILIKE leakproof needs a superuser, and `task` forces RLS even for its owner.
 *
 * So the searchable text also lives in `task_search_index`, which has no RLS and which the runtime
 * role cannot read at all. Its only way in is `task_search_ids(workspace, pattern)`, a SECURITY
 * DEFINER function that returns candidate task ids, and only for the workspace this transaction is
 * scoped to (the same rule as the tenant_isolation policy). The search query then reads `task` as
 * before, with RLS (space rules included) and the original ILIKE, so what anyone sees, and every
 * total, is decided exactly as before; the function only narrows which rows Postgres looks at.
 * A trigger keeps the copy current; deleting a task deletes its row.
 */
export class TaskSearchIndex1730310000000 implements MigrationInterface {
  name = 'TaskSearchIndex1730310000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);
    await q(`
      CREATE TABLE task_search_index (
        task_id uuid PRIMARY KEY REFERENCES task(id) ON DELETE CASCADE,
        workspace_id uuid NOT NULL,
        -- What task search matches: the title and '#<number>'.
        search_text text NOT NULL
      )`);
    await q(`CREATE INDEX idx_task_search_index_text ON task_search_index USING gin (search_text gin_trgm_ops)`);
    await q(`CREATE INDEX idx_task_search_index_workspace ON task_search_index (workspace_id)`);

    // The runtime role got access through the schema's default privileges: take it all away.
    await q(`
      DO $$
      DECLARE grantee_name text;
      BEGIN
        FOR grantee_name IN
          SELECT DISTINCT grantee FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND table_name = 'task_search_index' AND grantee NOT IN (current_user, 'PUBLIC')
        LOOP
          EXECUTE format('REVOKE ALL ON TABLE public.task_search_index FROM %I', grantee_name);
        END LOOP;
      END $$`);
    await q(`REVOKE ALL ON TABLE task_search_index FROM PUBLIC`);
    // Defence in depth for a role granted access later: the tenant rule applies to it. Not forced, so the
    // owner (the functions below) reads past it; forcing it would put ILIKE behind RLS again.
    await q(`ALTER TABLE task_search_index ENABLE ROW LEVEL SECURITY`);
    await q(`CREATE POLICY tenant_isolation ON task_search_index USING (app_can_access_workspace(workspace_id)) WITH CHECK (app_can_access_workspace(workspace_id))`);

    await q(`
      CREATE FUNCTION task_search_sync() RETURNS trigger
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
      BEGIN
        INSERT INTO public.task_search_index (task_id, workspace_id, search_text)
        VALUES (NEW.id, NEW.workspace_id, NEW.title || ' #' || NEW.number)
        ON CONFLICT (task_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id, search_text = EXCLUDED.search_text;
        RETURN NULL;
      END $$`);
    await q(`REVOKE ALL ON FUNCTION task_search_sync() FROM PUBLIC`);
    await q(`
      CREATE TRIGGER task_search_sync AFTER INSERT OR UPDATE OF title, number, workspace_id ON task
      FOR EACH ROW EXECUTE FUNCTION task_search_sync()`);

    // Ids of the workspace's tasks whose text matches; nothing for any other workspace.
    await q(`
      CREATE FUNCTION task_search_ids(target_workspace uuid, pattern text) RETURNS SETOF uuid
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
        SELECT task_id FROM public.task_search_index
         WHERE workspace_id = target_workspace
           AND public.app_can_access_workspace(target_workspace)
           AND search_text ILIKE pattern
      $$`);
    await q(`REVOKE ALL ON FUNCTION task_search_ids(uuid, text) FROM PUBLIC`);
    await q(`
      DO $$
      DECLARE grantee_name text;
      BEGIN
        -- The roles that may read tasks may ask for candidates.
        FOR grantee_name IN
          SELECT DISTINCT grantee FROM information_schema.role_table_grants
           WHERE table_schema = 'public' AND table_name = 'task' AND privilege_type = 'SELECT' AND grantee NOT IN (current_user, 'PUBLIC')
        LOOP
          EXECUTE format('GRANT EXECUTE ON FUNCTION public.task_search_ids(uuid, text) TO %I', grantee_name);
        END LOOP;
      END $$`);

    // Backfill. task forces RLS, so read it in platform scope (this transaction only).
    await q(`SELECT set_config('app.scope', 'platform', true)`);
    await q(`INSERT INTO task_search_index (task_id, workspace_id, search_text) SELECT id, workspace_id, title || ' #' || number FROM task`);
    await q(`SELECT set_config('app.scope', '', true)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER IF EXISTS task_search_sync ON task`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS task_search_sync()`);
    await queryRunner.query(`DROP FUNCTION IF EXISTS task_search_ids(uuid, text)`);
    await queryRunner.query(`DROP TABLE IF EXISTS task_search_index`);
  }
}
