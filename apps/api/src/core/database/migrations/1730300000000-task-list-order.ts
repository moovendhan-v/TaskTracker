import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Default list pages sort by position with an id tie-breaker. The status index
 * cannot supply this order across statuses. Build online so task edits can continue.
 */
export class TaskListOrder1730300000000 implements MigrationInterface {
  name = 'TaskListOrder1730300000000';
  transaction = false;

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY idx_task_list_order
      ON task (workspace_id, list_id, position, id)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX CONCURRENTLY idx_task_list_order');
  }
}
