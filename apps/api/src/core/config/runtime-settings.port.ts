/**
 * Port for reading platform settings that may change at runtime, so core services (the mailer,
 * the CAPTCHA verifier) can pick up an admin's change without a restart, without depending on the
 * feature module that stores them. The implementation layers the database value over the
 * environment; see modules/platform-settings.
 */
export abstract class RuntimeSettings {
  /** The effective value for a catalog key: the admin-set override, else the environment, else undefined. */
  abstract effective(key: string): Promise<string | undefined>;
}
