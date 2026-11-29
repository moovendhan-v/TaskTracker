import { Injectable } from '@nestjs/common';
import type { HolidayResponse } from '@taskflow/shared-types';
import { TransactionalManager } from '../../../../core/database/transactional-manager.js';
import { HolidayRepository } from '../domain/holiday.repository.js';

const COLUMNS = `id, to_char(day, 'YYYY-MM-DD') AS day, name`;
/** DELETE … RETURNING comes back as [rows, count]; SELECT and INSERT as rows. */
const rowsOf = (result: unknown): HolidayResponse[] => (Array.isArray(result) && Array.isArray(result[0]) ? (result[0] as HolidayResponse[]) : (result as HolidayResponse[]));

/** Bound parameters only; every statement names the organization (row-level security checks it too). */
@Injectable()
export class TypeOrmHolidayRepository extends HolidayRepository {
  constructor(private readonly transactional: TransactionalManager) {
    super();
  }

  async list(organizationId: string, year: number): Promise<HolidayResponse[]> {
    return rowsOf(
      await this.transactional.manager.query(`SELECT ${COLUMNS} FROM holiday WHERE organization_id = $1 AND EXTRACT(YEAR FROM day) = $2 ORDER BY day LIMIT 366`, [organizationId, year]),
    );
  }

  async datesBetween(organizationId: string, from: string, to: string): Promise<string[]> {
    const rows = rowsOf(await this.transactional.manager.query(`SELECT ${COLUMNS} FROM holiday WHERE organization_id = $1 AND day BETWEEN $2 AND $3 LIMIT 366`, [organizationId, from, to]));
    return rows.map((row) => row.day);
  }

  async countInYear(organizationId: string, year: number): Promise<number> {
    const [row] = (await this.transactional.manager.query(`SELECT count(*) AS count FROM holiday WHERE organization_id = $1 AND EXTRACT(YEAR FROM day) = $2`, [organizationId, year])) as { count: string }[];
    return Number(row?.count ?? 0);
  }

  async create(organizationId: string, day: string, name: string): Promise<HolidayResponse | null> {
    const [row] = rowsOf(
      await this.transactional.manager.query(`INSERT INTO holiday (organization_id, day, name) VALUES ($1, $2, $3) ON CONFLICT (organization_id, day) DO NOTHING RETURNING ${COLUMNS}`, [organizationId, day, name]),
    );
    return row ?? null;
  }

  async delete(organizationId: string, holidayId: string): Promise<HolidayResponse | null> {
    const [row] = rowsOf(await this.transactional.manager.query(`DELETE FROM holiday WHERE organization_id = $1 AND id = $2 RETURNING ${COLUMNS}`, [organizationId, holidayId]));
    return row ?? null;
  }
}
