import type { PageRequest } from '../../../core/domain/page-request.js';
import type { AdminWorkspace } from './admin-user.js';

export abstract class AdminWorkspaceRepository {
  /** Newest first; search matches the workspace name; optionally one organization's. */
  abstract page(search: string | undefined, page: PageRequest, organizationId?: string): Promise<{ items: AdminWorkspace[]; total: number }>;
}
