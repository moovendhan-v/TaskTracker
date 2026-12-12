import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import { getErrorMessage } from '@/lib/errors';
import { platformSettingsApi, type PlatformSettingChange } from '../api/platform-settings.api';

const KEY = ['admin', 'platform-settings'] as const;

export function usePlatformSettings() {
  return useQuery({ queryKey: KEY, queryFn: platformSettingsApi.list });
}

export function useUpdatePlatformSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (entries: PlatformSettingChange[]) => platformSettingsApi.update(entries),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
    onError: (error) => toast.error(getErrorMessage(error)),
  });
}
