import { Field, ID, InputType, ObjectType } from '@nestjs/graphql';
import { IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type {
  AcceptInvitationResponse,
  AdminOrganizationResponse,
  InvitationPreview,
  InvitationResponse,
  InvitationState,
  InviteRequest,
  OrganizationActivityResponse,
  OrganizationMemberResponse,
  OrganizationResponse,
  OrganizationSsoResponse,
  OrganizationWorkspaceResponse,
  OrgRole,
  TwoStepRequirement,
} from '@taskflow/shared-types';
import { JSONObjectScalar } from '../../../../core/graphql/json-object.scalar.js';

@ObjectType('Organization', { description: 'A group of workspaces run together (A3)' })
export class OrganizationGql implements OrganizationResponse {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field(() => String, { description: "The caller's role: owner, admin or member" }) role: OrgRole;
  @Field(() => String, { description: 'Two-step sign-in required in all its workspaces: off, admins or everyone' }) twoStepRequired: TwoStepRequirement;
  @Field() createdAt: string;
}

@ObjectType('OrganizationMember')
export class OrganizationMemberGql implements OrganizationMemberResponse {
  @Field(() => ID) userId: string;
  @Field() name: string;
  @Field() email: string;
  @Field(() => String) role: OrgRole;
  @Field() hasTwoStep: boolean;
  @Field() joinedAt: string;
}

@ObjectType('OrganizationWorkspace')
export class OrganizationWorkspaceGql implements OrganizationWorkspaceResponse {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field() color: string;
}

@ObjectType('OrganizationActivity')
export class OrganizationActivityGql implements OrganizationActivityResponse {
  @Field(() => ID) id: string;
  @Field() action: string;
  @Field(() => String, { nullable: true }) actorName: string | null;
  @Field() targetType: string;
  @Field(() => JSONObjectScalar) metadata: Record<string, unknown>;
  @Field() createdAt: string;
}

@ObjectType('WorkspaceOrganization', { description: 'The organization a workspace is in' })
export class WorkspaceOrganizationGql {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field(() => String) twoStepRequired: TwoStepRequirement;
}

@ObjectType('SsoDnsRecord', { description: 'A TXT record to add to the domain, proving the organization owns it' })
export class SsoDnsRecordGql {
  @Field() name: string;
  @Field() value: string;
}

@ObjectType('OrganizationSso', { description: 'Sign-in through the organization’s identity provider (OIDC); the client secret is never shown' })
export class OrganizationSsoGql implements OrganizationSsoResponse {
  @Field() domain: string;
  @Field() issuer: string;
  @Field() clientId: string;
  @Field({ description: 'The domain is proved; SSO works only then' }) verified: boolean;
  @Field(() => SsoDnsRecordGql, { nullable: true }) dnsRecord: SsoDnsRecordGql | null;
}

@InputType('OrganizationSsoInput')
export class OrganizationSsoInput {
  @Field({ description: 'Email domain, e.g. acme.com' }) @IsString() @MaxLength(253) domain: string;
  @Field({ description: 'Issuer URL, e.g. https://acme.okta.com' }) @IsString() @MaxLength(500) issuer: string;
  @Field() @IsString() @MaxLength(500) clientId: string;
  @Field() @IsString() @MaxLength(1000) clientSecret: string;
}

@ObjectType('Invitation', { description: 'A5: an invitation to an organization (and maybe one of its workspaces); accounts are invite-only' })
export class InvitationGql implements InvitationResponse {
  @Field(() => ID) id: string;
  @Field(() => ID) organizationId: string;
  @Field() email: string;
  @Field(() => String) organizationRole: OrgRole;
  @Field(() => ID, { nullable: true }) workspaceId: string | null;
  @Field(() => String, { nullable: true }) workspaceName: string | null;
  @Field(() => String, { nullable: true }) workspaceRoleName: string | null;
  @Field(() => String, { nullable: true }) invitedByName: string | null;
  @Field(() => String, { description: 'open, accepted, revoked or expired' }) state: InvitationState;
  @Field() createdAt: string;
  @Field() expiresAt: string;
}

@ObjectType('InvitationPreview', { description: 'What an invitation link shows before it is accepted' })
export class InvitationPreviewGql implements InvitationPreview {
  @Field() organizationName: string;
  @Field(() => String, { nullable: true }) workspaceName: string | null;
  @Field() email: string;
  @Field(() => String, { nullable: true }) invitedByName: string | null;
  @Field(() => String) state: InvitationState;
  @Field() expiresAt: string;
  @Field({ description: 'Whether that email already has an account (sign in to accept) or not (create one)' }) hasAccount: boolean;
}

@ObjectType('AcceptedInvitation')
export class AcceptedInvitationGql implements AcceptInvitationResponse {
  @Field(() => ID) organizationId: string;
  @Field(() => ID, { nullable: true }) workspaceId: string | null;
}

@InputType('InviteInput')
export class InviteInput implements InviteRequest {
  @Field() @IsEmail() @MaxLength(254) email: string;
  @Field(() => String, { nullable: true }) @IsOptional() @IsIn(['owner', 'admin', 'member']) organizationRole?: OrgRole | null;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID('4') workspaceId?: string | null;
  @Field(() => ID, { nullable: true }) @IsOptional() @IsUUID('4') workspaceRoleId?: string | null;
}

@ObjectType('AdminOrganization', { description: 'An organization as the platform admin sees it' })
export class AdminOrganizationGql implements AdminOrganizationResponse {
  @Field(() => ID) id: string;
  @Field() name: string;
  @Field() createdAt: string;
  @Field() memberCount: number;
  @Field() workspaceCount: number;
  @Field() openInvitationCount: number;
  @Field(() => [String]) ownerNames: string[];
}
