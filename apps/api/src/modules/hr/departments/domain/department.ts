export interface Department {
  id: string;
  /** A5: departments are the organization's, shared by its workspaces. */
  organizationId: string;
  name: string;
  headUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewDepartment = Pick<Department, 'organizationId' | 'name' | 'headUserId'>;

export interface DepartmentWithCount extends Department {
  /** People of the organization whose profile is in this department. */
  memberCount: number;
}
