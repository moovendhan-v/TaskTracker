import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Throttle } from '@nestjs/throttler';
import { RequirePlatformAdmin } from '../../../../core/access/require-platform-admin.decorator.js';
import { CurrentAccess } from '../../../../core/access/current-access.decorator.js';
import { RequirePermissions } from '../../../../core/access/require-permissions.decorator.js';
import { AgentTool } from '../../../../core/agent/agent-tool.decorator.js';
import { DomainError } from '../../../../core/domain/domain-error.js';
import { UuidArg, WorkspaceIdArg } from '../../../../core/graphql/args.js';
import { CurrentActor } from '../../../../core/http/decorators/current-actor.decorator.js';
import { Public } from '../../../../core/http/decorators/public.decorator.js';
import type { Actor, WorkspaceAccess } from '../../../../core/http/types/authenticated-request.js';
import { InvitationsService } from '../../application/invitations.service.js';
import { AcceptedInvitationGql, AdminOrganizationGql, InvitationGql, InvitationPreviewGql, InviteInput } from './organization.types.js';
import { AddMemberResultGql } from '../../../members/presentation/graphql/member.types.js';

const PER_MINUTE = (limit: number) => ({ default: { limit, ttl: 60_000 } });
const token = (value: string) => {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(value)) throw DomainError.notFound('Invitation');
  return value;
};

/**
 * A5: invitations (accounts are invite-only). Inviting, listing, resending and revoking need the
 * organization's owners/admins, the platform admin, or members.manage in the workspace. Reading an
 * invitation by its link is public (the token is the permission); accepting needs the invited
 * account. Never offered to AI agents: these are membership and security operations.
 */
@Resolver(() => InvitationGql)
export class InvitationsResolver {
  constructor(private readonly service: InvitationsService) {}

  @Mutation(() => InvitationGql, { description: 'Invite an email into an organization (and maybe one of its workspaces)' })
  @AgentTool(false)
  @Throttle(PER_MINUTE(30))
  inviteToOrganization(@UuidArg('organizationId') organizationId: string, @Args('input') input: InviteInput, @CurrentActor() actor: Actor): Promise<InvitationGql> {
    return this.service.invite(actor, organizationId, input);
  }

  @Query(() => [InvitationGql])
  @AgentTool(false)
  organizationInvitations(@UuidArg('organizationId') organizationId: string, @CurrentActor() actor: Actor): Promise<InvitationGql[]> {
    return this.service.list(actor, organizationId);
  }

  @Mutation(() => InvitationGql)
  @AgentTool(false)
  revokeInvitation(@UuidArg('invitationId') invitationId: string, @CurrentActor() actor: Actor): Promise<InvitationGql> {
    return this.service.revoke(actor, invitationId);
  }

  @Mutation(() => InvitationGql, { description: 'A fresh link and a fresh week; the old link stops working' })
  @AgentTool(false)
  @Throttle(PER_MINUTE(10))
  resendInvitation(@UuidArg('invitationId') invitationId: string, @CurrentActor() actor: Actor): Promise<InvitationGql> {
    return this.service.resend(actor, invitationId);
  }

  /** Public: the invitation link's page, before signing in. The token is the permission. */
  @Public()
  @Query(() => InvitationPreviewGql, { nullable: true })
  @AgentTool(false)
  @Throttle(PER_MINUTE(20))
  invitation(@Args('token') value: string): Promise<InvitationPreviewGql | null> {
    return this.service.preview(token(value));
  }

  @Mutation(() => AcceptedInvitationGql, { description: 'Accept an invitation as the invited (signed-in) account' })
  @AgentTool(false)
  @Throttle(PER_MINUTE(10))
  acceptInvitation(@Args('token') value: string, @CurrentActor() actor: Actor): Promise<AcceptedInvitationGql> {
    return this.service.accept(actor, token(value));
  }

  // ── From a workspace's Members page ──────────────────────────────────────

  @Mutation(() => AddMemberResultGql, { description: 'Add someone who has an account, or email them an invitation to create one' })
  @RequirePermissions('members.manage')
  @AgentTool(false)
  @Throttle(PER_MINUTE(30))
  inviteMember(
    @WorkspaceIdArg() _workspaceId: string,
    @Args('email') email: string,
    @UuidArg('roleId') roleId: string,
    @CurrentActor() actor: Actor,
    @CurrentAccess() access: WorkspaceAccess,
  ): Promise<AddMemberResultGql> {
    return this.service.inviteToWorkspace(actor, access, email, roleId);
  }

  @Query(() => [InvitationGql], { description: 'Open invitations into this workspace' })
  @RequirePermissions('members.manage')
  @AgentTool(false)
  workspaceInvitations(@WorkspaceIdArg() _workspaceId: string, @CurrentAccess() access: WorkspaceAccess): Promise<InvitationGql[]> {
    return this.service.listForWorkspace(access);
  }

  @Mutation(() => InvitationGql)
  @RequirePermissions('members.manage')
  @AgentTool(false)
  revokeWorkspaceInvitation(@WorkspaceIdArg() _workspaceId: string, @UuidArg('invitationId') invitationId: string, @CurrentActor() actor: Actor, @CurrentAccess() access: WorkspaceAccess): Promise<InvitationGql> {
    return this.service.revoke(actor, invitationId, access);
  }

  @Mutation(() => InvitationGql)
  @RequirePermissions('members.manage')
  @AgentTool(false)
  @Throttle(PER_MINUTE(10))
  resendWorkspaceInvitation(@WorkspaceIdArg() _workspaceId: string, @UuidArg('invitationId') invitationId: string, @CurrentActor() actor: Actor, @CurrentAccess() access: WorkspaceAccess): Promise<InvitationGql> {
    return this.service.resend(actor, invitationId, access);
  }

  // ── The platform admin ───────────────────────────────────────────────────

  @Query(() => [AdminOrganizationGql], { description: 'Every organization on the platform, with its size' })
  @RequirePlatformAdmin()
  @AgentTool(false)
  adminOrganizations(@Args('search', { type: () => String, nullable: true }) search: string | null): Promise<AdminOrganizationGql[]> {
    if (search && search.length > 100) throw DomainError.invalid('Search for at most 100 characters');
    return this.service.adminOrganizations(search);
  }

  @Mutation(() => InvitationGql, { description: 'Start an organization (a company) and invite its first owner' })
  @RequirePlatformAdmin()
  @AgentTool(false)
  @Throttle(PER_MINUTE(10))
  adminCreateOrganization(@Args('name') name: string, @Args('ownerEmail') ownerEmail: string, @CurrentActor() actor: Actor): Promise<InvitationGql> {
    return this.service.adminCreateOrganization(actor, name, ownerEmail);
  }

  @Query(() => [InvitationGql], { description: 'Every invitation on the platform, newest first' })
  @RequirePlatformAdmin()
  @AgentTool(false)
  adminInvitations(): Promise<InvitationGql[]> {
    return this.service.listAll();
  }
}
