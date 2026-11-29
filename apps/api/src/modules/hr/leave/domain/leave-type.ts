export interface LeaveType {
  id: string;
  /** A5: leave types are the organization's. */
  organizationId: string;
  name: string;
  color: string;
  /** null means unlimited. */
  annualAllowanceDays: number | null;
  requiresApproval: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NewLeaveType = Pick<LeaveType, 'organizationId' | 'name' | 'color' | 'annualAllowanceDays' | 'requiresApproval'>;
