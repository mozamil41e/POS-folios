import { useState } from 'react';
import { Check, Copy, Eye, Printer, RotateCcw } from 'lucide-react';
import type { LedgerInvoice } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { orderTypeName } from '../../order-type';
import { buildPublicInvoiceUrl } from '../../components/InvoiceReceiptModal';
import { DataTable, FIELD_CLASS, ICON_BUTTON, SearchInput, type Column } from '../../ui';
import type { LedgerFilters } from './figures';
import { useSalesWords } from './messages';
import { isPaymentMethod } from './types';

interface LedgerTabProps {
  /** One page of the documents the filters keep, from the server (owner, 2026-12-05). */
  rows: LedgerInvoice[];
  /** Which page, and how many documents the filters keep in all. */
  page: number;
  total: number;
  onPage: (page: number) => void;
  /** The first page is on its way, or the last answer failed. */
  loading: boolean;
  failed: boolean;
  filters: LedgerFilters;
  onFilters: (filters: LedgerFilters) => void;
  pageSize: number;
  publicBaseUrl: string | undefined;
  /** The settings' public link switch (owner, 2026-12-12, option 4a): off, no copy-link button. */
  publicLinkEnabled?: boolean;
  canReturn: boolean;
  /** A credit note is being issued: the return buttons wait. */
  busyReturning: boolean;
  onDetails: (invoice: LedgerInvoice) => void;
  onPrint: (invoice: LedgerInvoice) => void;
  onReturn: (invoice: LedgerInvoice) => void;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ROW_BUTTON = `${ICON_BUTTON} border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800`;

/** Every sale and credit note, searched by the server: search, period, kind and payment filters, pages, and the row actions. */
export function LedgerTab(props: LedgerTabProps) {
  const { rows, page, total, onPage, loading, failed, filters, onFilters, pageSize, publicBaseUrl, publicLinkEnabled = true, canReturn, busyReturning, onDetails, onPrint, onReturn, onNotify } = props;
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const payLabel = { cash: common.cash, card: common.card, split: common.split };

  const copyLink = async (inv: LedgerInvoice) => {
    const url = buildPublicInvoiceUrl(inv.uuid, publicBaseUrl);
    try {
      // navigator.clipboard is missing outside HTTPS and can be refused by the browser.
      await navigator.clipboard.writeText(url);
    } catch {
      onNotify(t.copyFailed(url), 'error');
      return;
    }
    setCopiedId(inv.id);
    onNotify(t.linkCopied);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const columns: Column<LedgerInvoice>[] = [
    {
      key: 'number',
      header: t.colInvoice,
      cell: (inv) => {
        const returnedAs = inv.returned_by;
        return (
          <>
            <div className="font-mono font-bold text-slate-900 dark:text-white">{inv.invoice_number}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">{formatDateTime(inv.created_at, lang)}</div>
            {inv.invoice_type_code === '381' ? (
              <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 mt-0.5">{t.returnFor(inv.related_invoice_number ?? '')}</div>
            ) : returnedAs ? (
              <div className="text-[11px] font-medium text-red-600 dark:text-red-400 mt-0.5">{t.returnedAs(returnedAs)}</div>
            ) : null}
          </>
        );
      },
    },
    {
      key: 'customer',
      header: t.colCustomer,
      cell: (inv) => (
        <>
          <div className="font-semibold text-slate-900 dark:text-white">{inv.customer_name}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {inv.invoice_subtype === '0100000' ? common.b2bStandard : common.b2cSimplified}
            {inv.customer_vat && (
              <>
                {' · '}
                <span className="font-mono tabular-nums">{inv.customer_vat}</span>
              </>
            )}
          </div>
        </>
      ),
    },
    { key: 'items', header: t.colItems, align: 'center', className: 'font-mono tabular-nums', cell: (inv) => (inv.items ?? []).reduce((s, it) => s + it.qty, 0) },
    {
      key: 'payment',
      header: t.colPayment,
      cell: (inv) => (
        <>
          <div>{payLabel[inv.payment_method]}</div>
          {inv.payment_method === 'split' && (
            <div className="text-[11px] text-slate-400 font-mono tabular-nums">
              {inv.cash_amount.toFixed(0)} / {inv.card_amount.toFixed(0)}
            </div>
          )}
        </>
      ),
    },
    {
      key: 'orderType',
      header: t.colOrderType,
      // Documents from before the choice (2026-12-15) have none.
      cell: (inv) =>
        inv.order_type ? (
          <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {orderTypeName(inv.order_type, lang)}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    { key: 'net', header: t.colNet, align: 'end', className: 'font-mono tabular-nums', cell: (inv) => formatMoney(inv.subtotal, lang) },
    { key: 'vat', header: t.colVat, align: 'end', className: 'font-mono tabular-nums', cell: (inv) => formatMoney(inv.vat_total, lang) },
    {
      key: 'total',
      header: t.colTotal,
      align: 'end',
      cell: (inv) =>
        inv.invoice_type_code === '381' ? (
          <span className="font-mono font-bold tabular-nums text-amber-700 dark:text-amber-400">-{formatMoney(inv.grand_total, lang)}</span>
        ) : (
          <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">{formatMoney(inv.grand_total, lang)}</span>
        ),
    },
    {
      key: 'actions',
      header: common.actionsCol,
      align: 'end',
      cell: (inv) => (
        <div className="flex items-center justify-end gap-1.5">
          <button type="button" onClick={() => onDetails(inv)} className={`${ROW_BUTTON} gap-1 px-2.5 text-slate-700 dark:text-slate-200 whitespace-nowrap`}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            {t.details}
          </button>
          <button
            type="button"
            onClick={() => onPrint(inv)}
            title={t.printReceipt}
            className={`${ICON_BUTTON} gap-1 px-2.5 border-transparent bg-emerald-700 hover:bg-emerald-800 text-white font-medium whitespace-nowrap`}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            {t.print}
          </button>
          {publicLinkEnabled && (
            <button type="button" onClick={() => void copyLink(inv)} title={t.copyLink} aria-label={t.copyLink} className={ROW_BUTTON}>
              {copiedId === inv.id ? <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>
          )}
          {canReturn && inv.invoice_type_code === '388' && !inv.returned_by && (
            <button
              type="button"
              disabled={busyReturning}
              onClick={() => onReturn(inv)}
              title={t.creditNote}
              aria-label={t.creditNote}
              className={`${ICON_BUTTON} border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40`}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const select = `${FIELD_CLASS} sm:w-40`;
  const toolbar = (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <SearchInput value={filters.search} onChange={(search) => onFilters({ ...filters, search })} placeholder={t.search} className="flex-1 max-w-sm" />
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t.periodFilter}
          value={filters.period}
          onChange={(e) => {
            const period = e.target.value;
            if (period === 'all' || period === 'today' || period === '7d' || period === 'month') onFilters({ ...filters, period });
          }}
          className={select}
        >
          <option value="all">{t.allPeriods}</option>
          <option value="today">{t.today}</option>
          <option value="7d">{t.last7Days}</option>
          <option value="month">{t.thisMonth}</option>
        </select>
        <select
          aria-label={t.typeFilter}
          value={filters.type}
          onChange={(e) => {
            const type = e.target.value;
            if (type === 'all' || type === '388' || type === '381') onFilters({ ...filters, type });
          }}
          className={select}
        >
          <option value="all">{t.allTypes}</option>
          <option value="388">{t.salesType}</option>
          <option value="381">{t.returnsType}</option>
        </select>
        <select
          aria-label={t.paymentFilter}
          value={filters.payment}
          onChange={(e) => {
            const payment = e.target.value;
            if (payment === 'all' || isPaymentMethod(payment)) onFilters({ ...filters, payment });
          }}
          className={select}
        >
          <option value="all">{t.allPayments}</option>
          <option value="cash">{common.cash}</option>
          <option value="card">{common.card}</option>
          <option value="split">{common.split}</option>
        </select>
      </div>
    </div>
  );

  return (
    <DataTable
      lang={lang}
      columns={columns}
      rows={rows}
      rowKey={(inv) => inv.id}
      emptyText={loading ? t.loadingInvoices : failed ? t.invoicesFailed : t.noInvoices}
      pageSize={pageSize}
      paging={{ page, total, onPage }}
      caption={t.ledgerTab}
      toolbar={toolbar}
    />
  );
}
