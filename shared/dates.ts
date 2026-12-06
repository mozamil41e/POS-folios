/**
 * Business dates in Asia/Riyadh (R2.4b; CLAUDE.md §8). Saudi Arabia is UTC+3
 * all year (no daylight saving). Timestamps are stored in UTC; a document's
 * date ("today") is the Riyadh calendar day. Never use
 * new Date().toISOString().slice(0, 10) for it: between 00:00 and 03:00 in
 * Riyadh that is still yesterday.
 */
export const RIYADH_UTC_OFFSET_MS = 3 * 60 * 60 * 1000;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The Riyadh calendar date of `date` as YYYY-MM-DD. */
export function riyadhDate(date: Date = new Date()): string {
  return new Date(date.getTime() + RIYADH_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The Riyadh calendar day of a stored value (R4.5): a time stamp
 * (2026-11-29T22:30:00.000Z is 2026-11-30 in Riyadh) or a date already
 * (YYYY-MM-DD, such as a voucher date), which is kept as it is.
 */
export function riyadhDayOf(value: string): string {
  if (ISO_DATE.test(value)) return value;
  const time = Date.parse(value);
  return Number.isNaN(time) ? value.slice(0, 10) : riyadhDate(new Date(time));
}

/**
 * A stored time stamp as Riyadh's date and time, YYYY-MM-DD HH:mm: what a
 * CSV file carries (R6.4), which a spreadsheet reads as a date and sorts,
 * whatever the language of the screen. Anything else is kept as it is.
 */
export function riyadhDateTime(value: string): string {
  const time = Date.parse(value);
  if (Number.isNaN(time)) return value;
  const local = new Date(time + RIYADH_UTC_OFFSET_MS).toISOString();
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`;
}

/** Today in Riyadh as YYYY-MM-DD. */
export const riyadhToday = (): string => riyadhDate(new Date());

/** The Riyadh calendar year of `date`. */
export function riyadhYear(date: Date = new Date()): number {
  return Number(riyadhDate(date).slice(0, 4));
}

/**
 * The UTC moment a Riyadh calendar day starts: 2026-11-29 → 2026-11-28T21:00:00.000Z.
 * For filtering stored UTC time stamps by Riyadh dates (R3.4).
 */
export function riyadhDayStartUtc(isoDate: string): string {
  return new Date(Date.parse(`${isoDate}T00:00:00.000Z`) - RIYADH_UTC_OFFSET_MS).toISOString();
}

/** The UTC moment the Riyadh day after `isoDate` starts: the end (excluded) of that day. */
export function riyadhDayEndUtc(isoDate: string): string {
  return new Date(Date.parse(riyadhDayStartUtc(isoDate)) + 24 * 60 * 60 * 1000).toISOString();
}

/** YYYY-MM-DD and a real calendar day (2026-02-30 and 2026-13-01 are not). */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
