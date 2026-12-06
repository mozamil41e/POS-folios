import { roundMoney } from '../../../shared/money';
import type { ReportRange } from '../../../shared/schemas/reports';
import type { SalesSummary } from '../../../shared/types';
import type { PeriodKey } from './periods';

/**
 * The dashboard's own arithmetic (owner, 2026-12-06): which periods it asks
 * the server for, and how its figures are laid out. Pure: the amounts
 * themselves all come from the server's sales summary.
 */

/** A period of the filter row: one of the presets, or dates typed in. */
export type Choice = PeriodKey | 'custom';

const DAY_MS = 86_400_000;
const timeOf = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoOf = (time: number) => new Date(time).toISOString().slice(0, 10);
export const addDays = (iso: string, days: number): string => isoOf(timeOf(iso) + days * DAY_MS);
const lengthOf = (range: ReportRange) => Math.round((timeOf(range.to) - timeOf(range.from)) / DAY_MS) + 1;

/** How many days the daily chart shows. */
export const TREND_DAYS = 30;

/**
 * The period the figures are compared with (owner's option 3a): today with
 * yesterday; a week or a month so far with the same days of the week or month
 * before (the shorter month's last day when it has fewer); any other period
 * with as many days just before it.
 */
export function previousOf(choice: Choice, range: ReportRange): ReportRange {
  if (choice === 'week') return { from: addDays(range.from, -7), to: addDays(range.to, -7) };
  if (choice === 'month') {
    const year = Number(range.from.slice(0, 4));
    const month = Number(range.from.slice(5, 7)); // 1-12; Date.UTC's months are 0-11
    const lastDay = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();
    const day = Math.min(Number(range.to.slice(8, 10)), lastDay);
    return { from: isoOf(Date.UTC(year, month - 2, 1)), to: isoOf(Date.UTC(year, month - 2, day)) };
  }
  const days = lengthOf(range);
  return { from: addDays(range.from, -days), to: addDays(range.from, -1) };
}

/** The days of the daily chart: the 30 that end on the period's last day. */
export const trendOf = (range: ReportRange): ReportRange => ({ from: addDays(range.to, 1 - TREND_DAYS), to: range.to });

export type DayFigures = SalesSummary['days'][number];
export type HourFigures = SalesSummary['hours'][number];

/** Every day of a range, oldest first; a day without documents is zeros. */
export function everyDay(days: readonly DayFigures[], range: ReportRange): DayFigures[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out: DayFigures[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) {
    out.push(byDate.get(day) ?? { date: day, invoices: 0, sales: 0, returns: 0, net: 0 });
  }
  return out;
}

/** The 24 hours of the day, midnight first; an hour without a sale is zeros. */
export function everyHour(hours: readonly HourFigures[]): HourFigures[] {
  const byHour = new Map(hours.map((h) => [h.hour, h]));
  return Array.from({ length: 24 }, (_, hour) => byHour.get(hour) ?? { hour, invoices: 0, sales: 0 });
}

/**
 * The change from `before` to `now` in whole percent; null when the period
 * before has nothing to compare with (a change from zero is no percentage).
 */
export function changeOf(now: number, before: number): number | null {
  if (before === 0) return null;
  return Math.round(((now - before) / Math.abs(before)) * 100);
}

/** What a sale brought on average, VAT included; 0 without sales. */
export const averageSale = (summary: SalesSummary): number =>
  summary.sales.count > 0 ? roundMoney(summary.sales.total / summary.sales.count) : 0;

/**
 * Each part's whole percent of the total, adding up to exactly 100 (the
 * largest remainders get the leftover points). Parts must not be negative.
 */
export function sharesOf(values: readonly number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const shares = exact.map(Math.floor);
  let left = 100 - shares.reduce((a, b) => a + b, 0);
  const order = exact.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left === 0) break;
    shares[i] += 1;
    left -= 1;
  }
  return shares;
}

/** Round steps for a value axis from `min` to `max`, zero always on it. */
export function ticksFor(min: number, max: number): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0];
  const rough = (high - low) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * magnitude).find((s) => s >= rough) ?? 10 * magnitude;
  const ticks: number[] = [];
  for (let tick = Math.floor(low / step) * step; tick <= Math.ceil(high / step) * step + step / 2; tick += step) {
    ticks.push(Math.round(tick * 100) / 100);
  }
  return ticks;
}

/** An axis tick, one style per axis: in full under 10,000, else compact (12K, 1.5M). */
export function tickLabel(value: number, axisTop: number): string {
  const top = Math.abs(axisTop);
  if (top < 10_000) return value.toLocaleString('en-US');
  if (top < 1_000_000) return `${Number((value / 1_000).toFixed(1))}K`;
  return `${Number((value / 1_000_000).toFixed(1))}M`;
}

/** A day on the chart's axis: day/month. */
export const dayLabel = (iso: string): string => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;

/** An hour on the chart's axis: 00:00 to 23:00. */
export const hourLabel = (hour: number): string => `${String(hour % 24).padStart(2, '0')}:00`;
