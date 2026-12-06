import { useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Minus, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { riyadhToday } from '../../../shared/dates';
import type { ReportRange } from '../../../shared/schemas/reports';
import type { SalesSummary } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { FIELD_CLASS, FormField, SECONDARY_BUTTON } from '../../ui';
import { PaymentsTable, HoursCard, TopItemsCard, TrendCard } from './cards';
import { ChartCard, ChartNote, SplitBar } from './charts';
import { averageSale, changeOf, previousOf, trendOf, type Choice } from './figures';
import { Details } from './SummaryDetails';
import { useDashboardWords } from './messages';
import { rangeOf } from './periods';

const CHOICES: readonly Choice[] = ['today', 'yesterday', 'week', 'month', 'custom'];

const choiceClass = (on: boolean) =>
  `min-h-10 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
    on
      ? 'bg-emerald-700 text-white border-emerald-700'
      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200'
  }`;

/** Whether a figure going up is good news (sales), bad news (returns), or neither (VAT). */
type Better = 'up' | 'down' | 'neither';

/** The change against the period before: arrow, signed percent and what it is against. */
function Delta({ change, better, against, none }: { change: number | null; better: Better; against: string; none: string }) {
  if (change === null) return <p className="text-[11px] text-slate-500 dark:text-slate-400">{none}</p>;
  const Icon = change > 0 ? TrendingUp : change < 0 ? TrendingDown : Minus;
  const good = better === 'neither' || change === 0 ? null : change > 0 === (better === 'up');
  const tone = good === null ? 'text-slate-600 dark:text-slate-300' : good ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400';
  return (
    <p className={`flex flex-wrap items-center gap-x-1 text-xs font-semibold ${tone}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <bdi dir="ltr">{`${change > 0 ? '+' : ''}${change}%`}</bdi>
      <span className="font-normal text-slate-500 dark:text-slate-400">{against}</span>
    </p>
  );
}

interface Tile {
  label: string;
  value: string;
  sub: string;
  now: number;
  before: number | undefined;
  better: Better;
}

/** A headline figure: its label, its value, and how it moved since the period before. */
function StatTile({ tile, against, none }: { tile: Tile; against: string; none: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1 min-w-0">
      <div className="text-xs text-slate-500 dark:text-slate-400">{tile.label}</div>
      <div className="text-2xl font-bold text-slate-900 dark:text-white truncate">{tile.value}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{tile.sub}</div>
      {tile.before !== undefined && <Delta change={changeOf(tile.now, tile.before)} better={tile.better} against={against} none={none} />}
    </div>
  );
}

interface DashboardViewProps {
  pageSize: number;
  /** GET /api/v1/reports/sales-summary; null after a failure (already reported). */
  onLoad: (range: ReportRange) => Promise<SalesSummary | null>;
}

/**
 * The dashboard (owner, 2026-12-06): the first screen of everyone who may read
 * the reports. The sales summary computed by the server (R6.1, moved here
 * from the reports screen), its figures against the period before (owner's
 * option 3a), the net sales of the 30 days ending with the period, the sales
 * by hour (option 2a), cash against card, and the best sellers. One filter row
 * scopes everything below it. Three reads of the same summary: the period,
 * the one before it, and the 30 days; each holds its last figures, faded,
 * while the next period loads.
 */
export function DashboardView({ pageSize, onLoad }: DashboardViewProps) {
  const t = useDashboardWords();
  const lang = useLang();
  const today = riyadhToday();
  const [choice, setChoice] = useState<Choice>('today');
  const [custom, setCustom] = useState<ReportRange>(() => ({ from: today, to: today }));
  const range = choice === 'custom' ? custom : rangeOf(choice, today);
  const valid = Boolean(range.from && range.to && range.from <= range.to);
  const previousRange = previousOf(choice, range);
  const trendRange = trendOf(range);

  const read = (r: ReportRange) => ({
    queryKey: ['sales-summary', r.from, r.to],
    queryFn: () => onLoad(r),
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const summary = useQuery(read(range));
  const previous = useQuery(read(previousRange));
  const trend = useQuery(read(trendRange));
  const refresh = () => void Promise.all([summary.refetch(), previous.refetch(), trend.refetch()]);

  const money = (value: number) => formatMoney(value, lang);
  const label: Record<Choice, string> = { today: t.today, yesterday: t.yesterday, week: t.thisWeek, month: t.thisMonth, custom: t.custom };
  const against: Record<Choice, string> = { today: t.vsYesterday, yesterday: t.vsDayBefore, week: t.vsLastWeek, month: t.vsLastMonth, custom: t.vsPrevious };

  let body: ReactNode;
  const data = summary.data ?? null;
  if (!valid) {
    body = null;
  } else if (summary.isPending) {
    body = <ChartNote text={t.loading} />;
  } else if (!data) {
    body = (
      <div className="py-6 text-center space-y-3">
        <p className="text-sm font-semibold text-red-600 dark:text-red-400">{t.loadFailed}</p>
        <button type="button" onClick={() => void summary.refetch()} className={SECONDARY_BUTTON}>
          {t.retry}
        </button>
      </div>
    );
  } else {
    const before = previous.data ?? undefined;
    const fading = summary.isPlaceholderData;
    const tiles: Tile[] = [
      { label: t.netSales, value: money(data.after_returns.total), sub: t.netSalesSub, now: data.after_returns.total, before: before?.after_returns.total, better: 'up' },
      { label: t.invoices, value: String(data.sales.count), sub: t.range(data.from, data.to), now: data.sales.count, before: before?.sales.count, better: 'up' },
      { label: t.average, value: money(averageSale(data)), sub: t.averageSub, now: averageSale(data), before: before && averageSale(before), better: 'up' },
      { label: t.returns, value: money(data.returns.total), sub: t.returnsSub(data.returns.count), now: data.returns.total, before: before?.returns.total, better: 'down' },
      { label: t.vatDue, value: money(data.vat_due), sub: t.vatDueSub, now: data.vat_due, before: before?.vat_due, better: 'neither' },
      ...(data.profit
        ? [{ label: t.grossProfit, value: money(data.profit.gross_profit), sub: t.grossProfitSub, now: data.profit.gross_profit, before: before?.profit?.gross_profit, better: 'up' as const }]
        : []),
    ];

    body = (
      <div className="space-y-4">
        <div className={`grid grid-cols-2 md:grid-cols-3 ${tiles.length === 6 ? 'xl:grid-cols-6' : 'xl:grid-cols-5'} gap-3 transition-opacity ${fading ? 'opacity-60' : ''}`}>
          {tiles.map((tile) => (
            <StatTile key={tile.label} tile={tile} against={against[choice]} none={t.noCompare} />
          ))}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
          <TrendCard className="xl:col-span-2" summary={trend.data} failed={!trend.isPending && !trend.data} dim={trend.isPlaceholderData} range={range} trendRange={trendRange} />
          <ChartCard title={t.splitTitle} subtitle={t.splitSub} showTable={t.showTable} showChart={t.showChart} dim={fading} table={<PaymentsTable summary={data} />}>
            <SplitBar
              shareLabel={t.share}
              amountLabel={t.amount}
              emptyText={t.noPayments}
              parts={[
                { key: 'cash', name: t.cash, value: data.payments.cash, valueLabel: money(data.payments.cash), tone: 'series' },
                { key: 'card', name: t.card, value: data.payments.card, valueLabel: money(data.payments.card), tone: 'second' },
              ]}
            />
          </ChartCard>
          <HoursCard className="xl:col-span-2" hours={data.hours} dim={fading} />
          <TopItemsCard items={data.top_items} dim={fading} />
        </div>

        <Details summary={data} pageSize={pageSize} dim={fading} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">{t.dashTitle}</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t.dashSubtitle}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t.period} className="flex flex-wrap gap-1.5">
          {CHOICES.map((key) => (
            <button key={key} type="button" aria-pressed={choice === key} onClick={() => setChoice(key)} className={choiceClass(choice === key)}>
              {label[key]}
            </button>
          ))}
        </div>
        <button type="button" onClick={refresh} disabled={!valid || summary.isFetching} className={`${SECONDARY_BUTTON} min-h-10`}>
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          {t.refresh}
        </button>
      </div>

      {choice === 'custom' && (
        <div className="grid grid-cols-2 gap-3 max-w-md">
          <FormField label={t.from}>
            {(field) => <input {...field} type="date" value={custom.from} max={today} onChange={(e) => setCustom((prev) => ({ ...prev, from: e.target.value }))} className={`${FIELD_CLASS} font-mono`} />}
          </FormField>
          <FormField label={t.to} error={valid ? undefined : t.badRange}>
            {(field) => <input {...field} type="date" value={custom.to} max={today} onChange={(e) => setCustom((prev) => ({ ...prev, to: e.target.value }))} className={`${FIELD_CLASS} font-mono`} />}
          </FormField>
        </div>
      )}

      {body}
    </div>
  );
}
