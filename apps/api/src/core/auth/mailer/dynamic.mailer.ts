import { Inject, Injectable } from '@nestjs/common';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.schema.js';
import { RuntimeSettings } from '../../config/runtime-settings.port.js';
import { ConsoleMailer } from './console.mailer.js';
import { Mailer, type InvitationEmail } from './mailer.port.js';
import { SmtpMailer } from './smtp.mailer.js';

/**
 * Chooses the mail adapter from the effective SMTP settings (an admin's platform setting over the
 * environment) each time it sends, so configuring email from the console takes effect on the next
 * email with no restart. The transport is cached and only rebuilt when the settings change. With
 * no SMTP settings it falls back to the console mailer, exactly as the static wiring did.
 */
@Injectable()
export class DynamicMailer extends Mailer {
  private delegate: Mailer | null = null;
  private signature = '';

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly settings: RuntimeSettings,
  ) {
    super();
  }

  async sendPasswordReset(to: string, url: string): Promise<void> {
    return (await this.resolve()).sendPasswordReset(to, url);
  }

  async sendEmailVerification(to: string, url: string): Promise<void> {
    return (await this.resolve()).sendEmailVerification(to, url);
  }

  async sendInvitation(to: string, invitation: InvitationEmail): Promise<void> {
    return (await this.resolve()).sendInvitation(to, invitation);
  }

  private async resolve(): Promise<Mailer> {
    const smtpUrl = await this.settings.effective('SMTP_URL');
    const from = await this.settings.effective('MAIL_FROM');
    const signature = `${smtpUrl ?? ''}|${from ?? ''}`;
    if (!this.delegate || signature !== this.signature) {
      this.delegate = smtpUrl && from ? new SmtpMailer(smtpUrl, from) : new ConsoleMailer(this.env.NODE_ENV === 'development');
      this.signature = signature;
    }
    return this.delegate;
  }
}
