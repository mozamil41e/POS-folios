/**
 * The period choice of a list searched by the server (the sales ledger,
 * 2026-12-05; the purchases list, 2026-12-15): Riyadh business days ending
 * today, as the server's from and to. The last 7 days are today and the 6
 * before it; this month starts on its 1st; "all" sends neither.
 */
export type Period = 'all' | 'today' | '7d' | 'month';

export const PERIODS: readonly Period[] = ['all', 'today', '7d', 'month'];

export const isPeriod = (value: string): value is Period => PERIODS.some((p) => p === value);

const DAY_MS = 86_400_000;
const addDays = (isoDate: string, days: number) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

export function periodRange(period: Period, today: string): { from?: string; to?: string } {
  if (period === 'today') return { from: today, to: today };
  if (period === '7d') return { from: addDays(today, -6), to: today };
  if (period === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return {};
}
