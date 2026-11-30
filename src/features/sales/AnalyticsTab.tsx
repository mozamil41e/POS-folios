import { formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { DataTable, type Column } from '../../ui';
import type { DailyRow, ProductRow, SalesMetrics } from './figures';
import { useSalesWords } from './messages';

interface AnalyticsTabProps {
  metrics: SalesMetrics;
  dailyRows: DailyRow[];
  topProducts: ProductRow[];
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

/** Cash against card, each day's sales, and the products by net revenue (with their profit). */
export function AnalyticsTab({ metrics, dailyRows, topProducts, pageSize, canViewCost }: AnalyticsTabProps) {
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';
  const collected = metrics.cashTotal + metrics.cardTotal;
  const cashShare = collected > 0 ? Math.round((metrics.cashTotal / collected) * 100) : 0;

  const dailyColumns: Column<DailyRow>[] = [
    { key: 'date', header: t.colDate, className: 'font-mono tabular-nums font-medium', cell: (d) => d.date },
    { key: 'sales', header: t.colSales, align: 'center', className: 'font-mono tabular-nums', cell: (d) => d.salesCount },
    { key: 'returns', header: t.colReturns, align: 'center', className: 'font-mono tabular-nums text-amber-600 dark:text-amber-400', cell: (d) => d.returnsCount },
    { key: 'vat', header: t.colVat, align: 'end', className: 'font-mono tabular-nums', cell: (d) => formatMoney(d.netVat, lang) },
    {
      key: 'net',
      header: t.colNetSales,
      align: 'end',
      className: 'font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400',
      cell: (d) => formatMoney(d.netSales, lang),
    },
  ];

  const productColumns: Column<ProductRow>[] = [
    { key: 'sku', header: common.skuCol, className: 'font-mono text-slate-500', cell: (p) => p.sku },
    { key: 'name', header: common.productCol, className: 'font-semibold text-slate-900 dark:text-white', cell: (p) => (isAr ? p.name_ar : p.name_en) },
    { key: 'qty', header: t.colNetQty, align: 'center', className: 'font-mono tabular-nums', cell: (p) => p.netQty },
    { key: 'revenue', header: t.colRevenue, align: 'end', className: 'font-mono tabular-nums', cell: (p) => formatMoney(p.netRevenueExVat, lang) },
    ...(canViewCost
      ? ([
          { key: 'cogs', header: t.colCogs, align: 'end', className: 'font-mono tabular-nums text-slate-500', cell: (p) => formatMoney(p.netCogs, lang) },
          {
            key: 'profit',
            header: t.colProfit,
            align: 'end',
            cell: (p) => (
              <span className={`font-mono font-bold tabular-nums ${p.profit >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                {formatMoney(p.profit, lang)}
              </span>
            ),
          },
          { key: 'margin', header: t.colMargin, align: 'end', className: 'font-mono tabular-nums font-semibold', cell: (p) => `${p.margin}%` },
        ] satisfies Column<ProductRow>[])
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t.paymentMixTitle}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.paymentMixHint}</p>
          </div>
          <div className="space-y-3 pt-1">
            <ShareBar
              label={`${common.cash} (${cashShare}%)`}
              amount={formatMoney(metrics.cashTotal, lang)}
              percent={cashShare}
              barClass="bg-emerald-700 dark:bg-emerald-500"
            />
            <ShareBar
              label={`${common.card} (${100 - cashShare}%)`}
              amount={formatMoney(metrics.cardTotal, lang)}
              percent={100 - cashShare}
              barClass="bg-slate-800 dark:bg-slate-300"
            />
          </div>
        </div>

        <div className="lg:col-span-7 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white px-1">{t.dailyTitle}</h2>
          <DataTable lang={lang} columns={dailyColumns} rows={dailyRows} rowKey={(d) => d.date} emptyText={t.noSales} pageSize={pageSize} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">{canViewCost ? t.topTitleWithCost : t.topTitle}</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">{t.productCount(topProducts.length)}</span>
        </div>
        <DataTable lang={lang} columns={productColumns} rows={topProducts} rowKey={(p) => p.product_id} emptyText={t.noProducts} pageSize={pageSize} />
      </div>
    </div>
  );
}
