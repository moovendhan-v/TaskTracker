import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A5: organization first. Every workspace belongs to an organization (a company), and the people of
 * a workspace are members of its organization. Accounts are invite-only, so invitations live here:
 * an organization (and optionally one of its workspaces, with a role) invites an email; only that
 * email can create an account, from a single-use link (the token is stored hashed).
 */
export class OrganizationFirst1730230000000 implements MigrationInterface {
  name = 'OrganizationFirst1730230000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);

    // Each workspace without an organization gets one of its own, named after it, owned by its owners.
    await q(`
      DO $$
      DECLARE w record; org uuid;
      BEGIN
        FOR w IN SELECT id, name, owner_id FROM workspace WHERE organization_id IS NULL LOOP
          org := gen_random_uuid();
          INSERT INTO organization (id, name, created_by) VALUES (org, left(w.name, 80), w.owner_id);
          INSERT INTO organization_member (organization_id, user_id, role)
            SELECT org, m.user_id, 'owner' FROM workspace_member m JOIN workspace_role r ON r.id = m.role_id
            WHERE m.workspace_id = w.id AND r.system_key = 'owner'
            ON CONFLICT DO NOTHING;
          INSERT INTO organization_member (organization_id, user_id, role) VALUES (org, w.owner_id, 'owner') ON CONFLICT DO NOTHING;
          UPDATE workspace SET organization_id = org WHERE id = w.id;
        END LOOP;
      END $$`);
    // The people of a workspace are people of its organization.
    await q(`
      INSERT INTO organization_member (organization_id, user_id, role)
      SELECT w.organization_id, m.user_id, 'member' FROM workspace_member m JOIN workspace w ON w.id = m.workspace_id
      ON CONFLICT DO NOTHING`);

    // A workspace always has an organization; an organization with workspaces can't be deleted.
    await q(`ALTER TABLE workspace DROP CONSTRAINT IF EXISTS workspace_organization_id_fkey`);
    await q(`ALTER TABLE workspace ADD CONSTRAINT workspace_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE RESTRICT`);
    await q(`ALTER TABLE workspace ALTER COLUMN organization_id SET NOT NULL`);

    // Moving a workspace to another organization takes an owner or admin of both.
    await q(`
      CREATE OR REPLACE FUNCTION workspace_organization_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.organization_id IS DISTINCT FROM OLD.organization_id AND NOT app_is_platform_scope()
          AND (
            NOT EXISTS (SELECT 1 FROM organization_member WHERE organization_id = NEW.organization_id AND user_id = app_current_user_id() AND role IN ('owner', 'admin'))
            OR (OLD.organization_id IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM organization_member WHERE organization_id = OLD.organization_id AND user_id = app_current_user_id() AND role IN ('owner', 'admin')))
          ) THEN
          RAISE EXCEPTION 'only an owner or admin of the organization can add a workspace to it' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN NEW;
      END $$`);

    await q(`
      CREATE TABLE invitation (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
        email text NOT NULL CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254),
        organization_role text NOT NULL DEFAULT 'member' CHECK (organization_role IN ('owner', 'admin', 'member')),
        workspace_id uuid REFERENCES workspace(id) ON DELETE CASCADE,
        workspace_role_id uuid REFERENCES workspace_role(id) ON DELETE SET NULL,
        token_hash text NOT NULL UNIQUE,
        invited_by text REFERENCES "user"(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        accepted_at timestamptz,
        accepted_by text REFERENCES "user"(id) ON DELETE SET NULL,
        revoked_at timestamptz,
        CHECK (workspace_role_id IS NULL OR workspace_id IS NOT NULL)
      )`);
    // One open invitation per person per organization (a new one replaces it).
    await q(`CREATE UNIQUE INDEX uq_invitation_open ON invitation (organization_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL`);
    await q(`CREATE INDEX idx_invitation_email_open ON invitation (email) WHERE accepted_at IS NULL AND revoked_at IS NULL`);
    await q(`ALTER TABLE invitation ENABLE ROW LEVEL SECURITY`);
    await q(`ALTER TABLE invitation FORCE ROW LEVEL SECURITY`);
    // The organization's own scope (its owners and admins act in it) or the platform (the sign-up gate,
    // accepting by token, the platform admin).
    await q(`CREATE POLICY tenant_isolation ON invitation USING (app_can_access_org(organization_id)) WITH CHECK (app_can_access_org(organization_id))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);
    await q(`DROP TABLE IF EXISTS invitation`);
    await q(`
      CREATE OR REPLACE FUNCTION workspace_organization_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.organization_id IS NOT NULL AND NEW.organization_id IS DISTINCT FROM OLD.organization_id AND NOT app_is_platform_scope()
          AND NOT EXISTS (
            SELECT 1 FROM organization_member
            WHERE organization_id = NEW.organization_id AND user_id = app_current_user_id() AND role IN ('owner', 'admin')
          ) THEN
          RAISE EXCEPTION 'only an owner or admin of the organization can add a workspace to it' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN NEW;
      END $$`);
    await q(`ALTER TABLE workspace ALTER COLUMN organization_id DROP NOT NULL`);
    await q(`ALTER TABLE workspace DROP CONSTRAINT IF EXISTS workspace_organization_id_fkey`);
    await q(`ALTER TABLE workspace ADD CONSTRAINT workspace_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organization(id) ON DELETE SET NULL`);
  }
}
