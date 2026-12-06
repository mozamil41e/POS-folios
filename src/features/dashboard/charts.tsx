import { useId, useState, type PointerEvent, type ReactNode } from 'react';
import { SECONDARY_BUTTON } from '../../ui';
import { sharesOf, tickLabel, ticksFor } from './figures';

/**
 * The dashboard's charts (owner, 2026-12-06), drawn with plain HTML so they
 * need no chart library and work on the till's older Chrome: no `translate`
 * utilities (Chrome 104) and no logical corner radii (Chrome 89).
 *
 * Colours: the reference data-viz palette, validated on the app's own
 * surfaces (white; slate-900 in dark mode): blue for a series, orange for a
 * second one, slate for the days around the period chosen. The light orange
 * is under 3:1 on white, so every part it marks is named with its figure
 * beside it, and every chart has its table view.
 */
export const TONES = {
  series: 'bg-[#257de0] dark:bg-[#338ced]',
  second: 'bg-[#f47230] dark:bg-[#e76624]',
  context: 'bg-slate-300 dark:bg-slate-600',
} as const;
export type Tone = keyof typeof TONES;

/** One line of a tooltip: the label, then the value, which leads. */
export type Detail = readonly [label: string, value: string];

/** Hover with a mouse, a touch or the keyboard: which mark shows its tooltip. */
function useActive() {
  const [active, setActive] = useState<number | null>(null);
  const handlers = (index: number) => ({
    onPointerEnter: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') setActive(index);
    },
    onPointerLeave: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') setActive((now) => (now === index ? null : now));
    },
    onFocus: () => setActive(index),
    onBlur: () => setActive((now) => (now === index ? null : now)),
    onClick: () => setActive(index),
  });
  return { active, handlers };
}

/**
 * A mark's tooltip. `align` keeps it inside the chart: from the start side
 * for the first marks, the end side for the last, centred (a zero-width box
 * that the tooltip overflows evenly, no transform) in between.
 */
function Tooltip({ title, details, align }: { title: string; details: readonly Detail[]; align: 'start' | 'center' | 'end' }) {
  const body = (
    <span className="block w-max max-w-56 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 shadow-md px-2.5 py-2 text-start">
      <span className="block text-[11px] text-slate-500 dark:text-slate-400">{title}</span>
      {details.map(([label, value]) => (
        <span key={label} className="flex items-baseline justify-between gap-4 text-xs">
          <span className="text-slate-500 dark:text-slate-400">{label}</span>
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{value}</span>
        </span>
      ))}
    </span>
  );
  const place = { start: 'start-0', end: 'end-0', center: 'left-1/2 w-0 flex justify-center' }[align];
  return (
    <span role="tooltip" className={`absolute bottom-full mb-1 z-20 pointer-events-none ${place}`}>
      {body}
    </span>
  );
}

const alignAt = (index: number, count: number) => (index < count * 0.2 ? 'start' : index >= count * 0.8 ? 'end' : 'center');

