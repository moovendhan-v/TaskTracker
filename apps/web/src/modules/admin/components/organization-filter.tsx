import { useQuery } from '@tanstack/react-query';
import { adminApi } from '../api/admin.api';

export const adminOrganizationsQuery = { queryKey: ['admin', 'organizations', 'all'] as const, queryFn: () => adminApi.organizations(null), staleTime: 60_000 };

/** A5: narrows an admin list to one organization's workspaces or people. */
export function OrganizationFilter({ value, onChange }: { value: string; onChange: (organizationId: string) => void }) {
  const organizations = useQuery(adminOrganizationsQuery);
  return (
    <select
      aria-label="Organization"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-9 max-w-48 rounded-md border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <option value="">All organizations</option>
      {organizations.data?.map((organization) => (
        <option key={organization.id} value={organization.id}>
          {organization.name}
        </option>
      ))}
    </select>
  );
}
