import type { ReportRange } from '../../../shared/schemas/reports';

export type PeriodKey = 'today' | 'yesterday' | 'week' | 'month';

const DAY_MS = 86_400_000;
const toDate = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (iso: string, days: number) => toIso(new Date(toDate(iso).getTime() + days * DAY_MS));

/**
 * The Riyadh business days of a period, from `today` (Riyadh): the week starts
 * on Sunday, as the Saudi working week; the month on its first day. The period
 * ends today (yesterday ends yesterday).
 */
export function rangeOf(period: PeriodKey, today: string): ReportRange {
  switch (period) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const day = addDays(today, -1);
      return { from: day, to: day };
    }
    case 'week':
      return { from: addDays(today, -toDate(today).getUTCDay()), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}
