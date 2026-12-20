import { Link } from '@tanstack/react-router';
import { BuildingIcon } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { PageHeader } from '@/components/common/page-header';
import { formatLongDate } from '@/lib/dates';
import { OrganizationFilter } from '../components/organization-filter';
import { Pager } from '../components/pager';
import { SearchBox } from '../components/search-box';
import { useAdminWorkspaces } from '../hooks/use-admin';

const PAGE_SIZE = 25;

export function AdminWorkspacesPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [organizationId, setOrganizationId] = useState('');
  const deferredSearch = useDeferredValue(search.trim());
  const { data } = useAdminWorkspaces({ page, pageSize: PAGE_SIZE, ...(deferredSearch && { search: deferredSearch }), ...(organizationId && { organizationId }) });

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Workspaces"
        description="Open a workspace or manage its members and roles."
        icon={<BuildingIcon className="size-5 text-muted-foreground" />}
        actions={
          <>
            <OrganizationFilter
              value={organizationId}
              onChange={(value) => {
                setOrganizationId(value);
                setPage(1);
              }}
            />
            <SearchBox
              label="Search workspaces"
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
          </>
        }
      />
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-3 p-4 md:p-6">
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Workspace</th>
                <th scope="col" className="px-4 py-2 font-medium">Organization</th>
                <th scope="col" className="px-4 py-2 font-medium">Owner</th>
                <th scope="col" className="px-4 py-2 font-medium">Members</th>
                <th scope="col" className="px-4 py-2 font-medium">Created</th>
                <th scope="col" className="px-4 py-2 font-medium">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {data?.items.map((workspace) => (
                <tr key={workspace.id}>
                  <td className="px-4 py-2 font-medium">
                    <Link to="/w/$workspaceId" params={{ workspaceId: workspace.id }} className="text-primary hover:underline">
                      {workspace.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <Link to="/o/$organizationId" params={{ organizationId: workspace.organizationId }} className="hover:underline">
                      {workspace.organizationName}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{workspace.ownerName}</td>
                  <td className="px-4 py-2 tabular-nums">
                    <Link to="/w/$workspaceId/members" params={{ workspaceId: workspace.id }} aria-label={`Manage members of ${workspace.name}`} className="whitespace-nowrap text-primary hover:underline">
                      {workspace.memberCount} {workspace.memberCount === 1 ? 'member' : 'members'}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{formatLongDate(workspace.createdAt)}</td>
                  <td className="px-4 py-2">
                    <Link to="/w/$workspaceId/roles" params={{ workspaceId: workspace.id }} aria-label={`Manage roles in ${workspace.name}`} className="whitespace-nowrap text-primary hover:underline">
                      Manage roles
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data ? <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} /> : null}
      </div>
    </div>
  );
}
