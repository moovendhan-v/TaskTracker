import type { DirectoryEntry, EmployeeProfile, ProfileFields } from './employee-profile.js';

/** A5: profiles are the organization's; the directory lists one workspace's members with them. */
export abstract class EmployeeProfileRepository {
  /** Every current member of the workspace with their organization profile, ordered by name, capped at `limit`. */
  abstract directory(organizationId: string, workspaceId: string, limit: number): Promise<DirectoryEntry[]>;
  abstract findEntry(organizationId: string, workspaceId: string, userId: string): Promise<DirectoryEntry | null>;
  abstract findProfile(organizationId: string, userId: string): Promise<EmployeeProfile | null>;
  /** Chain of managers above a person: [manager, manager's manager, …]. */
  abstract managerChain(organizationId: string, userId: string): Promise<string[]>;
  abstract upsert(organizationId: string, userId: string, fields: ProfileFields): Promise<void>;
}
