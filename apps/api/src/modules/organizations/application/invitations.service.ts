import { Inject, Injectable } from '@nestjs/common';
import {
  canManageOrg,
  INVITATION_TTL_DAYS,
  isOrgRole,
  ORG_NAME_MAX,
  type AcceptInvitationResponse,
  type AdminOrganizationResponse,
  type InvitationPreview,
  type InvitationResponse,
  type InvitationState,
  type InviteRequest,
  type OrgRole,
} from '@taskflow/shared-types';
import { createHash, randomBytes } from 'node:crypto';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.schema.js';
import { Mailer } from '../../../core/auth/mailer/mailer.port.js';
import { AuditLogger } from '../../../core/audit/audit-logger.port.js';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import { entityTag } from '../../../core/cache/cache-keys.js';
import { CacheInvalidator } from '../../../core/cache/cache-invalidator.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import { domainEvent } from '../../../core/events/domain-event.js';
import { EventBus } from '../../../core/events/event-bus.port.js';
import type { Actor, WorkspaceAccess } from '../../../core/http/types/authenticated-request.js';
import { MembersService } from '../../members/application/members.service.js';
import { RolesService } from '../../roles/application/roles.service.js';
import { UsersService } from '../../users/application/users.service.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LIST_LIMIT = 200;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

interface InvitationRow {
  id: string;
  organization_id: string;
  organization_name: string;
  email: string;
  organization_role: string;
  workspace_id: string | null;
  workspace_name: string | null;
  workspace_role_id: string | null;
  workspace_role_name: string | null;
  invited_by_name: string | null;
  created_at: Date;
  expires_at: Date;
  accepted_at: Date | null;
  revoked_at: Date | null;
}

const SELECT = `
  SELECT i.id, i.organization_id, o.name AS organization_name, i.email, i.organization_role,
         i.workspace_id, w.name AS workspace_name, i.workspace_role_id, r.name AS workspace_role_name,
         u.name AS invited_by_name, i.created_at, i.expires_at, i.accepted_at, i.revoked_at
  FROM invitation i
  JOIN organization o ON o.id = i.organization_id
  LEFT JOIN workspace w ON w.id = i.workspace_id
  LEFT JOIN workspace_role r ON r.id = i.workspace_role_id
  LEFT JOIN "user" u ON u.id = i.invited_by`;

const stateOf = (row: InvitationRow, now = Date.now()): InvitationState =>
  row.accepted_at ? 'accepted' : row.revoked_at ? 'revoked' : row.expires_at.getTime() <= now ? 'expired' : 'open';

const toResponse = (row: InvitationRow): InvitationResponse => ({
  id: row.id,
  organizationId: row.organization_id,
  email: row.email,
  organizationRole: isOrgRole(row.organization_role) ? row.organization_role : 'member',
  workspaceId: row.workspace_id,
  workspaceName: row.workspace_name,
  workspaceRoleName: row.workspace_role_name,
  invitedByName: row.invited_by_name,
  state: stateOf(row),
  createdAt: row.created_at.toISOString(),
  expiresAt: row.expires_at.toISOString(),
});

const ROLE_RANK: Record<OrgRole, number> = { member: 0, admin: 1, owner: 2 };

/**
 * A5: accounts are invite-only. An organization's owners and admins (or the platform admin) invite
 * an email into the organization, optionally into one of its workspaces with a role. The email gets
 * a single-use link that expires in a week; the token is stored hashed. Only an invited email can
 * create an account (the Better Auth gate); accepting joins the organization (and the workspace).
 */
