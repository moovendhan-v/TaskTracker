import type { PlatformRole } from '../domain/permissions.js';
import type { PageQuery } from '../domain/pagination.js';

export interface AdminUserResponse {
  id: string;
  name: string;
  email: string;
  platformRole: PlatformRole;
  suspended: boolean;
  workspaceCount: number;
  /** A5: the organizations they belong to, by name. */
  organizationNames: string[];
  createdAt: string;
}

export interface AdminUserQuery extends PageQuery {
  /** Matches name or email. */
  search?: string;
  /** A5: only people in this organization. */
  organizationId?: string;
}

/** Super admins change these; they can't change their own account. */
export interface UpdateAdminUserRequest {
  suspended?: boolean;
  platformRole?: PlatformRole;
}

export interface AdminWorkspaceResponse {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  memberCount: number;
  /** A5: every workspace belongs to an organization. */
  organizationId: string;
  organizationName: string;
  createdAt: string;
}

export interface AdminWorkspaceQuery extends PageQuery {
  search?: string;
  /** A5: only this organization's workspaces. */
  organizationId?: string;
}

export interface AuditLogEntryResponse {
  id: string;
  actorId: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string | null;
  workspaceId: string | null;
  /** Only shown to platform admins. */
  ip: string | null;
  /** Null unless a policy lets the caller read `audit.metadata`. */
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditLogQuery extends PageQuery {
  /** Prefix match, e.g. "hr." or "member.". */
  action?: string;
  actorId?: string;
  /** Platform admins only; workspace views are always scoped to their workspace. */
  workspaceId?: string;
}
