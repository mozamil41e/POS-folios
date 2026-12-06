import type { ReactNode } from 'react';
import type { ReportRange } from '../../../shared/schemas/reports';
import type { SalesSummary } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { ChartCard, ChartNote, ColumnChart, Legend, RankedBars, type ChartColumn, type RankedRow } from './charts';
import { dayLabel, everyDay, everyHour, hourLabel, type DayFigures, type HourFigures } from './figures';
import { useDashboardWords } from './messages';

// The dashboard's chart cards (owner, 2026-12-06), each with its table view.

/** The net sales of the 30 days ending with the period, the period's own days in the series colour. */
export function TrendCard({ summary, failed, dim, range, trendRange, className }: { summary: SalesSummary | null | undefined; failed: boolean; dim: boolean; range: ReportRange; trendRange: ReportRange; className: string }) {
  const t = useDashboardWords();
  const lang = useLang();
  const money = (value: number) => formatMoney(value, lang);
  const days = summary ? everyDay(summary.days, trendRange) : [];
  const inPeriod = (day: DayFigures) => day.date >= range.from && day.date <= range.to;
  const columns: ChartColumn[] = days.map((day) => ({
    key: day.date,
    value: day.net,
    label: dayLabel(day.date),
    tone: inPeriod(day) ? 'series' : 'context',
    title: day.date,
    details: [
      [t.dayNet, money(day.net)],
      [t.daySales, money(day.sales)],
      [t.dayReturns, money(day.returns)],
      [t.dayInvoices, String(day.invoices)],
    ],
  }));
  const tableColumns: Column<DayFigures>[] = [
    { key: 'day', header: t.day, className: 'font-mono tabular-nums', cell: (row) => row.date },
    { key: 'invoices', header: t.dayInvoices, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.invoices },
    { key: 'sales', header: t.daySales, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.sales) },
    { key: 'returns', header: t.dayReturns, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.returns) },
    { key: 'net', header: t.dayNet, align: 'end', className: 'font-mono tabular-nums font-semibold', cell: (row) => money(row.net) },
  ];
  const someBefore = days.some((day) => !inPeriod(day));
  let chart: ReactNode;
  if (failed) chart = <ChartNote text={t.chartFailed} tone="error" />;
  else if (!summary) chart = <ChartNote text={t.loading} />;
  else chart = <ColumnChart columns={columns} showLabel={(index) => (columns.length - 1 - index) % 5 === 0} />;
  return (
    <ChartCard
      className={className}
      title={t.trendTitle}
      subtitle={t.trendSub(trendRange.from, trendRange.to)}
      showTable={t.showTable}
      showChart={t.showChart}
      dim={dim}
      legend={summary && someBefore ? <Legend items={[{ tone: 'series', label: t.inPeriod }, { tone: 'context', label: t.beforePeriod }]} /> : undefined}
      table={<DataTable lang={lang} columns={tableColumns} rows={days} rowKey={(row) => row.date} emptyText={t.noSales} caption={t.trendTitle} />}
    >
      {chart}
    </ChartCard>
  );
}

/** The sales invoices of the period by the Riyadh hour they were issued. */
export function HoursCard({ hours, dim, className }: { hours: SalesSummary['hours']; dim: boolean; className: string }) {
  const t = useDashboardWords();
  const lang = useLang();
  const money = (value: number) => formatMoney(value, lang);
  const all = everyHour(hours);
  const span = (hour: number) => `${hourLabel(hour)} – ${hourLabel(hour + 1)}`;
  const columns: ChartColumn[] = all.map((h) => ({
    key: String(h.hour),
    value: h.sales,
    label: hourLabel(h.hour),
    tone: 'series',
    title: span(h.hour),
    details: [
      [t.daySales, money(h.sales)],
      [t.dayInvoices, String(h.invoices)],
    ],
  }));
  const tableColumns: Column<HourFigures>[] = [
    { key: 'hour', header: t.hour, className: 'font-mono tabular-nums', cell: (row) => span(row.hour) },
    { key: 'invoices', header: t.dayInvoices, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.invoices },
    { key: 'sales', header: t.daySales, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.sales) },
  ];
  return (
    <ChartCard
      className={className}
      title={t.hoursTitle}
      subtitle={t.hoursSub}
      showTable={t.showTable}
      showChart={t.showChart}
      dim={dim}
      table={<DataTable lang={lang} columns={tableColumns} rows={hours} rowKey={(row) => row.hour} emptyText={t.noSales} caption={t.hoursTitle} />}
    >
      {hours.length === 0 ? <ChartNote text={t.noSales} /> : <ColumnChart columns={columns} showLabel={(index) => index % 3 === 0} />}
    </ChartCard>
  );
}

/** The best sellers by quantity, returns taken off. */
export function TopItemsCard({ items, dim }: { items: SalesSummary['top_items']; dim: boolean }) {
  const t = useDashboardWords();
  const lang = useLang();
  const money = (value: number) => formatMoney(value, lang);
  const nameOf = (item: SalesSummary['top_items'][number]) => (lang === 'ar' ? item.name_ar : item.name_en || item.name_ar);
  const rows: RankedRow[] = items.map((item) => ({
    key: item.product_id,
    name: nameOf(item),
    value: item.qty,
    valueLabel: String(item.qty),
    details: [
      [t.qty, String(item.qty)],
      [t.amount, money(item.total)],
    ],
  }));
  const tableColumns: Column<SalesSummary['top_items'][number]>[] = [
    { key: 'item', header: t.item, cell: nameOf },
    { key: 'qty', header: t.qty, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.qty },
    { key: 'amount', header: t.amount, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.total) },
  ];
  return (
    <ChartCard
      title={t.topItems}
      subtitle={t.topItemsSub}
      showTable={t.showTable}
      showChart={t.showChart}
      dim={dim}
      table={
        <div className="space-y-1.5">
          <DataTable lang={lang} columns={tableColumns} rows={items} rowKey={(row) => row.product_id} emptyText={t.noSales} caption={t.topItems} />
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.topItemsNote}</p>
        </div>
      }
    >
      <RankedBars rows={rows} emptyText={t.noSales} rtl={lang === 'ar'} />
    </ChartCard>
  );
}

/** Cash and card after returns, as the split bar's table. */
export function PaymentsTable({ summary }: { summary: SalesSummary }) {
  const t = useDashboardWords();
  const lang = useLang();
  const rows = [
    { key: 'cash', name: t.cash, amount: summary.payments.cash },
    { key: 'card', name: t.card, amount: summary.payments.card },
  ];
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'name', header: t.payments, cell: (row) => row.name },
    { key: 'amount', header: t.amount, align: 'end', className: 'font-mono tabular-nums', cell: (row) => formatMoney(row.amount, lang) },
  ];
  return (
    <div className="space-y-1.5">
      <DataTable lang={lang} columns={columns} rows={rows} rowKey={(row) => row.key} emptyText={t.noPayments} caption={t.splitTitle} />
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.splitNote}</p>
    </div>
  );
}
