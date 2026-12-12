/**
 * The allowlist of settings an admin may change from the console. Only these keys can be written
 * or read through the platform-settings API, so the store can never be used to set arbitrary
 * environment values (no mass assignment). Each maps to an env variable of the same name, which
 * stays the fallback when the key isn't set in the database.
 */
export type SettingGroup = 'email' | 'captcha';

export interface SettingDef {
  key: string;
  group: SettingGroup;
  label: string;
  description: string;
  /** Secret values are sealed before storage and never returned over the API. */
  secret: boolean;
}

export const SETTINGS_CATALOG: readonly SettingDef[] = [
  { key: 'SMTP_URL', group: 'email', label: 'SMTP URL', description: 'Outgoing mail server, e.g. smtps://user:pass@smtp.example.com:465', secret: true },
  { key: 'MAIL_FROM', group: 'email', label: 'Sender address', description: 'e.g. "TaskFlow <no-reply@example.com>"', secret: false },
  { key: 'TURNSTILE_SECRET_KEY', group: 'captcha', label: 'Turnstile secret key', description: 'Cloudflare Turnstile secret, checked on the server.', secret: true },
  { key: 'TURNSTILE_SITE_KEY', group: 'captcha', label: 'Turnstile site key', description: 'Cloudflare Turnstile public site key, rendered in the widget.', secret: false },
];

const BY_KEY = new Map(SETTINGS_CATALOG.map((def) => [def.key, def]));

export function settingDef(key: string): SettingDef | undefined {
  return BY_KEY.get(key);
}
