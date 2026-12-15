import { Eye } from 'lucide-react';
import type { Purchase, PurchasePaymentStatus } from '../../../shared/types';
import { roundMoney } from '../../../shared/money';
import { formatDateTime, formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { isPeriod } from '../../periods';
import { DataTable, FIELD_CLASS, ICON_BUTTON, SearchInput, type Column } from '../../ui';
import { usePurchasesWords } from './messages';
import { PAYMENT_STATUSES, type PurchaseListFilters } from './types';

type StatusFilter = PurchaseListFilters['status'];

const STATUS_TONE: Record<PurchasePaymentStatus, string> = {
  paid: 'text-emerald-700 dark:text-emerald-400',
  credit: 'text-red-600 dark:text-red-400',
  partial: 'text-amber-600 dark:text-amber-400',
};

/** What is still owed on an invoice: nothing on a void one (owner, 2026-12-12). */
export const dueOf = (p: Purchase) => (p.status === 'void' ? 0 : Math.max(0, roundMoney(p.grand_total - p.paid_amount)));

export interface InvoicesTabProps {
  /** The page from the server (usePurchaseList), and how many invoices the filters keep in all. */
  rows: Purchase[];
  page: number;
  total: number;
  onPage: (page: number) => void;
  loading: boolean;
  failed: boolean;
  filters: PurchaseListFilters;
  onFilters: (filters: PurchaseListFilters) => void;
  pageSize: number;
  onDetails: (purchase: Purchase) => void;
}

/**
 * The purchase invoices, searched and paged by the server (owner,
 * 2026-12-15): the search, the payment filter (a void invoice shows under
 * "all" and "void" only, never as paid or owed), the period, and one row per invoice.
 */
export function InvoicesTab({ rows, page, total, onPage, loading, failed, filters, onFilters, pageSize, onDetails }: InvoicesTabProps) {
  const t = usePurchasesWords();
  const common = useT();
  const lang = useLang();
  const statusFilter = filters.status;
  const statusLabel = { paid: t.paid, credit: t.credit, partial: t.partial };

  const columns: Column<Purchase>[] = [
    {
      key: 'po',
      header: t.colPo,
      cell: (p) => (
        <>
          <div className="font-mono font-bold text-slate-900 dark:text-white">{p.purchase_number}</div>
          <div className="text-[11px] text-slate-400 font-mono tabular-nums">{formatDateTime(p.created_at, lang)}</div>
        </>
      ),
    },
    {
      key: 'supplier',
      header: t.colSupplier,
      cell: (p) => (
        <>
          <div className="font-semibold text-slate-900 dark:text-white">{p.supplier_name}</div>
          {p.supplier_vat && <div className="text-[11px] font-mono text-slate-400">{p.supplier_vat}</div>}
        </>
      ),
    },
    { key: 'ref', header: t.colSupplierInvoice, className: 'font-mono', cell: (p) => p.supplier_invoice_no || '—' },
    { key: 'vat', header: t.colVat, align: 'end', className: 'font-mono tabular-nums', cell: (p) => formatMoney(p.vat_total, lang) },
    { key: 'total', header: t.colTotal, align: 'end', className: 'font-mono font-bold tabular-nums', cell: (p) => formatMoney(p.grand_total, lang) },
    {
      key: 'due',
      header: t.colDue,
      align: 'end',
      className: 'font-mono font-semibold tabular-nums text-amber-600 dark:text-amber-400',
      cell: (p) => formatMoney(dueOf(p), lang),
    },
    {
      key: 'status',
      header: t.colStatus,
      cell: (p) =>
        p.status === 'void' ? (
          <span title={p.void_reason} className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/60">
            {t.voided}
          </span>
        ) : (
          <span className={`font-semibold ${STATUS_TONE[p.payment_status]}`}>{statusLabel[p.payment_status]}</span>
        ),
    },
    {
      key: 'actions',
      header: common.actionsCol,
      align: 'end',
      cell: (p) => (
        <button
          type="button"
          onClick={() => onDetails(p)}
          className={`${ICON_BUTTON} gap-1 px-2.5 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap`}
        >
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          {t.details}
        </button>
      ),
    },
  ];

  const statuses: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: common.filterAll },
    ...PAYMENT_STATUSES.map((key) => ({ key, label: statusLabel[key] })),
    { key: 'void', label: t.voided },
  ];
  const toolbar = (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <SearchInput value={filters.search} onChange={(search) => onFilters({ ...filters, search })} placeholder={t.search} className="flex-1 max-w-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t.periodFilter}
          value={filters.period}
          onChange={(e) => {
            const period = e.target.value;
            if (isPeriod(period)) onFilters({ ...filters, period });
          }}
          className={`${FIELD_CLASS} sm:w-40`}
        >
          <option value="all">{t.allPeriods}</option>
          <option value="today">{t.today}</option>
          <option value="7d">{t.last7Days}</option>
          <option value="month">{t.thisMonth}</option>
        </select>
        <div role="group" aria-label={t.statusFilter} className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
          {statuses.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={statusFilter === f.key}
              onClick={() => onFilters({ ...filters, status: f.key })}
              className={`min-h-9 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === f.key
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 active:bg-white/60 dark:active:bg-slate-950/60'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <DataTable
      lang={lang}
      columns={columns}
      rows={rows}
      rowKey={(p) => p.id}
      emptyText={loading ? t.loadingPurchases : failed ? t.purchasesFailed : t.noMatches}
      pageSize={pageSize}
      paging={{ page, total, onPage }}
      caption={t.purchasesTab}
      toolbar={toolbar}
    />
  );
}
