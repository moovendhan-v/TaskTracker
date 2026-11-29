import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { Mailer, type InvitationEmail } from './mailer.port.js';

/** Production mailer: plain-text email over SMTP (SMTP_URL, e.g. smtps://user:pass@smtp.example.com:465). */
export class SmtpMailer extends Mailer {
  private readonly logger = new Logger(SmtpMailer.name);
  private readonly transport: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    super();
    // Bounded timeouts, so a slow mail server can't hold auth requests open.
    this.transport = createTransport({ url: smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 });
  }

  sendPasswordReset(to: string, url: string): Promise<void> {
    return this.send(to, 'Reset your TaskFlow password', [
      'Someone asked to reset the password for your TaskFlow account.',
      '',
      `Choose a new password here (the link works once, for 30 minutes): ${url}`,
      '',
      "If this wasn't you, ignore this email. Your password stays the same.",
    ]);
  }

  sendEmailVerification(to: string, url: string): Promise<void> {
    return this.send(to, 'Confirm your TaskFlow email', [
      'Confirm this address so teammates can add you to their workspaces:',
      '',
      url,
      '',
      "If you didn't create a TaskFlow account, ignore this email.",
    ]);
  }

  sendInvitation(to: string, invitation: InvitationEmail): Promise<void> {
    const place = invitation.workspaceName ? `${invitation.workspaceName} (${invitation.organizationName})` : invitation.organizationName;
    return this.send(to, `You're invited to ${invitation.organizationName} on TaskFlow`, [
      `${invitation.invitedByName ?? 'Someone'} invited you to join ${place} on TaskFlow.`,
      '',
      `Accept the invitation here (it works once, for ${invitation.expiresInDays} days): ${invitation.url}`,
      '',
      "TaskFlow is invite-only: this link is how you create your account. If you weren't expecting it, ignore this email.",
    ]);
  }

  private async send(to: string, subject: string, lines: string[]): Promise<void> {
    try {
      await this.transport.sendMail({ from: this.from, to, subject, text: lines.join('\n') });
    } catch (error) {
      // Callers answer the same way either way (no account enumeration), so log and carry on.
      this.logger.error(`"${subject}" email could not be sent: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  }
}
