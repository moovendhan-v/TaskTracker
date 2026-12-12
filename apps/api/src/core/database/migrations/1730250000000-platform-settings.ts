import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Platform-wide runtime settings, set from the admin console instead of only through the
 * environment (optional config such as SMTP and the CAPTCHA keys). One row per key; secret values
 * are sealed by the application before they're stored, so a database dump never reveals them.
 * Platform scope only — ordinary tenant requests can't see or change it.
 */
export class PlatformSettings1730250000000 implements MigrationInterface {
  name = 'PlatformSettings1730250000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    const q = (sql: string) => queryRunner.query(sql);
    await q(`
      CREATE TABLE platform_setting (
        key text PRIMARY KEY,
        value text NOT NULL,
        updated_by text REFERENCES "user"(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_platform_setting_key CHECK (length(key) BETWEEN 1 AND 100)
      )`);
    await q(`ALTER TABLE platform_setting ENABLE ROW LEVEL SECURITY`);
    await q(`ALTER TABLE platform_setting FORCE ROW LEVEL SECURITY`);
    // Only the platform scope (admin console, operator CLIs) may read or write these.
    await q(`CREATE POLICY platform_setting_all ON platform_setting USING (app_is_platform_scope()) WITH CHECK (app_is_platform_scope())`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS platform_setting`);
  }
}
