import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * D3: a customizable office floor. One row per workspace holds its rooms (zones) as JSON; a
 * workspace with no row falls back to the built-in default floor. Editing is admin-only in the
 * app (needs workspace.manage); row-level security keeps each workspace to its own floor.
 */
export class OfficeFloor1730260000000 implements MigrationInterface {
  name = 'OfficeFloor1730260000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);
    await q(`
      CREATE TABLE office_floor (
        workspace_id uuid PRIMARY KEY REFERENCES workspace(id) ON DELETE CASCADE,
        zones jsonb NOT NULL,
        updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q(`ALTER TABLE office_floor ENABLE ROW LEVEL SECURITY`);
    await q(`ALTER TABLE office_floor FORCE ROW LEVEL SECURITY`);
    // Readable by anyone in the workspace; writes are gated to admins in the app layer and
    // kept to the caller's own workspace here.
    await q(`CREATE POLICY office_floor_read ON office_floor FOR SELECT USING (app_can_access_workspace(workspace_id))`);
    await q(`CREATE POLICY office_floor_insert ON office_floor FOR INSERT WITH CHECK (app_can_access_workspace(workspace_id))`);
    await q(`CREATE POLICY office_floor_update ON office_floor FOR UPDATE USING (app_can_access_workspace(workspace_id)) WITH CHECK (app_can_access_workspace(workspace_id))`);
    await q(`CREATE POLICY office_floor_delete ON office_floor FOR DELETE USING (app_can_access_workspace(workspace_id))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS office_floor`);
  }
}
