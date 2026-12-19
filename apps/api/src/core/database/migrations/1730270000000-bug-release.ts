import type { MigrationInterface, QueryRunner } from 'typeorm';

export class BugRelease1730270000000 implements MigrationInterface {
  async up(q: QueryRunner) { await q.query('ALTER TABLE bug_report ADD COLUMN release varchar(80)'); }
  async down(q: QueryRunner) { await q.query('ALTER TABLE bug_report DROP COLUMN release'); }
}
