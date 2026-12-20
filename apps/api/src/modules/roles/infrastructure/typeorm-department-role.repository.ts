import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import type { DepartmentRole, NewDepartmentRole } from '../domain/department-role.js';
import { DepartmentRoleRepository } from '../domain/department-role.repository.js';
import { DepartmentRoleOrmEntity } from './department-role.orm-entity.js';

@Injectable()
export class TypeOrmDepartmentRoleRepository extends DepartmentRoleRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  private get repository() {
    return this.transactional.repository(DepartmentRoleOrmEntity);
  }

  listByWorkspace(workspaceId: string): Promise<DepartmentRole[]> {
    return this.repository.findBy({ workspaceId });
  }

  listForDepartment(workspaceId: string, departmentId: string): Promise<DepartmentRole[]> {
    return this.repository.findBy({ workspaceId, departmentId });
  }

  async roleIdsForDepartment(workspaceId: string, departmentId: string): Promise<string[]> {
    const rows = await this.repository.findBy({ workspaceId, departmentId });
    return rows.map((row) => row.roleId);
  }

  grant(grant: NewDepartmentRole): Promise<DepartmentRole> {
    return this.repository.save(this.repository.create(grant));
  }

  async revoke(workspaceId: string, departmentId: string, roleId: string): Promise<void> {
    await this.repository.delete({ workspaceId, departmentId, roleId });
  }

  departmentExists(_workspaceId: string, departmentId: string): Promise<boolean> {
    // Departments are organization-level; row-level security (app_can_access_hr) already limits
    // this read to the caller's organization, so a cross-organization id reads as not found.
    return this.transactional.manager
      .createQueryBuilder()
      .from('department', 'department')
      .where('department.id = :departmentId', { departmentId })
      .getExists();
  }
}
