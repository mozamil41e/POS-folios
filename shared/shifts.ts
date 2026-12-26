import { riyadhDayEndUtc } from './dates';

/** How long after midnight a shift may go on while the midnight close is off: until 12 noon. */
const FORGOTTEN_AFTER_MS = 12 * 60 * 60 * 1000;

/**
 * Whether an open shift takes no more sales, for the server and the till's bar.
 * With the settings' midnight close on (owner, 2026-12-20) it ends at the
 * midnight of its day (Riyadh). With it off it goes on through the night, until
 * 12 noon of the next day (owner, 2026-12-23, option a): still open then, it was
 * forgotten, and the new day's sales would count on the day it was opened.
 */
export function shiftHasEnded(businessDate: string, midnightClose: boolean, now: Date = new Date()): boolean {
  const midnight = Date.parse(riyadhDayEndUtc(businessDate));
  return now.getTime() >= midnight + (midnightClose ? 0 : FORGOTTEN_AFTER_MS);
}
