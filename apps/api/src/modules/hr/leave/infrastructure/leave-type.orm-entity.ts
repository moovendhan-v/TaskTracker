import { Column, Entity, Unique } from 'typeorm';
import { BaseOrmEntity } from '../../../../core/database/base.orm-entity.js';
import type { LeaveType } from '../domain/leave-type.js';

/** A5: the organization's; every query filters by organizationId (and row-level security does too). */
@Entity({ name: 'leave_type' })
@Unique(['organizationId', 'name'])
export class LeaveTypeOrmEntity extends BaseOrmEntity implements LeaveType {
  @Column({ type: 'uuid' })
  organizationId: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 7 })
  color: string;

  @Column({ type: 'integer', nullable: true })
  annualAllowanceDays: number | null;

  @Column({ type: 'boolean', default: true })
  requiresApproval: boolean;
}
