import { readFileSync } from 'node:fs';

/**
 * Where secret values come from, chosen by the `SECRETS_DRIVER` environment variable.
 *
 * The goal is that no secret (the database password, `BETTER_AUTH_SECRET`, SMTP and OAuth
 * credentials, …) has to sit in a plaintext environment variable or a committed `.env` on the
 * host, so a read-only adversary — a stolen disk snapshot, another account on the box, the baked
 * appliance image itself — finds nothing usable at rest.
 */
export type SecretsDriver = 'env' | 'file';

export const SECRETS_DRIVERS: readonly SecretsDriver[] = ['env', 'file'];

export interface ResolveSecretsOptions {
  /** Reads a secret file's contents. Injectable so tests don't touch the filesystem. */
  readFile?: (path: string) => string;
}

/**
 * Resolves secret *references* into their values before the env schema is parsed.
 *
 *  - `env` (the default): values are already in the environment — local development and docker
 *    compose work exactly as before. No files are read.
 *  - `file`: for any variable `FOO`, a companion `FOO_FILE` names a file to read the value from.
 *    This is the Docker/Swarm secrets and systemd-credentials convention. Point `FOO_FILE` at a
 *    tmpfs mount (e.g. `/run/secrets/foo`) so the plaintext lives in RAM, never on disk. On an AWS
 *    appliance the first-boot script fetches the per-instance secrets from SSM Parameter Store
 *    (decrypted by KMS, via the instance's IAM role) and writes them there; on-prem they come from
 *    Docker secrets or systemd `LoadCredentialEncrypted=`.
 *
 * Returns a new object; `source` is never mutated. A `FOO_FILE` reference wins over an inline
 * `FOO` and the `FOO_FILE` key itself is dropped, so the resolved value is all that reaches the
 * schema.
 */
export function resolveSecrets(source: NodeJS.ProcessEnv, options: ResolveSecretsOptions = {}): NodeJS.ProcessEnv {
  const driver = driverOf(source.SECRETS_DRIVER);
  if (driver === 'env') return source;

  const read = options.readFile ?? defaultReadFile;
  const resolved: NodeJS.ProcessEnv = { ...source };
  for (const key of Object.keys(source)) {
    const target = /^(.+)_FILE$/.exec(key)?.[1];
    const path = source[key];
    if (!target || !path) continue;
    // Strip a single trailing newline, which `echo`/editors add but the secret value doesn't include.
    resolved[target] = readSecret(read, path).replace(/\r?\n$/, '');
    delete resolved[key];
  }
  return resolved;
}

function driverOf(value: string | undefined): SecretsDriver {
  if (value === undefined || value === '') return 'env';
  if ((SECRETS_DRIVERS as readonly string[]).includes(value)) return value as SecretsDriver;
  throw new Error(`Invalid SECRETS_DRIVER "${value}": expected one of ${SECRETS_DRIVERS.join(', ')}`);
}

/** Fail closed: a secret that can't be read must stop startup, never fall back to an empty value. */
function readSecret(read: (path: string) => string, path: string): string {
  try {
    return read(path);
  } catch (cause) {
    throw new Error(`Could not read secret file "${path}" referenced by a *_FILE variable`, { cause });
  }
}

function defaultReadFile(path: string): string {
  return readFileSync(path, 'utf8');
}
