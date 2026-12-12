import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { ENV } from '../../../config/config.module.js';
import type { Env } from '../../../config/env.schema.js';
import { createAuth } from '../../../core/auth/better-auth.factory.js';
import { Mailer } from '../../../core/auth/mailer/mailer.port.js';
import { PG_POOL } from '../../../core/database/pg-pool.provider.js';
import { DomainError } from '../../../core/domain/domain-error.js';
import { SetupRepository } from '../domain/setup.repository.js';
import { SetupTokenService } from './setup-token.service.js';

export interface CompleteSetupCommand {
  token: string;
  email: string;
  name: string;
  password: string;
}

/** A Postgres advisory-lock key, so two concurrent setup calls can't both create an admin. */
const SETUP_LOCK = 915_712_001;

/**
 * First-run setup (A5): a fresh instance has no accounts and sign-up is invite-only, so the first
 * platform admin can't be created from the normal flow. This creates that one account and makes it
 * SUPER_ADMIN, gated by the claim token and refused the moment any platform admin already exists.
 */
@Injectable()
export class SetupService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly mailer: Mailer,
    private readonly repository: SetupRepository,
    private readonly tokens: SetupTokenService,
  ) {}

  /** Whether the instance still needs its first platform admin. Reveals the claim token when it does. */
  async status(): Promise<{ needed: boolean }> {
    const needed = (await this.repository.platformAdminCount()) === 0;
    if (needed) this.tokens.reveal();
    return { needed };
  }

  /** Creates the first platform admin. Fails closed if the token is wrong or an admin already exists. */
  async complete(command: CompleteSetupCommand): Promise<void> {
    if (!this.tokens.verify(command.token)) throw DomainError.forbidden('That setup token is not valid. Check the server log for the current token.');

    const email = command.email.trim().toLowerCase();
    const name = command.name.trim();
    // The operator vouches for this one account; everyone else needs an invitation.
    const auth = createAuth(this.env, this.pool, this.mailer, { openSignUp: true });

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serialise setup attempts, then re-check: a second caller blocks here and then fails closed.
      await client.query('SELECT pg_advisory_xact_lock($1)', [SETUP_LOCK]);
      const admins = await client.query<{ total: string }>(`SELECT COUNT(*) AS total FROM "user" WHERE "platformRole" = 'SUPER_ADMIN'`);
      if (Number(admins.rows[0]?.total ?? 0) > 0) throw DomainError.conflict('This instance has already been set up.');

      const existing = await client.query<{ id: string }>(`SELECT id FROM "user" WHERE lower(email) = $1`, [email]);
      let userId = existing.rows[0]?.id;
      if (!userId) {
        const { user } = await auth.api.signUpEmail({ body: { email, name, password: command.password } });
        userId = user.id;
      }

      await client.query(`SELECT set_config('app.scope', 'platform', true)`);
      await client.query(`UPDATE "user" SET "platformRole" = 'SUPER_ADMIN', "emailVerified" = true, "updatedAt" = now() WHERE id = $1`, [userId]);
      await client.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.user.promote', 'user', $2, $3)`, [
        'system:setup',
        userId,
        JSON.stringify({ via: 'setup', bootstrap: true }),
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    this.tokens.clear();
  }
}
