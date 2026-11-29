import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A5 phase 3: HR belongs to the organization. Departments, people's profiles (job title,
 * manager), leave types, leave requests and balances, and attendance are shared by all of an
 * organization's workspaces, and a holiday calendar is added. Each workspace sees its
 * organization's HR rows (row-level security); what it lists is still its own people.
 *
 * Same-named departments and leave types of one organization's workspaces are merged (the oldest
 * is kept and everything pointing at the others is moved to it); a person's duplicate profiles
 * keep the newest, their balances add up, and at most one shift stays open.
 */
export class HrPerOrganization1730240000000 implements MigrationInterface {
  name = 'HrPerOrganization1730240000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);

    // The organization of the workspace this request is in; null outside a workspace.
    await q(`
      CREATE FUNCTION app_current_workspace_org() RETURNS uuid LANGUAGE sql STABLE AS $$
        SELECT organization_id FROM workspace WHERE id = app_current_workspace_id()
      $$`);
    // An organization's HR rows: platform scope, that organization's own scope, or one of its workspaces.
    await q(`
      CREATE FUNCTION app_can_access_hr(target uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT app_is_platform_scope() OR target = app_current_org_id() OR target = app_current_workspace_org()
      $$`);

    const tables = ['department', 'employee_profile', 'leave_type', 'leave_request', 'leave_balance', 'attendance_shift'];
    for (const table of tables) {
      await q(`ALTER TABLE ${table} ADD COLUMN organization_id uuid`);
      await q(`UPDATE ${table} t SET organization_id = w.organization_id FROM workspace w WHERE w.id = t.workspace_id`);
    }

    // Team dashboards read their department through this; it moves to the organization first.
    await q(`
      CREATE OR REPLACE FUNCTION app_in_department(ws uuid, dept uuid) RETURNS boolean
      LANGUAGE sql STABLE AS $$
        SELECT dept IS NOT NULL AND (
          EXISTS (SELECT 1 FROM department d JOIN workspace w ON w.organization_id = d.organization_id
                  WHERE w.id = ws AND d.id = dept AND d.head_user_id = app_current_user_id())
          OR EXISTS (SELECT 1 FROM employee_profile p JOIN workspace w ON w.organization_id = p.organization_id
                     WHERE w.id = ws AND p.department_id = dept AND p.user_id = app_current_user_id())
        )
      $$`);

    // Composite foreign keys that tie a department to one workspace go first.
    await q(`ALTER TABLE dashboard DROP CONSTRAINT IF EXISTS fk_dashboard_department`);
    await q(`
      DO $$ DECLARE c record; BEGIN
        FOR c IN SELECT conname, conrelid::regclass AS rel FROM pg_constraint
                 WHERE contype = 'f' AND confrelid = 'department'::regclass AND conrelid IN ('dashboard'::regclass, 'layout_team_default'::regclass)
        LOOP EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.rel, c.conname); END LOOP;
      END $$`);

    // Merge same-named departments within an organization into the oldest.
    await q(`
      CREATE TEMP TABLE department_merge AS
      SELECT id AS old_id, first_value(id) OVER (PARTITION BY organization_id, lower(name) ORDER BY created_at, id) AS new_id,
             head_user_id
      FROM department`);
    await q(`DELETE FROM department_merge WHERE old_id = new_id`);
    await q(`
      UPDATE department d SET head_user_id = m.head_user_id
      FROM (SELECT DISTINCT ON (new_id) new_id, head_user_id FROM department_merge WHERE head_user_id IS NOT NULL) m
      WHERE d.id = m.new_id AND d.head_user_id IS NULL`);
    await q(`UPDATE employee_profile p SET department_id = m.new_id FROM department_merge m WHERE p.department_id = m.old_id`);
    await q(`UPDATE dashboard x SET department_id = m.new_id FROM department_merge m WHERE x.department_id = m.old_id`);
    await q(`UPDATE layout_team_default x SET department_id = m.new_id FROM department_merge m WHERE x.department_id = m.old_id`);
    await q(`DELETE FROM department WHERE id IN (SELECT old_id FROM department_merge)`);