@Injectable()
export class InvitationsService {
  constructor(
    private readonly transactional: TransactionalManager,
    private readonly mailer: Mailer,
    private readonly audit: AuditLogger,
    private readonly eventBus: EventBus,
    private readonly members: MembersService,
    private readonly roles: RolesService,
    private readonly users: UsersService,
    private readonly cacheInvalidator: CacheInvalidator,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Invite into an organization (its owners and admins, or the platform admin). */
  async invite(actor: Actor, organizationId: string, request: InviteRequest): Promise<InvitationResponse> {
    const email = normalizeEmail(request.email);
    const role: OrgRole = request.organizationRole ?? 'member';
    if (!isOrgRole(role)) throw DomainError.invalid('Pick owner, admin or member');
    const mine = await this.organizationRole(actor, organizationId);
    if (role === 'owner' && mine !== 'owner' && mine !== 'platform') throw DomainError.forbidden('Only owners can invite owners');
    return this.inPlatform(async () => {
      await this.assertWorkspaceOf(organizationId, request.workspaceId ?? null, request.workspaceRoleId ?? null);
      return this.issue(actor, organizationId, email, role, request.workspaceId ?? null, request.workspaceRoleId ?? null);
    });
  }

  /**
   * From a workspace's Members page (members.manage there): someone who already has a confirmed
   * account is added at once (and joins the organization); anyone else gets an invitation email.
   * Answers the same either way, so it can't be used to find out who has an account.
   */
  async inviteToWorkspace(actor: Actor, access: WorkspaceAccess, emailInput: string, roleId: string): Promise<{ message: string }> {
    const email = normalizeEmail(emailInput);
    const role = await this.roles.getInWorkspace(access.workspaceId, roleId);
    await this.members.assertCanHandOut(access, role.id);
    const organizationId = await this.inPlatform(async () => {
      const [row] = await this.query<{ organization_id: string }>(`SELECT organization_id FROM workspace WHERE id = $1`, [access.workspaceId]);
      if (!row) throw DomainError.notFound('Workspace');
      return row.organization_id;
    });
    const existing = await this.users.findVerifiedByEmail(email);
    if (existing) {
      await this.members.add(actor, access, { email, roleId: role.id });
      await this.inPlatform(() => this.query(`INSERT INTO organization_member (organization_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`, [organizationId, existing.id]));
    } else {
      await this.inPlatform(() => this.issue(actor, organizationId, email, 'member', access.workspaceId, role.id));
    }
    return { message: 'Done: they can open this workspace now, or they get an email to create their account and join.' };
  }

  async list(actor: Actor, organizationId: string): Promise<InvitationResponse[]> {
    await this.organizationRole(actor, organizationId);
    const rows = await this.inPlatform(() => this.query<InvitationRow>(`${SELECT} WHERE i.organization_id = $1 ORDER BY i.created_at DESC LIMIT ${LIST_LIMIT}`, [organizationId]));
    return rows.map(toResponse);
  }

  /** The workspace's open invitations (members.manage there). */
  async listForWorkspace(access: WorkspaceAccess): Promise<InvitationResponse[]> {
    const rows = await this.inPlatform(() =>
      this.query<InvitationRow>(`${SELECT} WHERE i.workspace_id = $1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL ORDER BY i.created_at DESC LIMIT ${LIST_LIMIT}`, [access.workspaceId]),
    );
    return rows.map(toResponse);
  }

  /** The platform admin: every organization, with its size. */
  async adminOrganizations(search: string | null): Promise<AdminOrganizationResponse[]> {
    const rows = await this.inPlatform(() =>
      this.query<{ id: string; name: string; created_at: Date; members: string; workspaces: string; invitations: string; owners: string[] | null }>(
        `SELECT o.id, o.name, o.created_at,
                (SELECT count(*) FROM organization_member m WHERE m.organization_id = o.id) AS members,
                (SELECT count(*) FROM workspace w WHERE w.organization_id = o.id) AS workspaces,
                (SELECT count(*) FROM invitation i WHERE i.organization_id = o.id AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) AS invitations,
                (SELECT array_agg(u.name ORDER BY u.name) FROM organization_member m JOIN "user" u ON u.id = m.user_id WHERE m.organization_id = o.id AND m.role = 'owner') AS owners
         FROM organization o
         WHERE $1::text IS NULL OR o.name ILIKE '%' || $1 || '%'
         ORDER BY lower(o.name) LIMIT ${LIST_LIMIT}`,
        [search?.trim() ? search.trim().replace(/[%_\\]/g, (char) => `\\${char}`) : null],
      ),
    );
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: row.created_at.toISOString(),
      memberCount: Number(row.members),
      workspaceCount: Number(row.workspaces),
      openInvitationCount: Number(row.invitations),
      ownerNames: row.owners ?? [],
    }));
  }

  /**
   * The platform admin starts a company: the organization, and an invitation for its first owner
   * (who creates their account from it, or accepts with the one they have). The platform admin
   * doesn't become a member.
   */
  async adminCreateOrganization(actor: Actor, name: string, ownerEmail: string): Promise<InvitationResponse> {
    if (actor.platformRole !== 'SUPER_ADMIN') throw DomainError.notFound('Organization');
    const clean = name.trim();
    if (!clean || clean.length > ORG_NAME_MAX) throw DomainError.invalid(`Give the organization a name of up to ${ORG_NAME_MAX} characters`);
    const email = normalizeEmail(ownerEmail);
    return this.inPlatform(async () => {
      const [created] = await this.query<{ id: string }>(`INSERT INTO organization (id, name, created_by) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [clean, actor.userId]);
      await this.record(actor, created!.id, 'organization.create', { name: clean, by: 'platform_admin' });
      return this.issue(actor, created!.id, email, 'owner', null, null);
    });
  }

  /** Every invitation on the platform (the platform admin). */
  async listAll(): Promise<InvitationResponse[]> {
    const rows = await this.inPlatform(() => this.query<InvitationRow>(`${SELECT} ORDER BY i.created_at DESC LIMIT ${LIST_LIMIT}`));
    return rows.map(toResponse);
  }

  async revoke(actor: Actor, invitationId: string, workspace?: WorkspaceAccess): Promise<InvitationResponse> {
    const row = await this.load(invitationId);
    await this.assertCanManage(actor, row, workspace);
    if (stateOf(row) !== 'open') throw DomainError.invalid('This invitation is no longer open');
    await this.inPlatform(async () => {
      await this.query(`UPDATE invitation SET revoked_at = now() WHERE id = $1`, [row.id]);
      await this.record(actor, row.organization_id, 'invitation.revoke', { email: row.email, invitationId: row.id });
    });
    return toResponse({ ...row, revoked_at: new Date() });
  }

  /** A fresh link and a fresh week (the old link stops working). */
  async resend(actor: Actor, invitationId: string, workspace?: WorkspaceAccess): Promise<InvitationResponse> {
    const row = await this.load(invitationId);
    await this.assertCanManage(actor, row, workspace);
    if (row.accepted_at) throw DomainError.invalid('This invitation was already accepted');
    const role = isOrgRole(row.organization_role) ? row.organization_role : 'member';
    return this.inPlatform(() => this.issue(actor, row.organization_id, row.email, role, row.workspace_id, row.workspace_role_id));
  }

  /** What the invitation link shows. Public: the token is the permission. */
  async preview(token: string): Promise<InvitationPreview | null> {
    return this.inPlatform(async () => {
      const [row] = await this.query<InvitationRow>(`${SELECT} WHERE i.token_hash = $1`, [hashToken(token)]);
      if (!row) return null;
      const [account] = await this.query<{ id: string }>(`SELECT id FROM "user" WHERE lower(email) = $1`, [row.email]);
      return {
        organizationName: row.organization_name,
        workspaceName: row.workspace_name,
        email: row.email,
        invitedByName: row.invited_by_name,
        state: stateOf(row),
        expiresAt: row.expires_at.toISOString(),
        hasAccount: Boolean(account),
      };
    });
  }

  /**
   * The signed-in person accepts: it must be the invited email. They join the organization (keeping
   * a higher role they already have) and the workspace, and their email counts as confirmed (they
   * opened the link sent to it). Single use.
   */
  async accept(actor: Actor, token: string): Promise<AcceptInvitationResponse> {
    const accepted = await this.acceptInScope(actor, token);
    // A5: an owner or admin runs all the organization's workspaces, at once.
    if (accepted.workspaceIds.length > 0) await this.cacheInvalidator.invalidate(accepted.workspaceIds.map((id) => entityTag(id, 'access')));
    return accepted.response;
  }

  private async acceptInScope(actor: Actor, token: string): Promise<{ response: AcceptInvitationResponse; workspaceIds: string[] }> {
    return this.inPlatform(async () => {
      const [row] = await this.query<InvitationRow>(`${SELECT} WHERE i.token_hash = $1 FOR UPDATE OF i`, [hashToken(token)]);
      if (!row) throw DomainError.notFound('Invitation');
      const state = stateOf(row);
      if (state !== 'open') throw DomainError.invalid(state === 'accepted' ? 'This invitation was already used' : state === 'revoked' ? 'This invitation was withdrawn' : 'This invitation has expired. Ask for a new one.');
      const [me] = await this.query<{ email: string }>(`SELECT email FROM "user" WHERE id = $1`, [actor.userId]);
      if (!me || me.email.toLowerCase() !== row.email) throw DomainError.forbidden(`This invitation is for ${row.email}. Sign in with that email to accept it.`);

      const role: OrgRole = isOrgRole(row.organization_role) ? row.organization_role : 'member';
      const [current] = await this.query<{ role: string }>(`SELECT role FROM organization_member WHERE organization_id = $1 AND user_id = $2`, [row.organization_id, actor.userId]);
      if (!current) await this.query(`INSERT INTO organization_member (organization_id, user_id, role) VALUES ($1, $2, $3)`, [row.organization_id, actor.userId, role]);
      else if (isOrgRole(current.role) && ROLE_RANK[role] > ROLE_RANK[current.role]) {
        await this.query(`UPDATE organization_member SET role = $3 WHERE organization_id = $1 AND user_id = $2`, [row.organization_id, actor.userId, role]);
      }

      if (row.workspace_id) {
        const roleId = row.workspace_role_id ?? (await this.memberRoleId(row.workspace_id));
        const [added] = await this.query<{ id: string }>(
          `INSERT INTO workspace_member (workspace_id, user_id, role_id) VALUES ($1, $2, $3) ON CONFLICT (workspace_id, user_id) DO NOTHING RETURNING id`,
          [row.workspace_id, actor.userId, roleId],
        );
        if (added) {
          await this.eventBus.publish(domainEvent('member', 'created', { workspaceId: row.workspace_id, entityId: actor.userId, actorId: actor.userId, facts: { userId: actor.userId, roleName: row.workspace_role_name ?? 'Member' } }));
        }
      }
      await this.query(`UPDATE invitation SET accepted_at = now(), accepted_by = $2 WHERE id = $1`, [row.id, actor.userId]);
      await this.query(`UPDATE "user" SET "emailVerified" = true WHERE id = $1 AND "emailVerified" = false`, [actor.userId]);
      await this.record(actor, row.organization_id, 'invitation.accept', { email: row.email, invitationId: row.id, workspaceId: row.workspace_id });
      const runsWorkspaces = role === 'owner' || role === 'admin';
      const workspaceIds = runsWorkspaces ? (await this.query<{ id: string }>(`SELECT id FROM workspace WHERE organization_id = $1 LIMIT 500`, [row.organization_id])).map((workspace) => workspace.id) : [];
      return { response: { organizationId: row.organization_id, workspaceId: row.workspace_id }, workspaceIds };
    });
  }

  /** Creates (or replaces) the open invitation and emails the link. Call inside platform scope. */
  private async issue(actor: Actor, organizationId: string, email: string, role: OrgRole, workspaceId: string | null, workspaceRoleId: string | null): Promise<InvitationResponse> {
    const [member] = await this.query<{ id: string }>(
      `SELECT u.id FROM organization_member m JOIN "user" u ON u.id = m.user_id WHERE m.organization_id = $1 AND lower(u.email) = $2`,
      [organizationId, email],
    );
    if (member && !workspaceId) throw DomainError.conflict('They’re already in the organization');
    const token = randomBytes(32).toString('base64url');
    await this.query(`UPDATE invitation SET revoked_at = now() WHERE organization_id = $1 AND email = $2 AND accepted_at IS NULL AND revoked_at IS NULL`, [organizationId, email]);
    const [created] = await this.query<{ id: string }>(
      `INSERT INTO invitation (organization_id, email, organization_role, workspace_id, workspace_role_id, token_hash, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(days => $8)) RETURNING id`,
      [organizationId, email, role, workspaceId, workspaceRoleId, hashToken(token), actor.userId, INVITATION_TTL_DAYS],
    );
    const [row] = await this.query<InvitationRow>(`${SELECT} WHERE i.id = $1`, [created!.id]);
    await this.record(actor, organizationId, 'invitation.create', { email, role, workspaceId, invitationId: created!.id });
    await this.mailer.sendInvitation(email, {
      organizationName: row!.organization_name,
      workspaceName: row!.workspace_name,
      invitedByName: row!.invited_by_name,
      url: `${this.webOrigin()}/invite/${token}`,
      expiresInDays: INVITATION_TTL_DAYS,
    });
    return toResponse(row!);
  }

  /** "platform" for the platform admin; otherwise the caller's organization role (owners and admins only). */
  private async organizationRole(actor: Actor, organizationId: string): Promise<OrgRole | 'platform'> {
    if (actor.platformRole === 'SUPER_ADMIN') {
      const [exists] = await this.inPlatform(() => this.query<{ id: string }>(`SELECT id FROM organization WHERE id = $1`, [organizationId]));
      if (!exists) throw DomainError.notFound('Organization');
      return 'platform';
    }
    const [row] = await this.inPlatform(() => this.query<{ role: string }>(`SELECT role FROM organization_member WHERE organization_id = $1 AND user_id = $2`, [organizationId, actor.userId]));
    if (!row || !isOrgRole(row.role)) throw DomainError.notFound('Organization');
    if (!canManageOrg(row.role)) throw DomainError.forbidden('Only the organization’s owners and admins can invite people');
    return row.role;
  }

  /** Owners/admins of the organization, the platform admin, or members.manage in the invitation's workspace. */
  private async assertCanManage(actor: Actor, row: InvitationRow, workspace?: WorkspaceAccess): Promise<void> {
    if (workspace) {
      if (row.workspace_id !== workspace.workspaceId) throw DomainError.notFound('Invitation');
      return;
    }
    await this.organizationRole(actor, row.organization_id);
  }

  private async assertWorkspaceOf(organizationId: string, workspaceId: string | null, workspaceRoleId: string | null): Promise<void> {
    if (!workspaceId) {
      if (workspaceRoleId) throw DomainError.invalid('Pick the workspace for that role');
      return;
    }
    const [workspace] = await this.query<{ id: string }>(`SELECT id FROM workspace WHERE id = $1 AND organization_id = $2`, [workspaceId, organizationId]);
    if (!workspace) throw DomainError.invalid('That workspace isn’t in this organization');
    if (workspaceRoleId) {
      const [role] = await this.query<{ system_key: string | null }>(`SELECT system_key FROM workspace_role WHERE id = $1 AND workspace_id = $2`, [workspaceRoleId, workspaceId]);
      if (!role) throw DomainError.invalid('That role isn’t in the workspace');
    }
  }

  private async memberRoleId(workspaceId: string): Promise<string> {
    const [role] = await this.query<{ id: string }>(`SELECT id FROM workspace_role WHERE workspace_id = $1 AND system_key = 'member'`, [workspaceId]);
    if (!role) throw DomainError.invalid('The workspace has no member role');
    return role.id;
  }

  private async load(invitationId: string): Promise<InvitationRow> {
    const [row] = await this.inPlatform(() => this.query<InvitationRow>(`${SELECT} WHERE i.id = $1`, [invitationId]));
    if (!row) throw DomainError.notFound('Invitation');
    return row;
  }

  private webOrigin(): string {
    return (this.env.CORS_ORIGINS[0] ?? this.env.BETTER_AUTH_URL).replace(/\/$/, '');
  }

  private query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    return this.transactional.manager.query(sql, params);
  }

  /** Invitations cross tenants by nature (an email, an organization, a workspace, an account). */
  private inPlatform<T>(work: () => Promise<T>): Promise<T> {
    return this.transactional.runInScope({ kind: 'platform' }, work);
  }

  private record(actor: Actor, organizationId: string, action: string, metadata: Record<string, unknown>): Promise<void> {
    return this.audit.record(actor, { action, targetType: 'organization', targetId: organizationId, organizationId, metadata });
  }
}

function normalizeEmail(input: string): string {
  const email = input.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL.test(email)) throw DomainError.invalid('Enter a valid email address');
  return email;
}
