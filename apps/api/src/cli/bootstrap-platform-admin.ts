import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { loadEnv } from '../config/env.schema.js';
import { PASSWORD_MAX, PASSWORD_MIN } from '../core/auth/auth-forms.js';
import { createAuth } from '../core/auth/better-auth.factory.js';
import { ConsoleMailer } from '../core/auth/mailer/console.mailer.js';
import type { Mailer } from '../core/auth/mailer/mailer.port.js';
import { SmtpMailer } from '../core/auth/mailer/smtp.mailer.js';

const CLI_ACTOR = 'system:cli';

/**
 * A5, operator-only: creates the platform admin. Accounts are invite-only, so the first platform
 * admin can't sign up: this creates the account (with a random password nobody knows), makes it
 * SUPER_ADMIN, and emails a "choose your password" link. Needs database credentials, so it can't
 * be reached from the web. An existing account is promoted instead. Usage:
 *   pnpm --filter @taskflow/api admin:bootstrap admin@company.com "Ada Admin"
 * With ADMIN_PASSWORD set (e.g. by scripts/prod.sh), a new account gets that password and no email.
 */
async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase() ?? '';
  const name = process.argv[3]?.trim() || 'Platform admin';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || name.length > 100) {
    console.error('Usage: admin:bootstrap <email> ["Full name"]');
    process.exit(2);
  }
  const chosenPassword = process.env.ADMIN_PASSWORD || undefined;
  if (chosenPassword && (chosenPassword.length < PASSWORD_MIN || chosenPassword.length > PASSWORD_MAX)) {
    console.error(`ADMIN_PASSWORD must be ${PASSWORD_MIN} to ${PASSWORD_MAX} characters`);
    process.exit(2);
  }
  const env = loadEnv();
  const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 2 });
  const mailer: Mailer = env.SMTP_URL && env.MAIL_FROM ? new SmtpMailer(env.SMTP_URL, env.MAIL_FROM) : new ConsoleMailer(env.NODE_ENV === 'development');
  try {
    const existing = await pool.query<{ id: string }>(`SELECT id FROM "user" WHERE lower(email) = $1`, [email]);
    let userId = existing.rows[0]?.id;
    if (!userId) {
      // The operator vouches for this one account; everyone else needs an invitation.
      const auth = createAuth(env, pool, mailer, { openSignUp: true });
      const { user } = await auth.api.signUpEmail({ body: { email, name, password: chosenPassword ?? randomBytes(24).toString('base64url') } });
      userId = user.id;
      await pool.query(`UPDATE "user" SET "emailVerified" = true WHERE id = $1`, [userId]);
      if (chosenPassword) {
        console.log(`Created ${email} with the password from ADMIN_PASSWORD.`);
      } else {
        // They choose their own password from the email (the link works once, for 30 minutes).
        await auth.api.requestPasswordReset({ body: { email, redirectTo: `${(env.CORS_ORIGINS[0] ?? env.BETTER_AUTH_URL).replace(/\/$/, '')}/reset-password` } });
        console.log(`Created ${email}. A link to choose a password was emailed (it works for 30 minutes; ask for another on the sign-in page).`);
      }
    } else if (chosenPassword) {
      console.log(`${email} already exists; its password is unchanged (use "Forgot password" on the sign-in page).`);
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.scope', 'platform', true)`);
      await client.query(`UPDATE "user" SET "platformRole" = 'SUPER_ADMIN', "updatedAt" = now() WHERE id = $1`, [userId]);
      await client.query(`INSERT INTO audit_log (actor_id, action, target_type, target_id, metadata) VALUES ($1, 'admin.user.promote', 'user', $2, $3)`, [
        CLI_ACTOR,
        userId,
        JSON.stringify({ via: 'cli', bootstrap: true }),
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    console.log(`${email} is the platform admin. Sign in, turn on two-step sign-in, then open /admin.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
