import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../../../core/database/transactional-manager.js';
import type { Department, DepartmentWithCount, NewDepartment } from '../domain/department.js';
import { DepartmentRepository } from '../domain/department.repository.js';
import { DepartmentOrmEntity } from './department.orm-entity.js';

@Injectable()
export class TypeOrmDepartmentRepository extends DepartmentRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  private get repository() {
    return this.transactional.repository(DepartmentOrmEntity);
  }

  async listWithCounts(organizationId: string): Promise<DepartmentWithCount[]> {
    const departments = await this.repository.find({ where: { organizationId }, order: { name: 'ASC' } });
    if (departments.length === 0) return [];
    // Everyone in the organization with a profile in it, by table name so this module stays independent.
    const rows: { department_id: string; count: string }[] = await this.transactional.manager.query(
      `SELECT profile.department_id, COUNT(*) AS count
       FROM employee_profile profile
       WHERE profile.organization_id = $1 AND profile.department_id IS NOT NULL
       GROUP BY profile.department_id`,
      [organizationId],
    );
    const counts = new Map(rows.map((row) => [row.department_id, Number(row.count)]));
    return departments.map((department) => ({ ...department, memberCount: counts.get(department.id) ?? 0 }));
  }

  findInOrganization(organizationId: string, departmentId: string): Promise<Department | null> {
    return this.repository.findOneBy({ id: departmentId, organizationId });
  }

  create(department: NewDepartment): Promise<Department> {
    return this.repository.save(this.repository.create(department));
  }

  save(department: Department): Promise<Department> {
    return this.repository.save(this.repository.create(department));
  }

  async delete(organizationId: string, departmentId: string): Promise<void> {
    await this.repository.delete({ id: departmentId, organizationId });
  }
}
