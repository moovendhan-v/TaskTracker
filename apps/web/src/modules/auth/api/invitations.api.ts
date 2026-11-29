import { AcceptInvitationDocument, InvitationPreviewDocument } from '@taskflow/sdk';
import { graphql } from '@/core/api/graphql-client';

export const invitationsApi = {
  /** Public: what an invitation link is for, before signing in. Null when the link isn't valid. */
  preview: async (token: string) => (await graphql(InvitationPreviewDocument, { token })).invitation,
  accept: async (token: string) => (await graphql(AcceptInvitationDocument, { token })).acceptInvitation,
};

export const invitationPreviewQuery = (token: string) => ({
  queryKey: ['auth', 'invitation', token] as const,
  queryFn: () => invitationsApi.preview(token),
  staleTime: 60_000,
  retry: false,
});
