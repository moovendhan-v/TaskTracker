import { z } from 'zod';
import { readGithubAppPrivateKey } from '../core/github-app/github-app-credentials.js';
import { resolveSecrets } from './secrets/secret-source.js';

const csv = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

export function isLoopback(host: string): boolean {
  return host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host);
}

/** An optional setting where an empty value (as in .env.example) means unset. */
function optionalString<T extends z.ZodType<string>>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(0),
  /** Interface the metrics listener binds to. Anything but loopback needs METRICS_TOKEN. */
  METRICS_HOST: z.string().min(1).default('127.0.0.1'),
  /** Bearer token Prometheus sends when the listener is reachable from other containers. */
  METRICS_TOKEN: optionalString(z.string().min(32, 'METRICS_TOKEN must be at least 32 characters')),
  PORT: z.coerce.number().int().positive().default(3000),
  /**
   * API processes on this host, sharing PORT (Node cluster): a number, or `auto` for one per CPU core
   * (at most 8). Each process has its own database pools (DATABASE_POOL_MAX + 5), so keep the total
   * below Postgres' max_connections. More than one needs REDIS_URL, so processes share cache and limits.
   */
  API_WORKERS: z.union([z.literal('auto'), z.coerce.number().int().min(1).max(64)]).default(1),
  /** Set by the cluster's primary process for its workers (one first-run setup token for all). Never set it yourself. */
  CLUSTER_SETUP_TOKEN: optionalString(z.string().min(32)),
  /** GraphQL operations a user (or, signed out, an IP) may send per minute. Raise only for load tests. */
  /** Connections in the API's database pool. Keep the sum over all API processes below Postgres' max_connections. */
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(200).default(10),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).max(100_000).default(120),
  /**
   * Where secret values come from (resolved before this schema parses, see secrets/secret-source.ts):
   * `env` (the default; local dev and docker compose) or `file` (each secret `FOO` read from a
   * companion `FOO_FILE` on a tmpfs mount, so no secret sits in plaintext on disk).
   */
  SECRETS_DRIVER: z.enum(['env', 'file']).default('env'),
  /** Runtime role: data access only, subject to row-level security. */
  DATABASE_URL: z.string().url(),
  /** Owner role used by `migration:run` for DDL. Falls back to DATABASE_URL for single-role local setups. */
  MIGRATION_DATABASE_URL: z.string().url().optional(),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  BETTER_AUTH_SECRET: z.string().min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
  BETTER_AUTH_URL: z.string().url(),
  CORS_ORIGINS: csv,
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // An empty value (as in .env.example) means unset.
  TURNSTILE_SECRET_KEY: optionalString(z.string().trim().min(1)),
  /** The public Turnstile site key, handed to the embeddable feedback widget and the feedback portal (E6.3). */
  TURNSTILE_SITE_KEY: optionalString(z.string().trim().min(1).max(100)),
  /** "Sign in with GitHub" (A4): a GitHub OAuth app's client id and secret; both or neither. */
  GITHUB_CLIENT_ID: optionalString(z.string().trim().min(1).max(100)),
  GITHUB_CLIENT_SECRET: optionalString(z.string().trim().min(1).max(200)),
  /**
   * Two-way GitHub sync (E2): a GitHub App. Its numeric App ID, its slug (the name in
   * github.com/apps/<slug>), its OAuth client id and private key (base64 of the .pem, or the
   * PEM itself): all four, or none (sync off). The client secret is optional: it's needed only
   * to confirm who installs the app from TaskFlow.
   */
  GITHUB_APP_ID: optionalString(z.string().trim().regex(/^\d{1,12}$/, 'GITHUB_APP_ID is the numeric App ID')),
  GITHUB_APP_SLUG: optionalString(z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,99}$/, 'GITHUB_APP_SLUG is the app name in github.com/apps/<slug>')),
  GITHUB_APP_CLIENT_ID: optionalString(z.string().trim().min(1).max(100)),
  GITHUB_APP_CLIENT_SECRET: optionalString(z.string().trim().min(1).max(200)),
  GITHUB_APP_PRIVATE_KEY: optionalString(
    z
      .string()
      .min(1)
      .max(20_000)
      .refine((value) => {
        try {
          readGithubAppPrivateKey(value);
          return true;
        } catch {
          return false;
        }
      }, 'GITHUB_APP_PRIVATE_KEY must be the private key GitHub generated (base64 of the .pem file, or the PEM itself)'),
  ),
  /** GitHub's API. Only changed for GitHub Enterprise Server or tests. */
  GITHUB_API_URL: z
    .string()
    .url()
    .default('https://api.github.com')
    .refine((url) => /^https?:\/\//.test(url), 'GITHUB_API_URL must start with https://'),
  /** Where GitHub's sign-in (OAuth) lives. Only changed for GitHub Enterprise Server or tests. */
  GITHUB_OAUTH_URL: z
    .string()
    .url()
    .default('https://github.com')
    .refine((url) => /^https?:\/\//.test(url), 'GITHUB_OAUTH_URL must start with https://'),
  /** How often the GitHub App poller asks GitHub for changes, in seconds (0 turns it off). */
  GITHUB_SYNC_POLL_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /** Signs the app's webhooks. Optional: without it (webhook off) TaskFlow checks GitHub on a timer instead. */
  GITHUB_APP_WEBHOOK_SECRET: optionalString(z.string().trim().min(16, 'GITHUB_APP_WEBHOOK_SECRET must be at least 16 characters').max(200)),
  /**
   * Calls (D2): a LiveKit server. The URL browsers connect to (wss://… in production), and the
   * API key and secret that sign join tokens and webhooks. All three, or none (calls off).
   */
  LIVEKIT_URL: optionalString(z.string().url().refine((url) => /^wss?:\/\//.test(url), 'LIVEKIT_URL must start with ws:// or wss://')),
  LIVEKIT_API_KEY: optionalString(z.string().trim().min(3).max(200)),
  LIVEKIT_API_SECRET: optionalString(z.string().trim().min(32).max(500)),
  /** How the API reaches LiveKit's HTTP API, when that differs from LIVEKIT_URL (e.g. http://livekit:7880 in Docker). */
  LIVEKIT_SERVER_URL: optionalString(z.string().url().refine((url) => /^https?:\/\//.test(url), 'LIVEKIT_SERVER_URL must start with http:// or https://')),
  /**
   * SSO (A4): origins of the OIDC identity providers organizations may use, comma-separated
   * (e.g. https://acme.okta.com). Better Auth only fetches discovery documents from these.
   */
  SSO_TRUSTED_ISSUERS: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((item) => item.trim()).filter(Boolean))
    .pipe(z.array(z.string().url().refine((url) => new URL(url).origin === url.replace(/\/$/, ''), 'SSO_TRUSTED_ISSUERS lists origins only (scheme, host, port)')).max(50)),
  /** How often ended and abandoned calls are cleaned up, in seconds (0 turns it off). */
  CALL_SWEEP_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /** Outgoing mail for password resets, e.g. smtps://user:pass@smtp.example.com:465 */
  SMTP_URL: optionalString(z.string().url().refine((url) => /^smtps?:\/\//.test(url), 'SMTP_URL must start with smtp:// or smtps://')),
  /** Sender address, e.g. "TaskFlow <no-reply@example.com>" */
  MAIL_FROM: optionalString(z.string().trim().min(3).max(200)),
  /** Shared cache, e.g. redis://:password@redis:6379/0. Without it each instance caches in memory. */
  REDIS_URL: optionalString(z.string().url().refine((url) => /^rediss?:\/\//.test(url), 'REDIS_URL must start with redis:// or rediss://')),
  /** Where uploads go: `local` (disk, one instance only) or `s3` (AWS S3, Cloudflare R2, MinIO). */
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  /**
   * Malware scanning of uploads: `clamav` (CLAMAV_HOST / CLAMAV_PORT, a clamd server), `mock`
   * (development and tests: flags only the EICAR test file) or `none`. Production must choose
   * clamav or none; the mock isn't allowed there.
   */
  FILE_SCANNER: z.enum(['clamav', 'mock', 'none']).default('mock'),
  CLAMAV_HOST: optionalString(z.string().trim().min(1).max(253)),
  CLAMAV_PORT: z.coerce.number().int().min(1).max(65_535).default(3310),
  /** For `local`: a directory the API can write to. */
  STORAGE_LOCAL_DIR: z.string().min(1).default('.data/uploads'),
  /** How often the automation scheduler wakes (waits, due soon, overdue). 0 turns it off in this process. */
  AUTOMATION_TICK_SECONDS: z.coerce.number().int().min(0).max(3600).default(60),
  /** How often the chat retention sweep runs; 0 turns it off. */
  CHAT_RETENTION_SWEEP_SECONDS: z.coerce.number().int().min(0).max(86_400).default(3600),
  /** Hosts the automation webhook action may call, comma-separated ("hooks.example.com,*.acme.dev"). Empty turns the action off. */
  AUTOMATION_WEBHOOK_HOSTS: optionalString(z.string().trim().max(2000)),
  /** Tests only: let webhooks call http:// and private addresses (a local receiver). Refused in production. */
  AUTOMATION_WEBHOOK_INSECURE_FOR_TESTS: z.preprocess((value) => value === 'true' || value === '1' || value === true, z.boolean()).default(false),
  /** For `s3`. The bucket must be private; the API streams files in and out. */
  S3_BUCKET: optionalString(z.string().trim().min(3).max(63)),
  S3_REGION: z.string().trim().min(1).default('us-east-1'),
  /** For S3-compatible services, e.g. http://minio:9000 or https://<account>.r2.cloudflarestorage.com */
  S3_ENDPOINT: optionalString(z.string().url()),
  S3_FORCE_PATH_STYLE: z.preprocess((value) => value === 'true' || value === '1' || value === true, z.boolean()).default(false),
  /** Leave both unset to use the AWS default credential chain (e.g. an instance role). */
  S3_ACCESS_KEY_ID: optionalString(z.string().trim().min(1)),
  S3_SECRET_ACCESS_KEY: optionalString(z.string().trim().min(1)),
  /**
   * AI (E5): comma-separated provider ids; each id has AI_<ID>_BASE_URL, AI_<ID>_API_KEY and
   * AI_<ID>_MODELS (read by core/ai/ai-providers.config.ts). Empty turns AI off.
   */
  AI_PROVIDERS: optionalString(z.string().trim().max(200)),
  /**
   * Where TaskFlow reads md2slides' community templates, contributors, snippets and syntax guide
   * (raw files of the md2slides repository). Empty uses only the bundled snapshot.
   */
  MD2SLIDES_SOURCE_URL: z.preprocess((value) => (value === undefined ? 'https://raw.githubusercontent.com/moovendhan-v/Md2Magic/main/apps/md2slides' : value === '' ? undefined : value), z.string().url().refine((url) => url.startsWith('https://') || url.startsWith('http://localhost') || url.startsWith('http://127.0.0.1'), 'MD2SLIDES_SOURCE_URL must use https://').optional()),
  /** Platform admins need two-step sign-in for the admin console. Defaults on in production. */
  PLATFORM_ADMIN_REQUIRE_TWO_STEP: z.enum(['true', 'false']).optional().transform((value) => (value === undefined ? undefined : value === 'true')),
  /**
   * A5: who can create an account. `invite` (the default, and the only choice in production): only an
   * email an organization (or the platform admin) invited. `open`: anyone, and new people start their
   * own organization (local development and demos).
   */
  SIGN_UP_MODE: z.enum(['invite', 'open']).default('invite'),
  /** How long one AI request may take. */
  AI_TIMEOUT_SECONDS: z.coerce.number().int().min(5).max(120).default(30),
  /** Each person's AI budget per workspace and day (input + output tokens). */
  AI_DAILY_TOKENS_PER_USER: z.coerce.number().int().min(1000).max(10_000_000).default(200_000),
})
  .refine((env) => [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET].every((value) => value === undefined) || [env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET].every((value) => value !== undefined), {
    path: ['LIVEKIT_API_SECRET'],
    message: 'Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET for calls, or none of them',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.SSO_TRUSTED_ISSUERS.every((origin) => origin.startsWith('https://')), {
    path: ['SSO_TRUSTED_ISSUERS'],
    message: 'SSO_TRUSTED_ISSUERS must use https:// in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.LIVEKIT_URL === undefined || env.LIVEKIT_URL.startsWith('wss://'), {
    path: ['LIVEKIT_URL'],
    message: 'LIVEKIT_URL must use wss:// in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.SIGN_UP_MODE === 'invite', {
    path: ['SIGN_UP_MODE'],
    message: 'SIGN_UP_MODE must be invite in production: accounts are created from invitations only',
  })
  .refine((env) => (env.GITHUB_CLIENT_ID === undefined) === (env.GITHUB_CLIENT_SECRET === undefined), {
    path: ['GITHUB_CLIENT_SECRET'],
    message: 'Set both GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET for GitHub sign-in, or neither',
  })
  .refine(
    (env) => {
      const set = [env.GITHUB_APP_ID, env.GITHUB_APP_SLUG, env.GITHUB_APP_CLIENT_ID, env.GITHUB_APP_PRIVATE_KEY].filter((value) => value !== undefined).length;
      return set === 0 || set === 4;
    },
    {
      path: ['GITHUB_APP_ID'],
      message: 'Set all of GITHUB_APP_ID, GITHUB_APP_SLUG, GITHUB_APP_CLIENT_ID and GITHUB_APP_PRIVATE_KEY for GitHub sync, or none',
    },
  )
  .refine((env) => env.GITHUB_APP_CLIENT_SECRET === undefined || env.GITHUB_APP_ID !== undefined, {
    path: ['GITHUB_APP_CLIENT_SECRET'],
    message: 'GITHUB_APP_CLIENT_SECRET needs the GitHub App settings (GITHUB_APP_ID and the rest)',
  })
  .refine((env) => env.NODE_ENV !== 'production' || (env.GITHUB_API_URL.startsWith('https://') && env.GITHUB_OAUTH_URL.startsWith('https://')), {
    path: ['GITHUB_API_URL'],
    message: 'GITHUB_API_URL and GITHUB_OAUTH_URL must use https:// in production',
  })
  .refine((env) => env.GITHUB_APP_WEBHOOK_SECRET === undefined || env.GITHUB_APP_ID !== undefined, {
    path: ['GITHUB_APP_WEBHOOK_SECRET'],
    message: 'GITHUB_APP_WEBHOOK_SECRET needs the GitHub App settings (GITHUB_APP_ID and the rest)',
  })
  // Public forms need a CAPTCHA in production (AGENTS.md rule 11), so a missing secret fails startup.
  .refine((env) => env.NODE_ENV !== 'production' || env.TURNSTILE_SECRET_KEY !== undefined, {
    path: ['TURNSTILE_SECRET_KEY'],
    message: 'TURNSTILE_SECRET_KEY is required when NODE_ENV=production',
  })
  // Without mail, password reset silently does nothing, so production needs it configured.
  .refine((env) => env.NODE_ENV !== 'production' || (env.SMTP_URL !== undefined && env.MAIL_FROM !== undefined), {
    path: ['SMTP_URL'],
    message: 'SMTP_URL and MAIL_FROM are required when NODE_ENV=production',
  })
  // Several API instances must share one cache, or one instance keeps serving what another changed.
  .refine((env) => env.STORAGE_DRIVER !== 's3' || env.S3_BUCKET !== undefined, {
    path: ['S3_BUCKET'],
    message: 'S3_BUCKET is required when STORAGE_DRIVER=s3',
  })
  // Uploads on one instance's disk would be missing on the others, so production stores them in a bucket.
  .refine((env) => env.NODE_ENV !== 'production' || env.STORAGE_DRIVER === 's3', {
    path: ['STORAGE_DRIVER'],
    message: 'STORAGE_DRIVER=s3 is required when NODE_ENV=production',
  })
  .refine((env) => env.NODE_ENV === 'test' || !env.AUTOMATION_WEBHOOK_INSECURE_FOR_TESTS, {
    path: ['AUTOMATION_WEBHOOK_INSECURE_FOR_TESTS'],
    message: 'AUTOMATION_WEBHOOK_INSECURE_FOR_TESTS is only allowed when NODE_ENV=test',
  })
  .refine((env) => env.FILE_SCANNER !== 'clamav' || env.CLAMAV_HOST !== undefined, {
    path: ['CLAMAV_HOST'],
    message: 'CLAMAV_HOST is required when FILE_SCANNER=clamav',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.FILE_SCANNER !== 'mock', {
    path: ['FILE_SCANNER'],
    message: 'FILE_SCANNER must be clamav (recommended) or none in production; the mock only flags a test file',
  })
  // A listener other containers can reach must not serve metrics to anyone on that network.
  .refine((env) => !env.METRICS_PORT || isLoopback(env.METRICS_HOST) || env.METRICS_TOKEN !== undefined, {
    path: ['METRICS_TOKEN'],
    message: 'METRICS_TOKEN is required when METRICS_HOST is not a loopback address',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.REDIS_URL !== undefined, {
    path: ['REDIS_URL'],
    message: 'REDIS_URL is required when NODE_ENV=production',
  })
  // Processes caching and rate limiting in their own memory would serve each other's stale data.
  .refine((env) => env.API_WORKERS === 1 || env.REDIS_URL !== undefined, {
    path: ['API_WORKERS'],
    message: 'API_WORKERS above 1 needs REDIS_URL, so the processes share one cache and rate limits',
  });

export type Env = Omit<z.infer<typeof envSchema>, 'PLATFORM_ADMIN_REQUIRE_TWO_STEP'> & { PLATFORM_ADMIN_REQUIRE_TWO_STEP: boolean };

/** Parses process.env once at startup and fails fast on missing or invalid values. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  // Resolve any *_FILE secret references first (SECRETS_DRIVER=file), so the schema sees real values.
  const result = envSchema.safeParse(resolveSecrets(source));
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment configuration:\n${issues.join('\n')}`);
  }
  // Secure default: on in production unless explicitly turned off.
  return { ...result.data, PLATFORM_ADMIN_REQUIRE_TWO_STEP: result.data.PLATFORM_ADMIN_REQUIRE_TWO_STEP ?? result.data.NODE_ENV === 'production' };
}
