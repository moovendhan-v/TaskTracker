import type { TwoStepRequirement } from '@taskflow/shared-types';
import type { NewWorkspace, Workspace } from './workspace.js';

export abstract class WorkspaceRepository {
  abstract findById(id: string): Promise<Workspace | null>;
  abstract findByIds(ids: readonly string[]): Promise<Workspace[]>;
  abstract create(workspace: NewWorkspace): Promise<Workspace>;
  abstract save(workspace: Workspace): Promise<Workspace>;
  abstract delete(id: string): Promise<void>;
  abstract getTwoStep(id: string): Promise<TwoStepRequirement>;
  abstract setTwoStep(id: string, requirement: TwoStepRequirement): Promise<void>;
  /** The two-step rule of the organization the workspace is in (A3), if any. */
  /** A5: organizations the user may create workspaces in (owner or admin). Call in platform scope. */
  /** A5 (platform scope): the workspaces of these organizations, with the user's role in each organization. */
  abstract findInOrganizations(organizationIds: readonly string[], userId: string): Promise<{ workspace: Workspace; role: 'owner' | 'admin' }[]>;
  abstract managedOrganizations(userId: string): Promise<{ id: string; name: string }[]>;
  /** A5 (open sign-up only): a new organization owned by the user. Call in platform scope. */
  abstract createOrganization(organization: { id: string; name: string; ownerId: string }): Promise<void>;
  abstract organizationTwoStep(id: string): Promise<{ name: string; require: TwoStepRequirement } | null>;
}
