import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Building2Icon } from 'lucide-react';
import { useEffect } from 'react';
import { FullPageSpinner } from '@/components/common/full-page-spinner';
import { Button } from '@/components/ui/button';
import { authClient } from '@/core/auth/auth-client';
import { formatLongDate } from '@/lib/dates';
import { getErrorMessage } from '@/lib/errors';
import { invitationPreviewQuery, invitationsApi } from '../api/invitations.api';
import { AuthLayout } from '../components/auth-layout';
import { FormError } from '../components/form-error';
import { useSignOut } from '../hooks/use-auth-actions';
import { forgetInvitation, INVITATION_TOKEN, rememberInvitation } from '../lib/pending-invitation';

const STATE_MESSAGES: Record<string, string> = {
  accepted: 'This invitation has already been used. Sign in to continue.',
  revoked: 'This invitation was cancelled. Ask the person who invited you for a new one.',
  expired: 'This invitation has expired. Ask the person who invited you to send a new link.',
};

/**
 * A5: an invitation link (`/invite/:token`). Shows what it's for; signed out, it leads to creating
 * the account (or signing in, when the email has one) and back here; signed in as the invited
 * email, it joins the organization (and workspace) in one click.
 */
export function InvitationPage({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const valid = INVITATION_TOKEN.test(token);
  const preview = useQuery({ ...invitationPreviewQuery(token), enabled: valid });
  const session = useQuery({ queryKey: ['auth', 'invitation-session'], queryFn: async () => (await authClient.getSession()).data?.user ?? null, staleTime: 0 });
  const signOut = useSignOut();
  const accept = useMutation({
    mutationFn: () => invitationsApi.accept(token),
    onSuccess: async (result) => {
      forgetInvitation();
      await queryClient.invalidateQueries();
      if (result.workspaceId) await navigate({ to: '/w/$workspaceId', params: { workspaceId: result.workspaceId } });
      else await navigate({ to: '/' });
    },
  });

  // Kept for this tab, so signing in or creating the account (even via GitHub) comes back here.
  useEffect(() => {
    if (valid && preview.data?.state === 'open') rememberInvitation(token);
  }, [valid, preview.data?.state, token]);

  if (valid && (preview.isLoading || session.isLoading)) return <FullPageSpinner />;
  const invitation = valid ? preview.data : null;
  if (!invitation || invitation.state !== 'open') {
    forgetInvitation();
    return (
      <AuthLayout title="Invitation" subtitle={invitation ? (STATE_MESSAGES[invitation.state] ?? '') : 'This invitation link isn’t valid.'}>
        <Button asChild variant="outline" className="w-full">
          <Link to="/sign-in">Go to sign in</Link>
        </Button>
      </AuthLayout>
    );
  }

  const where = invitation.workspaceName ? `${invitation.organizationName} · ${invitation.workspaceName}` : invitation.organizationName;
  const user = session.data;
  const sameEmail = user && user.email.toLowerCase() === invitation.email.toLowerCase();
  return (
    <AuthLayout title={`Join ${invitation.organizationName}`} subtitle={invitation.invitedByName ? `${invitation.invitedByName} invited ${invitation.email}.` : `${invitation.email} is invited.`}>
      <div className="mb-4 flex items-center gap-3 rounded-xl border bg-card p-4 text-sm">
        <Building2Icon className="size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <p className="truncate font-medium">{where}</p>
          <p className="text-xs text-muted-foreground">The link works until {formatLongDate(invitation.expiresAt)}.</p>
        </div>
      </div>
      <FormError message={accept.error ? getErrorMessage(accept.error) : null} />
      {sameEmail ? (
        <Button className="w-full" disabled={accept.isPending} onClick={() => accept.mutate()}>
          {accept.isPending ? 'Joining…' : 'Accept invitation'}
        </Button>
      ) : user ? (
        <div className="grid gap-3 text-sm">
          <p>
            You’re signed in as <strong>{user.email}</strong>. This invitation is for <strong>{invitation.email}</strong>.
          </p>
          <Button variant="outline" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
            Sign out and continue as {invitation.email}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              forgetInvitation();
              void navigate({ to: '/' });
            }}
          >
            Not now
          </Button>
        </div>
      ) : invitation.hasAccount ? (
        <Button asChild className="w-full">
          <Link to="/sign-in">Sign in as {invitation.email}</Link>
        </Button>
      ) : (
        <Button asChild className="w-full">
          <Link to="/sign-up">Create your account</Link>
        </Button>
      )}
    </AuthLayout>
  );
}
