import { useMemo, useState, type ReactNode } from 'react';
import { ShieldCheckIcon, TrashIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useRoles } from '../hooks/use-roles';
import { useDepartmentRoleMutations, useDepartmentRoles } from '../hooks/use-department-roles';

interface DepartmentRolesDialogProps {
  workspaceId: string;
  departmentId: string;
  departmentName: string;
  trigger: ReactNode;
}

/**
 * Grant or revoke the workspace roles a department inherits. Every member of the
 * department gets the granted roles on top of their own. The server still blocks
 * granting a role whose access the caller does not already hold.
 */
export function DepartmentRolesDialog({ workspaceId, departmentId, departmentName, trigger }: DepartmentRolesDialogProps) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState('');
  const { data: granted = [] } = useDepartmentRoles(workspaceId, departmentId, open);
  const { data: roles = [] } = useRoles(workspaceId);
  const { grant, revoke } = useDepartmentRoleMutations(workspaceId, departmentId);

  const grantedIds = useMemo(() => new Set(granted.map((item) => item.roleId)), [granted]);
  const available = roles.filter((role) => !grantedIds.has(role.id));

  async function onGrant() {
    if (!picked) return;
    await grant.mutateAsync(picked);
    setPicked('');
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Roles for {departmentName}</DialogTitle>
          <DialogDescription>Everyone in this department inherits these roles on top of their own.</DialogDescription>
        </DialogHeader>

        <ul className="grid gap-2">
          {granted.length === 0 ? <li className="text-sm text-muted-foreground">No roles granted yet.</li> : null}
          {granted.map((item) => (
            <li key={item.roleId} className="flex items-center gap-2 rounded-md border px-3 py-2">
              <ShieldCheckIcon className="size-4 text-muted-foreground" />
              <span className="flex-1 text-sm font-medium">{item.roleName}</span>
              <Badge variant="secondary">inherited</Badge>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Revoke ${item.roleName}`}
                disabled={revoke.isPending}
                onClick={() => revoke.mutateAsync(item.roleId)}
              >
                <TrashIcon />
              </Button>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <Select value={picked} onValueChange={setPicked}>
            <SelectTrigger aria-label="Role to grant" className="flex-1">
              <SelectValue placeholder="Add a role…" />
            </SelectTrigger>
            <SelectContent>
              {available.length === 0 ? (
                <SelectItem value="none" disabled>
                  Every role is already granted
                </SelectItem>
              ) : (
                available.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          <Button onClick={onGrant} disabled={!picked || grant.isPending}>
            Grant
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
