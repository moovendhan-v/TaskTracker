import type { EmploymentType } from '@taskflow/shared-types';

export interface EmployeeProfile {
  /** A5: one profile per person per organization, seen from all its workspaces. */
  organizationId: string;
  userId: string;
  jobTitle: string | null;
  departmentId: string | null;
  managerUserId: string | null;
  employmentType: EmploymentType | null;
  /** yyyy-mm-dd */
  startDate: string | null;
  updatedAt: Date;
}

export type ProfileFields = Pick<EmployeeProfile, 'jobTitle' | 'departmentId' | 'managerUserId' | 'employmentType' | 'startDate'>;

/** A current member joined with their (possibly empty) profile. */
export interface DirectoryEntry extends ProfileFields {
  userId: string;
  name: string;
  email: string;
  departmentName: string | null;
}
