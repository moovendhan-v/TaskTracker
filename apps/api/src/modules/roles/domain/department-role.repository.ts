import type { DepartmentRole, NewDepartmentRole } from './department-role.js';

export abstract class DepartmentRoleRepository {
  /** Every department→role grant in the workspace. */
  abstract listByWorkspace(workspaceId: string): Promise<DepartmentRole[]>;
  /** The roles granted to one department. */
  abstract listForDepartment(workspaceId: string, departmentId: string): Promise<DepartmentRole[]>;
  /** Just the role ids granted to one department. */
  abstract roleIdsForDepartment(workspaceId: string, departmentId: string): Promise<string[]>;
  abstract grant(grant: NewDepartmentRole): Promise<DepartmentRole>;
  abstract revoke(workspaceId: string, departmentId: string, roleId: string): Promise<void>;
  /** True when the department exists in the workspace. */
  abstract departmentExists(workspaceId: string, departmentId: string): Promise<boolean>;
}
