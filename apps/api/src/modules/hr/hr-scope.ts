import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../core/database/transactional-manager.js';
import { DomainError } from '../../core/domain/domain-error.js';
import type { WorkspaceAccess } from '../../core/http/types/authenticated-request.js';

/**
 * A5: HR belongs to the organization. Every HR operation arrives through one of its workspaces;
 * this finds the organization whose HR rows it reads and writes (row-level security lets a
 * workspace see its own organization's). What a workspace lists is still its own people.
 */
@Injectable()
export class HrScope {
  constructor(private readonly transactional: TransactionalManager) {}

  async organizationOf(workspaceId: string): Promise<string> {
    const [row] = (await this.transactional.manager.query(`SELECT organization_id FROM workspace WHERE id = $1`, [workspaceId])) as { organization_id: string }[];
    if (!row) throw DomainError.notFound('Workspace');
    return row.organization_id;
  }

  /**
   * Departments, leave types and holidays are the whole organization's, so only its owners and
   * admins (or the platform admin) change them, on top of hr.manage in the workspace.
   */
  static assertOrganizationHrAdmin(access: WorkspaceAccess): void {
    if (access.organizationRole || access.viaPlatformRole) return;
    throw DomainError.forbidden('Departments, leave types and holidays are shared by the whole organization: its owners and admins change them');
  }
}
