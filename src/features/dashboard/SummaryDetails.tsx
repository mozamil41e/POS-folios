import type { SalesSummary } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import type { DayFigures } from './figures';
import { useDashboardWords } from './messages';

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

/** The summary's statements and its days, as the reports screen showed them. */
export function Details({ summary: data, pageSize, dim }: { summary: SalesSummary; pageSize: number; dim: boolean }) {
  const t = useDashboardWords();
  const lang = useLang();
  const money = (value: number) => formatMoney(value, lang);
  const dayColumns: Column<DayFigures>[] = [
    { key: 'day', header: t.day, className: 'font-mono tabular-nums', cell: (row) => row.date },
    { key: 'invoices', header: t.dayInvoices, align: 'end', className: 'font-mono tabular-nums', cell: (row) => row.invoices },
    { key: 'sales', header: t.daySales, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.sales) },
    { key: 'returns', header: t.dayReturns, align: 'end', className: 'font-mono tabular-nums', cell: (row) => money(row.returns) },
    { key: 'net', header: t.dayNet, align: 'end', className: 'font-mono tabular-nums font-semibold', cell: (row) => money(row.net) },
  ];
  return (
    <section aria-labelledby="sales-summary-title" className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4 transition-opacity ${dim ? 'opacity-60' : ''}`}>
      <div>
        <h2 id="sales-summary-title" className="text-base font-bold text-slate-900 dark:text-white">
          {t.title}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.subtitle}</p>
      </div>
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
      <div className="space-y-1.5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.days}</h3>
        <DataTable lang={lang} columns={dayColumns} rows={data.days} rowKey={(row) => row.date} emptyText={t.noSales} pageSize={pageSize} resetKey={`${data.from}|${data.to}`} />
      </div>
    </section>
  );
}
