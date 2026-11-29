import { UserPlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Controller } from 'react-hook-form';
import type { RoleResponse } from '@taskflow/shared-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/sonner';
import { useServerForm } from '@/core/forms/use-server-form';
import { getErrorMessage } from '@/lib/errors';
import { useMemberMutations } from '../hooks/use-members';
import { RoleSelect } from './role-select';

interface Values {
  email: string;
  roleId: string;
}

export function AddMemberDialog({ workspaceId, roles }: { workspaceId: string; roles: RoleResponse[] }) {
  const [open, setOpen] = useState(false);
  const { add } = useMemberMutations(workspaceId);
  const defaultRole = roles.find((role) => role.systemKey === 'member')?.id ?? '';
  const { form, applyServerErrors } = useServerForm<Values>('member.add', { values: { email: '', roleId: defaultRole } });

  const submit = form.handleSubmit((values) =>
    add.mutate(values, {
      onSuccess: (result) => {
        toast.success(result.message);
        form.reset();
        setOpen(false);
      },
      onError: (error) => {
        if (!applyServerErrors(error)) toast.error(getErrorMessage(error));
      },
    }),
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlusIcon /> Invite
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite someone</DialogTitle>
          <DialogDescription>People with an account join right away; anyone else gets an email to create one (the link works for a week). You can only give roles with permissions you hold.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4" noValidate>
          <FormField id="member-email" label="Email" error={form.formState.errors.email?.message}>
            <Input id="member-email" type="email" {...form.register('email')} />
          </FormField>
          <FormField id="member-role" label="Role" error={form.formState.errors.roleId?.message}>
            <Controller
              control={form.control}
              name="roleId"
              render={({ field }) => <RoleSelect id="member-role" roles={roles} value={field.value} onChange={field.onChange} />}
            />
          </FormField>
          <DialogFooter>
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? 'Inviting…' : 'Invite'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
