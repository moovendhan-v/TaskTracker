import { Link } from '@tanstack/react-router';
import { ArrowLeftIcon } from 'lucide-react';
import { Logo } from '@/components/common/logo';
import { OrganizationPage } from './organization.page';

/**
 * A5: an organization's own home (`/o/:organizationId`), outside any workspace: its workspaces
 * (owners and admins open any of them and start new ones), people and invitations, security and
 * activity. The platform admin reaches every organization's home from the admin console.
 */
export function OrganizationHomePage({ organizationId }: { organizationId: string }) {
  return (
    <div className="flex min-h-full flex-col">
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        <Logo />
        <Link to="/" className="ml-auto inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> Back to work
        </Link>
      </header>
      <OrganizationPage organizationId={organizationId} />
    </div>
  );
}
