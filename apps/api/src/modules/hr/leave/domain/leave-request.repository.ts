import type { LeaveStatus } from '@taskflow/shared-types';
import type { PageRequest } from '../../../../core/domain/page-request.js';
import type { LeaveRequest, LeaveRequestView, NewLeaveRequest } from './leave-request.js';

/**
 * A5: requests belong to the organization. Lists for a workspace show its own people's requests
 * (`workspaceId` filters by membership); a person's own requests and balances are organization-wide.
 */
export abstract class LeaveRequestRepository {
  abstract findInOrganization(organizationId: string, requestId: string): Promise<LeaveRequestView | null>;
  /** Newest first. */
  abstract listForUser(organizationId: string, userId: string, limit: number): Promise<LeaveRequestView[]>;
  /** Oldest pending first, so the queue is fair; only people of the workspace. */
  abstract page(organizationId: string, workspaceId: string, status: LeaveStatus | undefined, page: PageRequest): Promise<{ items: LeaveRequestView[]; total: number }>;
  /** True when the user has a pending or approved request overlapping the range. */
  abstract hasOverlap(organizationId: string, userId: string, startDate: string, endDate: string): Promise<boolean>;
  /** Pending working days per leave type for a user in a year. */
  abstract pendingDaysByType(organizationId: string, userId: string, year: number): Promise<Map<string, number>>;
  /** Approved leave of the workspace's people overlapping the range, dates only. */
  abstract approvedInRange(organizationId: string, workspaceId: string, from: string, to: string, limit: number): Promise<{ userId: string; startDate: string; endDate: string }[]>;
  abstract create(request: NewLeaveRequest): Promise<LeaveRequest>;
  abstract save(request: LeaveRequest): Promise<LeaveRequest>;
}
