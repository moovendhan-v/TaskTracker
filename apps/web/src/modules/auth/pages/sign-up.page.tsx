import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { MailIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { hasFieldErrors, useServerForm } from '@/core/forms/use-server-form';
import { captchaSatisfied, TurnstileWidget } from '@/core/auth/turnstile-widget';
import { getErrorMessage } from '@/lib/errors';
import { invitationPreviewQuery } from '../api/invitations.api';
import { AuthLayout } from '../components/auth-layout';
import type { SignUpValues } from '../components/auth-schemas';
import { FormError } from '../components/form-error';
import { OtherSignIn, signInOptionsQuery } from '../components/other-sign-in';
import { useSignUp } from '../hooks/use-auth-actions';
import { pendingInvitation } from '../lib/pending-invitation';

const signInFooter = (
  <>
    Already have an account?{' '}
    <Link to="/sign-in" className="font-medium text-primary hover:underline">
      Sign in
    </Link>
  </>
);

/**
 * A5: accounts are invite-only. With an invitation link (opened in this tab), the form is for the
 * invited email; without one, the page says how to get in. `SIGN_UP_MODE=open` (development and
 * demos) keeps the open form.
 */
export function SignUpPage() {
  const [invitation] = useState(pendingInvitation);
  const options = useQuery(signInOptionsQuery);
  const preview = useQuery({ ...invitationPreviewQuery(invitation ?? ''), enabled: Boolean(invitation) });
  const invited = preview.data?.state === 'open' && !preview.data.hasAccount ? preview.data : null;

  if (options.isLoading || (invitation && preview.isLoading)) return <FullPageSpinner />;
  if (!invited && options.data?.signUp !== 'open') {
    return (
      <AuthLayout title="TaskFlow is invite-only" subtitle="Accounts are created from an invitation." footer={signInFooter}>
        <div className="grid gap-3 rounded-xl border bg-card p-5 text-sm">
          <MailIcon className="size-5 text-muted-foreground" />
          <p>Ask your organization’s admin to invite your work email. The invitation email has a link to create your account.</p>
          <p className="text-muted-foreground">Already invited? Open the link in that email.</p>
        </div>
      </AuthLayout>
    );
  }
  return <SignUpForm invitation={invited ? invitation : null} email={invited?.email ?? null} organizationName={invited?.organizationName ?? null} />;
}

function SignUpForm({ invitation, email, organizationName }: { invitation: string | null; email: string | null; organizationName: string | null }) {
  const [captcha, setCaptcha] = useState<string | null>(null);
  const signUp = useSignUp();
  const { form, applyServerErrors, hints } = useServerForm<SignUpValues>('auth.signUp', { defaultValues: { name: '', email: email ?? '', password: '' } });
  const { errors } = form.formState;
  useEffect(() => {
    if (email) form.setValue('email', email);
  }, [email, form]);

  const onSubmit = form.handleSubmit((values) => signUp.mutate({ ...values, email: email ?? values.email, captcha, invitation }, { onError: applyServerErrors }));

  return (
    <AuthLayout
      title="Create your account"
      subtitle={organizationName ? `You're invited to ${organizationName}.` : "Start organising your team's work in minutes."}
      footer={signInFooter}
    >
      {invitation ? null : <OtherSignIn />}
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormError message={signUp.error && !hasFieldErrors(signUp.error) ? getErrorMessage(signUp.error) : null} />
        <FormField id="name" label="Full name" error={errors.name?.message}>
          <Input id="name" autoComplete="name" aria-invalid={!!errors.name} {...form.register('name')} />
        </FormField>
        <FormField id="email" label="Work email" error={errors.email?.message} hint={email ? 'The invited email.' : undefined}>
          <Input id="email" type="email" autoComplete="email" readOnly={Boolean(email)} aria-invalid={!!errors.email} {...form.register('email')} />
        </FormField>
        <FormField id="password" label="Password" error={errors.password?.message} hint={hints('password').minLength ? `At least ${hints('password').minLength} characters.` : undefined}>
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register('password')} />
        </FormField>
        <TurnstileWidget action="sign-up" onToken={setCaptcha} />
        <Button type="submit" disabled={signUp.isPending || !captchaSatisfied(captcha)}>
          {signUp.isPending ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}
