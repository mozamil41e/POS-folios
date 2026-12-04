import { REPORT_ROW_LIMIT, type ReportPeriod } from '../../../../shared/schemas/reports.ts';
import type { ReportList } from '../../../../shared/types.ts';

/**
 * What the reports of the reports screen share (R6.1b/c, 2026-12-05): the
 * period, whose missing ends mean "all periods", and the cap on the rows.
 */
const FIRST_DAY = '1000-01-01';
const LAST_DAY = '9999-12-31';

/** The period's first and last business days; "all periods": every day the columns can hold. */
export const bounds = (period: ReportPeriod) => ({ from: period.from ?? FIRST_DAY, to: period.to ?? LAST_DAY });

/** At most REPORT_ROW_LIMIT rows (owner's option a); the count says how many there are. */
export function capped<T>(rows: T[]): ReportList<T> {
  return { rows: rows.slice(0, REPORT_ROW_LIMIT), row_count: rows.length };
}
