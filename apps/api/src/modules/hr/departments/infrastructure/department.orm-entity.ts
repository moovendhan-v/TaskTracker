import { Column, Entity, Unique } from 'typeorm';
import { BaseOrmEntity } from '../../../../core/database/base.orm-entity.js';
import type { Department } from '../domain/department.js';

/** A5: the organization's; every query filters by organizationId (and row-level security does too). */
@Entity({ name: 'department' })
@Unique(['organizationId', 'name'])
export class DepartmentOrmEntity extends BaseOrmEntity implements Department {
  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'text', nullable: true })
  headUserId: string | null;
}
