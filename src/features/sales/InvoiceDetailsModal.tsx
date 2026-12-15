import { ExternalLink, Printer, RotateCcw, X } from 'lucide-react';
import type { Invoice } from '../../../shared/types';
import { formatDateTime, formatMoney } from '../../i18n';
import { useLang, useT } from '../../i18n-context';
import { orderTypeName } from '../../order-type';
import { MODAL_PANEL, Modal, PRIMARY_BUTTON } from '../../ui';
import { useSalesWords } from './messages';

interface InvoiceDetailsModalProps {
  invoice: Invoice;
  /** sales.return, on a sale not yet returned. */
  canReturn: boolean;
  busyReturning: boolean;
  /** The settings' public link switch (owner, 2026-12-12, option 4a): off, no link to open. */
  publicLinkEnabled?: boolean;
  onReturn: (invoice: Invoice) => void;
  onPrint: (invoice: Invoice) => void;
  onClose: () => void;
}

/** A document's lines and payments, its public link, the credit note and the receipt. */
export function InvoiceDetailsModal({ invoice, canReturn, busyReturning, publicLinkEnabled = true, onReturn, onPrint, onClose }: InvoiceDetailsModalProps) {
  const t = useSalesWords();
  const common = useT();
  const lang = useLang();
  const isAr = lang === 'ar';

  return (
    <Modal onClose={onClose}>
      <div className={`${MODAL_PANEL} max-w-2xl`}>
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold font-mono text-slate-900 dark:text-white">{invoice.invoice_number}</h3>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {invoice.customer_name} · {formatDateTime(invoice.created_at, lang)}
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-start">{common.productCol}</th>
                <th className="py-2.5 px-3 text-center">{t.colQty}</th>
                <th className="py-2.5 px-3 text-end">{t.colPrice}</th>
                <th className="py-2.5 px-3 text-end">{t.colLineVat}</th>
                <th className="py-2.5 px-3 text-end">{t.colLineTotal}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(invoice.items ?? []).map((item, i) => (
                <tr key={i}>
                  <td className="py-2.5 px-3 font-medium">
                    {isAr ? item.name_ar : item.name_en}
                    <div className="text-[11px] font-mono text-slate-400">{item.sku}</div>
                  </td>
                  <td className="py-2.5 px-3 text-center font-mono tabular-nums">{item.qty}</td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums">{item.unit_price.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-end font-mono tabular-nums text-slate-500">{item.line_vat.toFixed(2)}</td>
                  <td className="py-2.5 px-3 text-end font-mono font-semibold tabular-nums">{item.line_total.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-2 border-t border-slate-200 dark:border-slate-800 tabular-nums">
          <span>
            {t.orderTypeShort} <strong>{orderTypeName(invoice.order_type, lang)}</strong>
          </span>
          <span>
            {t.cashShort} <strong className="font-mono">{formatMoney(invoice.cash_amount, lang)}</strong>
          </span>
          <span>
            {t.cardShort} <strong className="font-mono">{formatMoney(invoice.card_amount, lang)}</strong>
          </span>
          <span>
            {t.totalShort} <strong className="font-mono text-emerald-700 dark:text-emerald-400">{formatMoney(invoice.grand_total, lang)}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            {publicLinkEnabled && (
              <a
                href={`/i/${encodeURIComponent(invoice.uuid)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-10 px-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                {t.publicLink}
              </a>
            )}
            {canReturn && (
              <button
                type="button"
                disabled={busyReturning}
                onClick={() => onReturn(invoice)}
                className="inline-flex items-center gap-1.5 min-h-10 px-3 text-xs rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 whitespace-nowrap disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                {t.creditNote}
              </button>
            )}
          </div>
          <button type="button" onClick={() => onPrint(invoice)} className={`${PRIMARY_BUTTON} whitespace-nowrap`}>
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            {t.thermalPrint}
          </button>
        </div>
      </div>
    </Modal>
  );
}
