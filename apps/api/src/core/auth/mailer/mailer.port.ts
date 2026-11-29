/** Sends account emails. Swap adapters without touching auth code. */
export abstract class Mailer {
  abstract sendPasswordReset(to: string, url: string): Promise<void>;
  /** Proves the person owns the address; workspace invites only reach confirmed emails. */
  abstract sendEmailVerification(to: string, url: string): Promise<void>;
  /** A5: an invitation to an organization (and maybe one of its workspaces); the link works once. */
  abstract sendInvitation(to: string, invitation: InvitationEmail): Promise<void>;
}

export interface InvitationEmail {
  organizationName: string;
  workspaceName: string | null;
  invitedByName: string | null;
  url: string;
  expiresInDays: number;
}
