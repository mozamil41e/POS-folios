import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { riyadhToday } from '../../../shared/dates';
import type { ReportRange } from '../../../shared/schemas/reports';
import type { SalesSummary } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, FIELD_CLASS, FormField, KpiCard, KpiStrip, SECONDARY_BUTTON, type Column } from '../../ui';
import { useReportsWords } from './messages';
import { rangeOf, type PeriodKey } from './periods';

type Choice = PeriodKey | 'custom';
const CHOICES: readonly Choice[] = ['today', 'yesterday', 'week', 'month', 'custom'];

const choiceClass = (on: boolean) =>
  `min-h-10 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
    on
      ? 'bg-emerald-700 text-white border-emerald-700'
      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 active:bg-slate-200'
  }`;

/** A small statement: a title, label/value lines, and a note under them. */
function Statement({ title, lines, note }: { title: string; lines: ReadonlyArray<readonly [string, string]>; note?: string }) {
  return (
    <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
      <dl className="space-y-1.5 text-sm">
        {lines.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <dt className="text-slate-600 dark:text-slate-400">{label}</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">{value}</dd>
          </div>
        ))}
      </dl>
      {note && <p className="text-[11px] text-slate-500 dark:text-slate-400">{note}</p>}
    </div>
  );
}

interface SalesSummaryPanelProps {
  pageSize: number;
  /** GET /api/v1/reports/sales-summary; null after a failure (already reported). */
  onLoad: (range: ReportRange) => Promise<SalesSummary | null>;
}

/**
 * The sales summary computed by the server (R6.1, first step, owner
 * 2026-12-01): right whatever the number of invoices, unlike the reports
 * below it, which see only the latest ones the screens load.
 */
export function SalesSummaryPanel({ pageSize, onLoad }: SalesSummaryPanelProps) {
  const t = useReportsWords();
  const lang = useLang();
  const today = riyadhToday();
  const [choice, setChoice] = useState<Choice>('today');
  const [custom, setCustom] = useState<ReportRange>(() => ({ from: today, to: today }));
  const range = choice === 'custom' ? custom : rangeOf(choice, today);
  const valid = Boolean(range.from && range.to && range.from <= range.to);

  const summary = useQuery({
    queryKey: ['sales-summary', range.from, range.to],
    queryFn: () => onLoad(range),
    enabled: valid,
  });
  const data = summary.data ?? null;
  const money = (value: number) => formatMoney(value, lang);
  const label: Record<Choice, string> = { today: t.today, yesterday: t.yesterday, week: t.thisWeek, month: t.thisMonth, custom: t.custom };

  const itemColumns: Column<SalesSummary['top_items'][number]>[] = [
    { key: 'item', header: t.item, cell: (row) => (lang === 'ar' ? row.name_ar : row.name_en || row.name_ar) },
    { key: 'qty', header: t.qty, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.qty },
    { key: 'amount', header: t.amount, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.total) },
  ];
  const dayColumns: Column<SalesSummary['days'][number]>[] = [
    { key: 'day', header: t.day, className: 'font-mono tabular-nums', cell: (row) => row.date },
    { key: 'invoices', header: t.dayInvoices, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.invoices },
    { key: 'sales', header: t.daySales, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.sales) },
    { key: 'returns', header: t.dayReturns, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.returns) },
    { key: 'net', header: t.dayNet, align: 'end', className: 'font-mono tabular-nums font-semibold', cell: (row) => money(row.net) },
  ];

  let body: ReactNode;
  if (!valid) {
    body = null;
  } else if (summary.isPending) {
    body = (
      <p role="status" className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {t.loading}
      </p>
    );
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
    body = (
      <div className="space-y-4">
        <KpiStrip columns={data.profit ? 4 : 3}>
          <KpiCard label={t.netSales} value={money(data.after_returns.total)} sub={t.netSalesSub} tone="good" />
          <KpiCard label={t.invoices} value={String(data.sales.count)} sub={t.range(data.from, data.to)} />
          <KpiCard label={t.vatDue} value={money(data.vat_due)} sub={t.vatDueSub} />
          {data.profit && <KpiCard label={t.grossProfit} value={money(data.profit.gross_profit)} sub={t.grossProfitSub} tone={data.profit.gross_profit < 0 ? 'bad' : 'default'} />}
        </KpiStrip>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          <Statement
            title={t.sales}
            lines={[
              [t.salesTotal, money(data.sales.total)],
              [t.discounts, money(data.sales.discount)],
              [t.vat, money(data.sales.vat)],
              [t.beforeVat, money(data.sales.net)],
            ]}
          />
          <Statement
            title={t.returns}
            lines={[
              [t.returnsCount, String(data.returns.count)],
              [t.returnsTotal, money(data.returns.total)],
              [t.vat, money(data.returns.vat)],
            ]}
          />
          <Statement title={t.payments} lines={[[t.cash, money(data.payments.cash)], [t.card, money(data.payments.card)]]} note={t.splitNote} />
          <Statement
            title={t.purchases}
            lines={[
              [t.purchasesCount, String(data.purchases.count)],
              [t.beforeVat, money(data.purchases.net)],
              [t.inputVat, money(data.purchases.vat)],
              [t.purchasesTotal, money(data.purchases.total)],
              [t.unpaid, money(data.purchases.unpaid)],
            ]}
          />
          <Statement title={t.vouchers} lines={[[t.receipts, money(data.vouchers.receipts)], [t.paymentsOut, money(data.vouchers.payments)]]} note={t.voidNote} />
          <Statement
            title={t.vatTitle}
            lines={[
              [t.outputVat, money(data.after_returns.vat)],
              [t.inputVat, money(data.purchases.vat)],
              [t.vatDue, money(data.vat_due)],
            ]}
          />
          {data.profit && (
            <Statement
              title={t.profit}
              lines={[
                [t.beforeVat, money(data.after_returns.net)],
                [t.cost, money(data.profit.cost)],
                [t.grossProfit, money(data.profit.gross_profit)],
              ]}
            />
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          <div className="space-y-1.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.topItems}</h3>
            <DataTable lang={lang} columns={itemColumns} rows={data.top_items} rowKey={(row) => row.product_id} emptyText={t.noSales} />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.topItemsNote}</p>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.days}</h3>
            <DataTable lang={lang} columns={dayColumns} rows={data.days} rowKey={(row) => row.date} emptyText={t.noSales} pageSize={pageSize} resetKey={`${data.from}|${data.to}`} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="sales-summary-title" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div>
          <h2 id="sales-summary-title" className="text-base font-bold text-slate-900 dark:text-white">
            {t.title}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t.period} className="flex flex-wrap gap-1.5">
            {CHOICES.map((key) => (
              <button key={key} type="button" aria-pressed={choice === key} onClick={() => setChoice(key)} className={choiceClass(choice === key)}>
                {label[key]}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void summary.refetch()} disabled={!valid || summary.isFetching} className={`${SECONDARY_BUTTON} min-h-10`}>
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t.refresh}
          </button>
        </div>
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
    </section>
  );
}
