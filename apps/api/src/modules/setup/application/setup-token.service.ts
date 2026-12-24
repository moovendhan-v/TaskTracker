import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.schema.js';

/**
 * The claim token for first-run setup. A fresh instance is reachable before anyone owns it, so
 * `completeSetup` is gated by a token that is only ever written to the server log, never returned
 * over the API. Reading it needs access to the host (the EC2 system log / `docker logs`), which is
 * the same bar as owning the AWS account, so a stranger who finds the URL can't claim the instance.
 * The token lives only in memory and is revealed once, the first time setup is shown as needed.
 * With several API processes (API_WORKERS), the cluster's primary gives them all the same token
 * (CLUSTER_SETUP_TOKEN), so the one any process logs works on whichever one gets the request.
 */
@Injectable()
export class SetupTokenService {
  private readonly logger = new Logger('Setup');
  private token: string | null;
  private revealed = false;

  constructor(@Optional() @Inject(ENV) env?: Pick<Env, 'CLUSTER_SETUP_TOKEN'>) {
    this.token = env?.CLUSTER_SETUP_TOKEN ?? null;
  }

  /** Generates and logs the token the first time it's needed; a no-op afterwards. */
  reveal(): void {
    if (this.revealed) return;
    this.revealed = true;
    this.token ??= randomBytes(24).toString('base64url');
    // One greppable line: the appliance's setup instructions tell operators to filter the log for this.
    this.logger.warn(`SETUP TOKEN (open /setup and enter it to create the platform admin): ${this.token}`);
  }

  /** Constant-time check; false when no token has been revealed. */
  verify(candidate: string): boolean {
    if (!this.token || typeof candidate !== 'string') return false;
    const expected = Buffer.from(this.token);
    const given = Buffer.from(candidate);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  /** After the admin is created, setup can never run again on this instance. */
  clear(): void {
    this.token = null;
  }
}
