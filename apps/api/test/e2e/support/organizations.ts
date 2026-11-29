import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import { testDatabaseUrls } from './test-env.js';
import { decodeQuotedPrintable, messagesTo } from './mailbox.js';

/**
 * A5 test set-up straight in the database (as the runtime role, in platform scope, committed):
 * accounts are invite-only and only the platform admin creates organizations, so fixtures create
 * what a platform admin or an invitation would. The tests of those flows go through the API.
 */
let pool: pg.Pool | null = null;
function database(): pg.Pool {
  pool ??= new pg.Pool({ connectionString: testDatabaseUrls().runtime, max: 2 });
  return pool;
}

export async function inPlatform<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await database().connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.scope', 'platform', true)`);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

let signUpOrganization: Promise<string> | null = null;
/** Where fixture sign-up invitations come from; nobody accepts them, so nobody joins it. */
function signUpOrganizationId(): Promise<string> {
  signUpOrganization ??= inPlatform(async (client) => {
    // An organization needs a creator: a stand-in account nobody signs in to.
    const creator = `e2e-inviter-${randomBytes(6).toString('hex')}`;
    await client.query(`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, 'E2E inviter', $2, true, now(), now())`, [creator, `${creator}@example.com`]);
    return (await client.query<{ id: string }>(`INSERT INTO organization (id, name, created_by) VALUES (gen_random_uuid(), 'E2E sign-ups', $1) RETURNING id`, [creator])).rows[0]!.id;
  });
  return signUpOrganization;
}

export const hashInvitationToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** An open invitation for this email, as an organization admin would send; returns the link's token. */
export async function invitationFor(email: string, organizationId?: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const organization = organizationId ?? (await signUpOrganizationId());
  await inPlatform((client) =>
    client.query(`INSERT INTO invitation (organization_id, email, token_hash, expires_at) VALUES ($1, lower($2), $3, now() + interval '7 days')`, [organization, email, hashInvitationToken(token)]),
  );
  return token;
}

/** An organization owned by this user, as the platform admin would create (and the owner accept). */
export async function organizationOwnedBy(userId: string, name = 'Fixture org'): Promise<string> {
  return inPlatform(async (client) => {
    const id = (await client.query<{ id: string }>(`INSERT INTO organization (id, name, created_by) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [name, userId])).rows[0]!.id;
    await client.query(`INSERT INTO organization_member (organization_id, user_id, role) VALUES ($1, $2, 'owner')`, [id, userId]);
    return id;
  });
}

/** Makes this account the platform admin (what `admin:bootstrap` does). */
export async function makePlatformAdmin(userId: string): Promise<void> {
  await inPlatform((client) => client.query(`UPDATE "user" SET "platformRole" = 'SUPER_ADMIN' WHERE id = $1`, [userId]));
}

export const INVITATION_SUBJECT = "You're invited to";

/** The token from the `nth` invitation email to this address (1 = the first), waiting for it to arrive. */
export async function invitationTokenFromEmail(email: string, nth = 1, timeoutMs = 10_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const message = messagesTo(email, INVITATION_SUBJECT)[nth - 1];
    const token = message ? /\/invite\/([A-Za-z0-9_-]{20,100})/.exec(decodeQuotedPrintable(message))?.[1] : undefined;
    if (token) return token;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`No invitation email #${nth} to ${email} within ${timeoutMs}ms`);
}