/** A key under a chart: a swatch shaped like the mark, and its name. */
export function Legend({ items }: { items: ReadonlyArray<{ tone: Tone; label: string }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`w-2.5 h-2.5 rounded-sm ${TONES[item.tone]}`} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

interface ChartCardProps {
  title: string;
  subtitle?: string;
  legend?: ReactNode;
  /** The chart's figures as a table: its accessible twin. */
  table: ReactNode;
  showTable: string;
  showChart: string;
  /** Held at reduced opacity while a new period loads. */
  dim?: boolean;
  className?: string;
  children: ReactNode;
}

/** A chart in its card: title, the switch to its table, the legend and the chart. */
export function ChartCard({ title, subtitle, legend, table, showTable, showChart, dim = false, className = '', children }: ChartCardProps) {
  const [asTable, setAsTable] = useState(false);
  const titleId = useId();
  return (
    <figure aria-labelledby={titleId} className={`m-0 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <figcaption className="min-w-0">
          <h3 id={titleId} className="text-sm font-bold text-slate-900 dark:text-white">
            {title}
          </h3>
          {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
        </figcaption>
        <button type="button" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)} className={`${SECONDARY_BUTTON} min-h-9 shrink-0`}>
          {asTable ? showChart : showTable}
        </button>
      </div>
      {legend && !asTable && legend}
      <div className={`transition-opacity ${dim ? 'opacity-60' : ''}`}>{asTable ? table : children}</div>
    </figure>
  );
}

export interface ChartColumn {
  key: string;
  value: number;
  /** Under the column, when `showLabel` keeps it. */
  label: string;
  tone: Tone;
  /** The tooltip's title, and the column's name for screen readers. */
  title: string;
  details: readonly Detail[];
}

/**
 * Columns over time, one series, in the reading direction (in Arabic the
 * first day is on the right). Thin columns, rounded at the value end and
 * square at the zero line, a negative value below it; hairline gridlines at
 * round steps; selective labels under the columns.
 */
export function ColumnChart({ columns, showLabel }: { columns: readonly ChartColumn[]; showLabel: (index: number) => boolean }) {
  const { active, handlers } = useActive();
  const values = columns.map((c) => c.value);
  const ticks = ticksFor(Math.min(0, ...values), Math.max(0, ...values));
  const low = ticks[0];
  const high = ticks[ticks.length - 1];
  const span = high - low || 1;
  const at = (value: number) => ((value - low) / span) * 100;
  const zero = at(0);
  const top = Math.max(Math.abs(low), Math.abs(high));
  return (
    <div className="flex gap-2">
      <div aria-hidden="true" className="relative w-11 shrink-0 h-44">
        {ticks.map((tick) => (
          <span key={tick} className="absolute end-0 -mb-1.5 text-[10px] leading-3 tabular-nums text-slate-500 dark:text-slate-400" style={{ bottom: `${at(tick)}%` }}>
            {tickLabel(tick, top)}
          </span>
        ))}
      </div>
      <div className="flex-1 min-w-0">
        <div className="relative h-44">
          {ticks.map((tick) => (
            <div
              key={tick}
              aria-hidden="true"
              className={`absolute inset-x-0 border-t ${tick === 0 ? 'border-slate-400 dark:border-slate-500' : 'border-slate-200 dark:border-slate-800'}`}
              style={{ bottom: `${at(tick)}%` }}
            />
          ))}
          <div className="absolute inset-0 flex">
            {columns.map((column, index) => {
              const height = Math.abs(at(column.value) - zero);
              const up = column.value >= 0;
              const valueEnd = up ? zero + height : zero;
              return (
                <button
                  key={column.key}
                  type="button"
                  aria-label={`${column.title}: ${column.details.map(([label, value]) => `${label} ${value}`).join('، ')}`}
                  className="relative flex-1 min-w-0 h-full rounded-sm focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800"
                  {...handlers(index)}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute inset-x-0 mx-auto w-3/5 max-w-6 ${up ? 'rounded-t' : 'rounded-b'} ${TONES[column.tone]} ${active === index ? 'opacity-80' : ''}`}
                    style={{ bottom: `${up ? zero : zero - height}%`, height: `${height}%` }}
                  />
                  {active === index && (
                    <span className="absolute inset-x-0" style={{ bottom: `${valueEnd}%` }}>
                      <Tooltip title={column.title} details={column.details} align={alignAt(index, columns.length)} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div aria-hidden="true" className="flex mt-1">
          {columns.map((column, index) => (
            <span key={column.key} className="flex-1 min-w-0 text-center text-[10px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {showLabel(index) ? column.label : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export interface RankedRow {
  key: string | number;
  name: string;
  value: number;
  /** At the bar's tip: one number. */
  valueLabel: string;
  details: readonly Detail[];
}

/**
 * Ranked horizontal bars, largest first (the order the rows come in), one
 * hue, the value at each bar's tip. `rtl` rounds the bar's far end.
 */
export function RankedBars({ rows, emptyText, rtl }: { rows: readonly RankedRow[]; emptyText: string; rtl: boolean }) {
  const { active, handlers } = useActive();
  if (rows.length === 0) return <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{emptyText}</p>;
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ol className="space-y-1">
      {rows.map((row, index) => (
        <li key={row.key}>
          <button
            type="button"
            aria-label={`${row.name}: ${row.details.map(([label, value]) => `${label} ${value}`).join('، ')}`}
            className="relative w-full min-h-8 grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] items-center gap-2 text-start rounded-md px-1 focus:outline-none focus-visible:bg-slate-100 dark:focus-visible:bg-slate-800"
            {...handlers(index)}
          >
            <span className="truncate text-xs text-slate-700 dark:text-slate-300">{row.name}</span>
            <span className="flex items-center gap-2 min-w-0">
              <span
                aria-hidden="true"
                className={`h-3 shrink-0 ${rtl ? 'rounded-l' : 'rounded-r'} ${TONES.series} ${active === index ? 'opacity-80' : ''}`}
                style={{ width: `${Math.max((row.value / max) * 80, 1)}%` }}
              />
              <span className="text-xs font-semibold tabular-nums text-slate-900 dark:text-white">{row.valueLabel}</span>
            </span>
            {active === index && <Tooltip title={row.name} details={row.details} align="start" />}
          </button>
        </li>
      ))}
    </ol>
  );
}

export interface SplitPart {
  key: string;
  name: string;
  value: number;
  valueLabel: string;
  tone: Tone;
}

/** A part this wide or wider has room for its share printed on it. */
const PRINTED_SHARE = 12;

/**
 * One whole split into its parts (cash and card): a tall bar, each part's
 * share printed on it where it fits, and a legend giving each part's name
 * and amount. Nothing to split (no payments, or a part below zero after
 * returns) says so instead.
 */
export function SplitBar({ parts, emptyText, shareLabel, amountLabel }: { parts: readonly SplitPart[]; emptyText: string; shareLabel: string; amountLabel: string }) {
  const { active, handlers } = useActive();
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  if (total <= 0 || parts.some((p) => p.value < 0)) return <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">{emptyText}</p>;
  const shares = sharesOf(parts.map((p) => p.value));
  return (
    <div className="space-y-4 pt-2">
      <div className="flex gap-0.5 h-7">
        {parts.map((part, index) =>
          part.value > 0 ? (
            <button
              key={part.key}
              type="button"
              aria-label={`${part.name}: ${part.valueLabel}، ${shareLabel} ${shares[index]}%`}
              className={`relative min-w-0 rounded ${TONES[part.tone]} ${active === index ? 'opacity-80' : ''} focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400`}
              style={{ flexGrow: part.value, flexBasis: 0 }}
              {...handlers(index)}
            >
              {shares[index] >= PRINTED_SHARE && (
                <span aria-hidden="true" className="absolute inset-y-0 start-2 flex items-center text-xs font-semibold tabular-nums text-white">
                  {shares[index]}%
                </span>
              )}
              {active === index && <Tooltip title={part.name} details={[[amountLabel, part.valueLabel], [shareLabel, `${shares[index]}%`]]} align={index === 0 ? 'start' : 'end'} />}
            </button>
          ) : null
        )}
      </div>
      <ul className="space-y-2">
        {parts.map((part, index) => (
          <li key={part.key} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <span aria-hidden="true" className={`w-3 h-3 rounded-sm ${TONES[part.tone]}`} />
              {part.name}
              {shares[index] < PRINTED_SHARE && <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{shares[index]}%</span>}
            </span>
            <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{part.valueLabel}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A short line in a chart's place: loading, or a failure. */
export function ChartNote({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'error' }) {
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`py-8 text-center text-sm ${tone === 'error' ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'}`}>
      {text}
    </p>
  );
}
