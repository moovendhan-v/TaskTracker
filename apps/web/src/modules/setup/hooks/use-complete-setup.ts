import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { markSetupDone, setupApi, type CompleteSetupValues } from '../api/setup.api';

/** Creates the first platform admin, then clears the cache and sends them to sign in. */
export function useCompleteSetup() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CompleteSetupValues) => setupApi.complete(input),
    onSuccess: async () => {
      queryClient.clear();
      markSetupDone(queryClient);
      await navigate({ to: '/sign-in' });
    },
  });
}
