import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateDepartmentRequest,
  CreateLeaveRequestRequest,
  CreateLeaveTypeRequest,
  DecideLeaveRequestRequest,
  LeaveStatus,
  UpdateDepartmentRequest,
  UpdateLeaveTypeRequest,
  UpsertEmployeeProfileRequest,
} from '@taskflow/shared-types';
import { toast } from '@/components/ui/sonner';
import { getErrorMessage } from '@/lib/errors';
import { queryKeys } from '@/lib/query-keys';
import { departmentsApi, employeesApi, holidaysApi, leaveRequestsApi, leaveTypesApi } from '../api/hr.api';

const onError = (error: unknown) => toast.error(getErrorMessage(error));

/** Every HR change can affect counts, balances and queues, so mutations refresh the whole HR cache. */
function useInvalidateHr(workspaceId: string) {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.hrRoot(workspaceId) });
}

export function useDepartments(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.departments(workspaceId), queryFn: () => departmentsApi.list(workspaceId) });
}

export function useEmployees(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.employees(workspaceId), queryFn: () => employeesApi.directory(workspaceId) });
}

/** A5: the organization's holidays in a year. */
export function useHolidays(workspaceId: string, year: number) {
  return useQuery({ queryKey: queryKeys.holidays(workspaceId, year), queryFn: () => holidaysApi.list(workspaceId, year), staleTime: 5 * 60_000 });
}

export function useHolidayMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const onSuccess = () => queryClient.invalidateQueries({ queryKey: ['workspaces', workspaceId, 'hr', 'holidays'] });
  return {
    create: useMutation({ mutationFn: ({ day, name }: { day: string; name: string }) => holidaysApi.create(workspaceId, day, name), onSuccess }),
    remove: useMutation({ mutationFn: (holidayId: string) => holidaysApi.remove(workspaceId, holidayId), onSuccess }),
  };
}

export function useLeaveTypes(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.leaveTypes(workspaceId), queryFn: () => leaveTypesApi.list(workspaceId) });
}

export function useMyLeave(workspaceId: string) {
  return useQuery({ queryKey: queryKeys.myLeave(workspaceId), queryFn: () => leaveRequestsApi.mine(workspaceId) });
}

export function useLeaveCalendar(workspaceId: string, from: string, to: string, enabled = true) {
  return useQuery({ queryKey: [...queryKeys.hrRoot(workspaceId), 'leave', 'calendar', from, to], queryFn: () => leaveRequestsApi.calendar(workspaceId, from, to), enabled });
}

export function useLeaveQueue(workspaceId: string, status: LeaveStatus | undefined) {
  return useQuery({ queryKey: queryKeys.leaveQueue(workspaceId, status ?? 'all'), queryFn: () => leaveRequestsApi.queue(workspaceId, status) });
}

export function useMyBalances(workspaceId: string, year: number) {
  return useQuery({ queryKey: queryKeys.myBalances(workspaceId, year), queryFn: () => leaveRequestsApi.myBalances(workspaceId, year) });
}

export function useDepartmentMutations(workspaceId: string) {
  const onSuccess = useInvalidateHr(workspaceId);
  return {
    create: useMutation({ mutationFn: (body: CreateDepartmentRequest) => departmentsApi.create(workspaceId, body), onSuccess, onError }),
    update: useMutation({
      mutationFn: ({ departmentId, body }: { departmentId: string; body: UpdateDepartmentRequest }) =>
        departmentsApi.update(workspaceId, departmentId, body),
      onSuccess,
      onError,
    }),
    remove: useMutation({ mutationFn: (departmentId: string) => departmentsApi.remove(workspaceId, departmentId), onSuccess, onError }),
  };
}

export function useUpsertProfile(workspaceId: string) {
  const onSuccess = useInvalidateHr(workspaceId);
  return useMutation({
    mutationFn: ({ userId, body }: { userId: string; body: UpsertEmployeeProfileRequest }) => employeesApi.upsert(workspaceId, userId, body),
    onSuccess,
    onError,
  });
}

export function useLeaveTypeMutations(workspaceId: string) {
  const onSuccess = useInvalidateHr(workspaceId);
  return {
    create: useMutation({ mutationFn: (body: CreateLeaveTypeRequest) => leaveTypesApi.create(workspaceId, body), onSuccess, onError }),
    update: useMutation({
      mutationFn: ({ leaveTypeId, body }: { leaveTypeId: string; body: UpdateLeaveTypeRequest }) =>
        leaveTypesApi.update(workspaceId, leaveTypeId, body),
      onSuccess,
      onError,
    }),
    remove: useMutation({ mutationFn: (leaveTypeId: string) => leaveTypesApi.remove(workspaceId, leaveTypeId), onSuccess, onError }),
  };
}

export function useLeaveMutations(workspaceId: string) {
  const onSuccess = useInvalidateHr(workspaceId);
  return {
    request: useMutation({
      mutationFn: (body: CreateLeaveRequestRequest) => leaveRequestsApi.create(workspaceId, body),
      onSuccess: async () => {
        toast.success('Time off requested');
        await onSuccess();
      },
      onError,
    }),
    decide: useMutation({
      mutationFn: ({ requestId, body }: { requestId: string; body: DecideLeaveRequestRequest }) =>
        leaveRequestsApi.decide(workspaceId, requestId, body),
      onSuccess: async (_request, { body }) => {
        toast.success(body.decision === 'approved' ? 'Time off approved' : 'Time off declined');
        await onSuccess();
      },
      onError,
    }),
    cancel: useMutation({
      mutationFn: (requestId: string) => leaveRequestsApi.cancel(workspaceId, requestId),
      onSuccess: async () => {
        toast.success('Request cancelled');
        await onSuccess();
      },
      onError,
    }),
  };
}
