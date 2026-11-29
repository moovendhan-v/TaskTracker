import type { OrgRole } from '../domain/organization.js';

/** A5: accounts are invite-only. An invitation lasts a week and works once. */
export const INVITATION_TTL_DAYS = 7;
export const INVITATION_STATES = ['open', 'accepted', 'revoked', 'expired'] as const;
export type InvitationState = (typeof INVITATION_STATES)[number];

/** How invitations look to the organization's owners and admins (and the platform admin). */
export interface InvitationResponse {
  id: string;
  organizationId: string;
  email: string;
  organizationRole: OrgRole;
  workspaceId: string | null;
  workspaceName: string | null;
  workspaceRoleName: string | null;
  invitedByName: string | null;
  state: InvitationState;
  createdAt: string;
  expiresAt: string;
}

/** What the invitation link shows before it's accepted (the token proves the reader got the email). */
export interface InvitationPreview {
  organizationName: string;
  workspaceName: string | null;
  email: string;
  invitedByName: string | null;
  state: InvitationState;
  expiresAt: string;
  /** Whether that email already has an account: sign in to accept, or create one. */
  hasAccount: boolean;
}

export interface InviteRequest {
  email: string;
  organizationRole?: OrgRole | null;
  workspaceId?: string | null;
  workspaceRoleId?: string | null;
}

export interface AcceptInvitationResponse {
  organizationId: string;
  workspaceId: string | null;
}

/** How a deployment lets people in (signInOptions.signUp). */
export const SIGN_UP_MODES = ['invite', 'open'] as const;
export type SignUpMode = (typeof SIGN_UP_MODES)[number];

/** The platform admin's list of organizations. */
export interface AdminOrganizationResponse {
  id: string;
  name: string;
  createdAt: string;
  memberCount: number;
  workspaceCount: number;
  openInvitationCount: number;
  ownerNames: string[];
}
