import type { HolidayResponse } from '@taskflow/shared-types';

/** A5: the organization's holiday calendar. Leave doesn't count these days. */
export abstract class HolidayRepository {
  /** The year's holidays, by date. */
  abstract list(organizationId: string, year: number): Promise<HolidayResponse[]>;
  /** The holiday dates (yyyy-mm-dd) from `from` to `to`, both included. */
  abstract datesBetween(organizationId: string, from: string, to: string): Promise<string[]>;
  abstract countInYear(organizationId: string, year: number): Promise<number>;
  /** Null when the organization already has a holiday that day. */
  abstract create(organizationId: string, day: string, name: string): Promise<HolidayResponse | null>;
  abstract delete(organizationId: string, holidayId: string): Promise<HolidayResponse | null>;
}
