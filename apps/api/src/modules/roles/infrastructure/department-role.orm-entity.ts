import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { DepartmentRole } from '../domain/department-role.js';

@Entity({ name: 'department_role' })
export class DepartmentRoleOrmEntity implements DepartmentRole {
  @PrimaryColumn({ type: 'uuid', name: 'workspace_id' })
  workspaceId: string;

  @PrimaryColumn({ type: 'uuid', name: 'department_id' })
  departmentId: string;

  @PrimaryColumn({ type: 'uuid', name: 'role_id' })
  roleId: string;

  @Column({ type: 'text', name: 'created_by', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
