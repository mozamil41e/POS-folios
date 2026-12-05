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

/**
 * The period of a report of the reports screen (R6.1b, 2026-12-05): from and
 * to are optional Riyadh business days, both included; without them the
 * report covers every document, as the screen's "all periods". No longest
 * period: the totals are sums in SQL, and the rows stop at REPORT_ROW_LIMIT.
 */
export interface ReportPeriod {
  from?: string;
  to?: string;
}

/**
 * The most rows a report sends (owner's option a, 2026-12-05); its totals
 * still count every document of the period, and row_count says how many rows
 * there are, so the screen can ask for a shorter period.
 */
export const REPORT_ROW_LIMIT = 5000;

export function parseReportPeriod(query: Raw): Parsed<ReportPeriod> {
  const text = (key: 'from' | 'to') => (isMissing(query[key]) || query[key] === '' ? undefined : String(query[key]).trim() || undefined);
  const from = text('from');
  const to = text('to');
  for (const [field, value] of [['from', from], ['to', to]] as const) {
    if (value !== undefined && !isValidIsoDate(value)) {
      return { ok: false, problems: [{ field, reason: 'INVALID_DATE', message: `${field} must be a date (YYYY-MM-DD).` }] };
    }
  }
  if (from && to && to < from) return { ok: false, problems: [{ field: 'to', reason: 'INVALID_DATE', message: 'to must not be before from.' }] };
  return { ok: true, value: { ...(from ? { from } : {}), ...(to ? { to } : {}) } };
}

/** A report's period, and the one product it is about when the report has a product filter (R6.1d). */
export interface ReportQuery extends ReportPeriod {
  productId?: number;
}

export function parseReportQuery(query: Raw): Parsed<ReportQuery> {
  const period = parseReportPeriod(query);
  if (!period.ok) return period;
  const raw = query.product_id;
  if (isMissing(raw) || raw === '' || raw === 'all') return period;
  const productId = Number(raw);
  if (!Number.isInteger(productId) || productId < 1) {
    return { ok: false, problems: [{ field: 'product_id', reason: 'INVALID_NUMBER', message: 'product_id must be a whole number above 0.' }] };
  }
  return { ok: true, value: { ...period.value, productId } };
}
