import { useQuery } from '@tanstack/react-query';
import { readMd2MagicSites } from '../lib/md2magic-sites';

/** Where Md2Magic's apps are; null when they're turned off here, undefined until that's known. */
export function useMd2MagicSites() {
  return useQuery({
    queryKey: ['md2magic-sites'],
    queryFn: async ({ signal }) => readMd2MagicSites(await (await fetch('/md2magic.json', { signal })).json().catch(() => null)),
    staleTime: Infinity,
    retry: 1,
  }).data;
}
