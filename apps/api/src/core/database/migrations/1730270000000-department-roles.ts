import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Group-based access control: a department (an HR team) can be granted workspace
 * roles, and everyone whose HR profile is in that department inherits them. A
 * person's effective access becomes their own role plus every role their
 * department is granted — "the Engineering team may do X" instead of setting it
 * on each person.
 *
 * - `department_role`: which workspace roles a department is granted.
 *
 * Row-level security mirrors how a person already reads the role they hold: the
 * access check runs in user scope, so the policies that expose "the role and
 * policies you hold" (`held_role_read`, `held_role_policy_read`,
 * `held_policy_read`) are widened to also expose roles reachable through the
 * caller's department. Reading that chain in user scope needs a person to be
 * able to read their own HR profile and their department's grants, so two
 * own-row SELECT policies are added (both expose only the caller's own rows).
 */
export class DepartmentRoles1730270000000 implements MigrationInterface {
  name = 'DepartmentRoles1730270000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);

    await q(`
      CREATE TABLE department_role (
        workspace_id uuid NOT NULL,
        department_id uuid NOT NULL,
        role_id uuid NOT NULL REFERENCES workspace_role(id) ON DELETE CASCADE,
        created_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (workspace_id, department_id, role_id),
        CONSTRAINT fk_department_role_department
          FOREIGN KEY (department_id) REFERENCES department (id) ON DELETE CASCADE
      )`);
    await q(`CREATE INDEX idx_department_role_department ON department_role (department_id)`);
    await q(`CREATE INDEX idx_department_role_role ON department_role (role_id)`);

    await q(`ALTER TABLE department_role ENABLE ROW LEVEL SECURITY`);
    await q(`ALTER TABLE department_role FORCE ROW LEVEL SECURITY`);
    // Managed (read and written) by admins in workspace scope.
    await q(`
      CREATE POLICY tenant_isolation ON department_role
      USING (app_can_access_workspace(workspace_id))
      WITH CHECK (app_can_access_workspace(workspace_id))`);
    // User scope (access checks): a person may read the grants to their own department(s).
    await q(`
      CREATE POLICY own_department_role_read ON department_role FOR SELECT
      USING (department_id IN (SELECT department_id FROM employee_profile WHERE user_id = app_current_user_id()))`);

    // A person may read their own HR profile in any scope; HR scope still governs reading others'.
    // (Permissive, so it ORs with the existing organization-scoped tenant policy.)
    await q(`
      CREATE POLICY own_profile_read ON employee_profile FOR SELECT
      USING (user_id = app_current_user_id())`);

    // The departments the current user belongs to. STABLE and invoker-security: it reads
    // employee_profile under the own-profile policy, so it only ever returns the caller's own.
    await q(`
      CREATE FUNCTION app_user_department_ids() RETURNS SETOF uuid LANGUAGE sql STABLE AS $$
        SELECT department_id FROM employee_profile
        WHERE user_id = app_current_user_id() AND department_id IS NOT NULL
      $$`);

    // Widen "the roles you hold" to include roles granted to your department, so the access
    // check (user scope) can load them the same way it loads your own role.
    await q(`DROP POLICY held_role_read ON workspace_role`);
    await q(`
      CREATE POLICY held_role_read ON workspace_role FOR SELECT
      USING (
        id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id())
        OR id IN (
          SELECT role_id FROM department_role
          WHERE workspace_id = workspace_role.workspace_id
            AND department_id IN (SELECT app_user_department_ids())
        )
      )`);

    await q(`DROP POLICY held_role_policy_read ON role_policy`);
    await q(`
      CREATE POLICY held_role_policy_read ON role_policy FOR SELECT
      USING (
        role_id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id())
        OR role_id IN (
          SELECT role_id FROM department_role
          WHERE workspace_id = role_policy.workspace_id
            AND department_id IN (SELECT app_user_department_ids())
        )
      )`);

    await q(`DROP POLICY held_policy_read ON policy`);
    await q(`
      CREATE POLICY held_policy_read ON policy FOR SELECT
      USING (
        id IN (
          SELECT policy_id FROM role_policy
          WHERE role_id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id())
             OR role_id IN (
               SELECT role_id FROM department_role
               WHERE workspace_id = role_policy.workspace_id
                 AND department_id IN (SELECT app_user_department_ids())
             )
        )
      )`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);

    // Restore the original, membership-only visibility policies.
    await q(`DROP POLICY IF EXISTS held_policy_read ON policy`);
    await q(`
      CREATE POLICY held_policy_read ON policy FOR SELECT
      USING (id IN (SELECT policy_id FROM role_policy WHERE role_id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id())))`);

    await q(`DROP POLICY IF EXISTS held_role_policy_read ON role_policy`);
    await q(`
      CREATE POLICY held_role_policy_read ON role_policy FOR SELECT
      USING (role_id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id()))`);

    await q(`DROP POLICY IF EXISTS held_role_read ON workspace_role`);
    await q(`
      CREATE POLICY held_role_read ON workspace_role FOR SELECT
      USING (id IN (SELECT role_id FROM workspace_member WHERE user_id = app_current_user_id()))`);

    await q(`DROP FUNCTION IF EXISTS app_user_department_ids()`);
    await q(`DROP POLICY IF EXISTS own_profile_read ON employee_profile`);
    await q(`DROP TABLE IF EXISTS department_role`);
  }
}