    // Merge same-named leave types the same way.
    await q(`
      CREATE TEMP TABLE leave_type_merge AS
      SELECT id AS old_id, first_value(id) OVER (PARTITION BY organization_id, lower(name) ORDER BY created_at, id) AS new_id
      FROM leave_type`);
    await q(`DELETE FROM leave_type_merge WHERE old_id = new_id`);
    await q(`UPDATE leave_request r SET leave_type_id = m.new_id FROM leave_type_merge m WHERE r.leave_type_id = m.old_id`);
    await q(`UPDATE leave_balance b SET leave_type_id = m.new_id FROM leave_type_merge m WHERE b.leave_type_id = m.old_id`);
    await q(`DELETE FROM leave_type WHERE id IN (SELECT old_id FROM leave_type_merge)`);

    // A person keeps their newest profile, adds up their balances and keeps one shift open.
    await q(`
      DELETE FROM employee_profile p USING (
        SELECT ctid, row_number() OVER (PARTITION BY organization_id, user_id ORDER BY updated_at DESC) AS rank FROM employee_profile
      ) ranked WHERE p.ctid = ranked.ctid AND ranked.rank > 1`);
    await q(`
      CREATE TEMP TABLE leave_balance_sum AS
      SELECT organization_id, user_id, leave_type_id, year, sum(used_days)::integer AS used_days, max(updated_at) AS updated_at
      FROM leave_balance GROUP BY organization_id, user_id, leave_type_id, year`);
    await q(`DELETE FROM leave_balance`);
    await q(`
      UPDATE attendance_shift s SET ended_at = newest.started_at, updated_at = now()
      FROM (SELECT organization_id, user_id, max(started_at) AS started_at FROM attendance_shift WHERE ended_at IS NULL GROUP BY organization_id, user_id) newest
      WHERE s.ended_at IS NULL AND s.organization_id = newest.organization_id AND s.user_id = newest.user_id AND s.started_at < newest.started_at`);

    // Keys and indexes move from the workspace to the organization.
    await q(`ALTER TABLE department DROP CONSTRAINT IF EXISTS uq_department_name`);
    await q(`ALTER TABLE department DROP CONSTRAINT IF EXISTS uq_department_workspace_id`);
    await q(`ALTER TABLE leave_type DROP CONSTRAINT IF EXISTS uq_leave_type_name`);
    await q(`ALTER TABLE employee_profile DROP CONSTRAINT employee_profile_pkey`);
    await q(`ALTER TABLE leave_balance DROP CONSTRAINT leave_balance_pkey`);
    await q(`DROP INDEX IF EXISTS uq_attendance_open`);
    await q(`DROP INDEX IF EXISTS idx_attendance_range`);
    await q(`DROP INDEX IF EXISTS idx_attendance_user`);
    await q(`DROP INDEX IF EXISTS idx_leave_request_user_start`);
    await q(`DROP INDEX IF EXISTS idx_leave_request_status_created`);

    for (const table of tables) {
      // The new policy replaces the old one at once: with row-level security forced, even the
      // foreign-key checks below see no rows of a table without a policy.
      await q(`DROP POLICY IF EXISTS tenant_isolation ON ${table}`);
      await q(`CREATE POLICY tenant_isolation ON ${table} USING (app_can_access_hr(organization_id)) WITH CHECK (app_can_access_hr(organization_id))`);
      await q(`ALTER TABLE ${table} ALTER COLUMN organization_id SET NOT NULL`);
      await q(`ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_organization FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE CASCADE`);
    }
    // Leave requests remember the workspace they were made in (for notifications); the rest belong to the organization only.
    await q(`ALTER TABLE leave_request ALTER COLUMN workspace_id DROP NOT NULL`);
    await q(`ALTER TABLE leave_request DROP CONSTRAINT IF EXISTS leave_request_workspace_id_fkey`);
    await q(`ALTER TABLE leave_request ADD CONSTRAINT leave_request_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE SET NULL`);
    for (const table of ['department', 'employee_profile', 'leave_type', 'leave_balance', 'attendance_shift']) {
      await q(`ALTER TABLE ${table} DROP COLUMN workspace_id`);
    }

