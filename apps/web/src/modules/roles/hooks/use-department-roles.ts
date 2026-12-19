import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import { getErrorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { departmentRolesApi } from '../api/department-roles.api';

export function useDepartmentRoles(workspaceId: string, departmentId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.departmentRoles(workspaceId, departmentId),
    queryFn: () => departmentRolesApi.list(workspaceId, departmentId),
    enabled,
  });
}

export function useDepartmentRoleMutations(workspaceId: string, departmentId: string) {
  const queryClient = useQueryClient();
  const onError = (error: unknown) => toast.error(getErrorMessage(error));
  const onSuccess = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.departmentRoles(workspaceId, departmentId) });
    // The grant changes what the department's members (possibly the caller) may do.
    void queryClient.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) });
  };
  return {
    grant: useMutation({ mutationFn: (roleId: string) => departmentRolesApi.grant(workspaceId, departmentId, roleId), onSuccess, onError }),
    revoke: useMutation({ mutationFn: (roleId: string) => departmentRolesApi.revoke(workspaceId, departmentId, roleId), onSuccess, onError }),
  };
}
