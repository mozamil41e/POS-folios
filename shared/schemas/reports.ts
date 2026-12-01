import { isValidIsoDate, riyadhToday } from '../dates';
import { isMissing, type FieldProblem, type Parsed, type Raw } from './common';

/**
 * The period of a report (R6.1, 2026-12-01): GET /api/v1/reports/sales-summary
 * ?from=&to=. Riyadh business days, both included. Not sent: today, or the
 * one day sent. At most REPORT_MAX_DAYS days, so a summary stays one short
 * query (Hostinger cuts requests at 120 s).
 */
export interface ReportRange {
  from: string;
  to: string;
}

export const REPORT_MAX_DAYS = 366;

const DAY_MS = 86_400_000;
const dayNumber = (isoDate: string) => Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)) - 1, Number(isoDate.slice(8, 10))) / DAY_MS;

/** How many days a period holds, both ends included. */
export const daysIn = (range: ReportRange): number => dayNumber(range.to) - dayNumber(range.from) + 1;

export function parseReportRange(query: Raw, today: string = riyadhToday()): Parsed<ReportRange> {
  const text = (key: 'from' | 'to') => (isMissing(query[key]) || query[key] === '' ? undefined : String(query[key]).trim());
  const sentFrom = text('from');
  const sentTo = text('to');
  const problems: FieldProblem[] = [];
  for (const [field, value] of [['from', sentFrom], ['to', sentTo]] as const) {
    if (value !== undefined && !isValidIsoDate(value)) {
      problems.push({ field, reason: 'INVALID_DATE', message: `${field} must be a date (YYYY-MM-DD).` });
    }
  }
  if (problems.length > 0) return { ok: false, problems };

  const from = sentFrom ?? sentTo ?? today;
  const to = sentTo ?? sentFrom ?? today;
  const range = { from, to };
  if (to < from) return { ok: false, problems: [{ field: 'to', reason: 'INVALID_DATE', message: 'to must not be before from.' }] };
  if (daysIn(range) > REPORT_MAX_DAYS) {
    return { ok: false, problems: [{ field: 'from', reason: 'TOO_LARGE', message: `A period holds at most ${REPORT_MAX_DAYS} days.` }] };
  }
  return { ok: true, value: range };
}
