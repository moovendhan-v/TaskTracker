import type { LeaveType, NewLeaveType } from './leave-type.js';

export abstract class LeaveTypeRepository {
  abstract list(organizationId: string): Promise<LeaveType[]>;
  abstract findInOrganization(organizationId: string, leaveTypeId: string): Promise<LeaveType | null>;
  abstract create(leaveType: NewLeaveType): Promise<LeaveType>;
  abstract save(leaveType: LeaveType): Promise<LeaveType>;
  /** Fails with a foreign-key conflict while requests use the type. */
  abstract delete(organizationId: string, leaveTypeId: string): Promise<void>;
}
