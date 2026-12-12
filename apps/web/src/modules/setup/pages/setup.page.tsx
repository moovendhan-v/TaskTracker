import { KeyRoundIcon } from 'lucide-react';
import { Logo } from '@/components/common/logo';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { hasFieldErrors, useServerForm } from '@/core/forms/use-server-form';
import { getErrorMessage } from '@/lib/errors';
import type { CompleteSetupValues } from '../api/setup.api';
import { useCompleteSetup } from '../hooks/use-complete-setup';

/**
 * First-run wizard for a fresh appliance (AMI / on-prem). Shown only while no platform admin
 * exists. Creating that admin is gated by a one-time claim token the server prints to its log
 * (e.g. the EC2 system log), so a stranger who finds the instance before its owner can't seize it.
 */
export function SetupPage() {
  const complete = useCompleteSetup();
  const { form, applyServerErrors } = useServerForm<CompleteSetupValues>('setup.complete', {
    defaultValues: { token: '', name: '', email: '', password: '' },
  });
  const { errors } = form.formState;
  const topError = complete.error && !hasFieldErrors(complete.error) ? getErrorMessage(complete.error) : null;

  const onSubmit = form.handleSubmit((values) => complete.mutate(values, { onError: applyServerErrors }));

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Logo className="mb-8" />
        <h1 className="text-2xl font-semibold">Set up TaskFlow</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">Create the admin account that manages this instance.</p>

        <div className="mb-6 flex gap-3 rounded-xl border bg-card p-4 text-sm">
          <KeyRoundIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            The <span className="font-medium text-foreground">setup token</span> was printed to this server's log on first boot (on AWS, the
            EC2 system log). Paste it below to claim this instance.
          </p>
        </div>

        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          {topError ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {topError}
            </p>
          ) : null}
          <FormField id="token" label="Setup token" error={errors.token?.message}>
            <Input id="token" autoComplete="off" autoFocus aria-invalid={!!errors.token} {...form.register('token')} />
          </FormField>
          <FormField id="name" label="Your name" error={errors.name?.message}>
            <Input id="name" autoComplete="name" aria-invalid={!!errors.name} {...form.register('name')} />
          </FormField>
          <FormField id="email" label="Admin email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register('email')} />
          </FormField>
          <FormField id="password" label="Password" error={errors.password?.message} hint="At least 10 characters.">
            <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register('password')} />
          </FormField>
          <Button type="submit" disabled={complete.isPending}>
            {complete.isPending ? 'Setting up…' : 'Create admin account'}
          </Button>
        </form>
      </div>
    </div>
  );
}
