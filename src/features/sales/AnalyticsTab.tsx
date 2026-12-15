import type { InvoiceAnalytics, InvoiceDayFigures, InvoiceProductFigures, InvoiceSummary } from '../../../shared/types';
import { formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import { useSalesWords } from './messages';

interface AnalyticsTabProps {
  /** The figures above the ledger (cash and card); null until they come. */
  summary: InvoiceSummary | null;
  /** Each day and each product of the documents the ledger's filters keep; null until they come. */
  analytics: InvoiceAnalytics | null;
  /** The last answer was a failure. */
  failed: boolean;
  /** The ledger's filters: the tables go back to their first page when they change. */
  filterKey: string;
  pageSize: number;
  /** Cost, profit and margin columns (D11). */
  canViewCost: boolean;
}

function ShareBar({ label, amount, percent, barClass }: { label: string; amount: string; percent: number; barClass: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs tabular-nums">
        <span className="font-medium text-slate-700 dark:text-slate-200">{label}</span>
        <span className="font-mono font-bold">{amount}</span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div className={`h-full transition-all ${barClass}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/**
 * Cash against card, each day's sales, and the products by net revenue (with
 * their profit), all computed by the server over every document the ledger's
 * filters keep (owner, 2026-12-15, option 3a).
 */
export function AnalyticsTab({ summary, analytics, failed, filterKey, pageSize, canViewCost }: AnalyticsTabProps) {
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const cash = summary?.cash_total ?? 0;
  const card = summary?.card_total ?? 0;
  const collected = cash + card;
  const cashShare = collected > 0 ? Math.round((cash / collected) * 100) : 0;
  const cardShare = collected > 0 ? 100 - cashShare : 0;
  const money = (amount: number | null | undefined) => (amount === null || amount === undefined ? '—' : formatMoney(amount, lang));
  const emptyText = (none: string) => (analytics ? none : failed ? t.figuresFailed : t.loadingFigures);

  const dailyColumns: Column<InvoiceDayFigures>[] = [
    { key: 'date', header: t.colDate, className: 'font-mono tabular-nums font-medium', cell: (d) => d.date },
    { key: 'sales', header: t.colSales, align: 'center', className: 'font-mono tabular-nums', cell: (d) => d.sales_count },
    { key: 'returns', header: t.colReturns, align: 'center', className: 'font-mono tabular-nums text-amber-600 dark:text-amber-400', cell: (d) => d.returns_count },
    { key: 'vat', header: t.colVat, align: 'end', className: 'font-mono tabular-nums', cell: (d) => formatMoney(d.net_vat, lang) },
    {
      key: 'net',
      header: t.colNetSales,
      align: 'end',
      className: 'font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400',
      cell: (d) => formatMoney(d.net_sales, lang),
    },
  ];

  const productColumns: Column<InvoiceProductFigures>[] = [
    { key: 'sku', header: common.skuCol, className: 'font-mono text-slate-500', cell: (p) => p.sku },
    { key: 'name', header: common.productCol, className: 'font-semibold text-slate-900 dark:text-white', cell: (p) => (isAr ? p.name_ar : p.name_en) },
    { key: 'qty', header: t.colNetQty, align: 'center', className: 'font-mono tabular-nums', cell: (p) => p.net_qty },
    { key: 'revenue', header: t.colRevenue, align: 'end', className: 'font-mono tabular-nums', cell: (p) => formatMoney(p.net_revenue, lang) },
    ...(canViewCost
      ? ([
          { key: 'cogs', header: t.colCogs, align: 'end', className: 'font-mono tabular-nums text-slate-500', cell: (p) => money(p.net_cost) },
          {
            key: 'profit',
            header: t.colProfit,
            align: 'end',
            cell: (p) => (
              <span className={`font-mono font-bold tabular-nums ${(p.profit ?? 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                {money(p.profit)}
              </span>
            ),
          },
          { key: 'margin', header: t.colMargin, align: 'end', className: 'font-mono tabular-nums font-semibold', cell: (p) => (p.margin === null ? '—' : `${p.margin}%`) },
        ] satisfies Column<InvoiceProductFigures>[])
      : []),
  ];

  const days = analytics?.days ?? [];
  const products = analytics?.products ?? [];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t.paymentMixTitle}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.paymentMixHint}</p>
          </div>
          <div className="space-y-3 pt-1">
            <ShareBar label={`${common.cash} (${cashShare}%)`} amount={money(summary?.cash_total)} percent={cashShare} barClass="bg-emerald-700 dark:bg-emerald-500" />
            <ShareBar label={`${common.card} (${cardShare}%)`} amount={money(summary?.card_total)} percent={cardShare} barClass="bg-slate-800 dark:bg-slate-300" />
          </div>
        </div>

        <div className="lg:col-span-7 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white px-1">{t.dailyTitle}</h2>
          <DataTable lang={lang} columns={dailyColumns} rows={days} rowKey={(d) => d.date} emptyText={emptyText(t.noSales)} pageSize={pageSize} resetKey={filterKey} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{canViewCost ? t.topTitleWithCost : t.topTitle}</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{t.productCount(products.length)}</span>
        </div>
        <DataTable
          lang={lang}
          columns={productColumns}
          rows={products}
          rowKey={(p) => p.product_id}
          emptyText={emptyText(t.noProducts)}
          pageSize={pageSize}
          resetKey={filterKey}
        />
      </div>
    </div>
  );
}
