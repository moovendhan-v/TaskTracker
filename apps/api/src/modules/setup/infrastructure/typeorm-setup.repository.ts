import { Injectable } from '@nestjs/common';
import { TransactionalManager } from '../../../core/database/transactional-manager.js';
import { SetupRepository } from '../domain/setup.repository.js';

/** Counts platform admins in Better Auth's user table with bound parameters only. */
@Injectable()
export class TypeOrmSetupRepository extends SetupRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  async platformAdminCount(): Promise<number> {
    const rows: { total: string }[] = await this.transactional.manager.query(`SELECT COUNT(*) AS total FROM "user" WHERE "platformRole" = 'SUPER_ADMIN'`);
    return Number(rows[0]?.total ?? 0);
  }
}