    await q(`ALTER TABLE department ADD CONSTRAINT uq_department_name UNIQUE (organization_id, name)`);
    await q(`ALTER TABLE leave_type ADD CONSTRAINT uq_leave_type_name UNIQUE (organization_id, name)`);
    await q(`ALTER TABLE employee_profile ADD PRIMARY KEY (organization_id, user_id)`);
    await q(`ALTER TABLE leave_balance ADD PRIMARY KEY (organization_id, user_id, leave_type_id, year)`);
    await q(`CREATE UNIQUE INDEX uq_attendance_open ON attendance_shift (organization_id, user_id) WHERE ended_at IS NULL`);
    await q(`CREATE INDEX idx_attendance_range ON attendance_shift (organization_id, started_at)`);
    await q(`CREATE INDEX idx_attendance_user ON attendance_shift (organization_id, user_id, started_at DESC)`);
    await q(`CREATE INDEX idx_leave_request_user_start ON leave_request (organization_id, user_id, start_date)`);
    await q(`CREATE INDEX idx_leave_request_status_created ON leave_request (organization_id, status, created_at)`);

    // Team dashboards and team layouts point at a department of the workspace's organization.
    await q(`ALTER TABLE dashboard ADD CONSTRAINT fk_dashboard_department FOREIGN KEY (department_id) REFERENCES department(id) ON DELETE SET NULL`);
    await q(`ALTER TABLE layout_team_default ADD CONSTRAINT fk_layout_team_department FOREIGN KEY (department_id) REFERENCES department(id) ON DELETE CASCADE`);
    // …and only one of that organization's: the database refuses another organization's department.
    await q(`
      CREATE FUNCTION department_in_workspace_org() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.department_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM department d JOIN workspace w ON w.organization_id = d.organization_id
          WHERE d.id = NEW.department_id AND w.id = NEW.workspace_id) THEN
          RAISE EXCEPTION 'department_in_workspace_org: the department is not in this workspace''s organization' USING ERRCODE = 'foreign_key_violation';
        END IF;
        RETURN NEW;
      END $$`);
    for (const table of ['dashboard', 'layout_team_default']) {
      await q(`CREATE TRIGGER trg_${table}_department BEFORE INSERT OR UPDATE OF department_id, workspace_id ON ${table} FOR EACH ROW EXECUTE FUNCTION department_in_workspace_org()`);
    }

    // The organization's holiday calendar: leave doesn't count these days.
    await q(`
      CREATE TABLE holiday (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
        day date NOT NULL,
        name varchar(80) NOT NULL CHECK (length(btrim(name)) > 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_holiday_day UNIQUE (organization_id, day)
      )`);

    await q(`ALTER TABLE holiday ENABLE ROW LEVEL SECURITY`);
    await q(`ALTER TABLE holiday FORCE ROW LEVEL SECURITY`);
    await q(`CREATE POLICY tenant_isolation ON holiday USING (app_can_access_hr(organization_id)) WITH CHECK (app_can_access_hr(organization_id))`);

    await q(`
      INSERT INTO leave_balance (organization_id, user_id, leave_type_id, year, used_days, updated_at)
      SELECT organization_id, user_id, leave_type_id, year, used_days, updated_at FROM leave_balance_sum`);
    await q(`DROP TABLE department_merge, leave_type_merge, leave_balance_sum`);
  }

  async down(): Promise<void> {
    // Merged departments, leave types, profiles and balances can't be split back into workspaces.
    throw new Error('HrPerOrganization1730240000000 cannot be reverted: restore a backup taken before it');
  }
}
