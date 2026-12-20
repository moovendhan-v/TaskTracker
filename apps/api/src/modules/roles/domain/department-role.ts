/** A workspace role granted to a department: every member of the department inherits it. */
export interface DepartmentRole {
  workspaceId: string;
  departmentId: string;
  roleId: string;
  createdBy: string | null;
  createdAt: Date;
}

export interface NewDepartmentRole {
  workspaceId: string;
  departmentId: string;
  roleId: string;
  createdBy: string | null;
}
