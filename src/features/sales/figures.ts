import type { InvoiceExportRow, OrderType, PaymentMethod } from '../../../shared/types';
import { toCsv } from '../../../shared/csv';
import { riyadhDateTime } from '../../../shared/dates';
import type { InvoiceFilter } from '../../../shared/schemas/invoice-list';
import { periodRange, type Period } from '../../periods';

/**
 * The sales ledger's filters and its CSV file. The ledger is searched by the
 * server (owner, 2026-12-05): ledgerFilter. The screen's figures, analytics
 * and customers are computed by the server too (owner, 2026-12-15): they were
 * worked out here from the latest 100 invoices the workspace holds.
 */

export type PeriodFilter = Period;
export type TypeFilter = 'all' | '388' | '381';

export interface LedgerFilters {
  search: string;
  period: PeriodFilter;
  type: TypeFilter;
  payment: 'all' | PaymentMethod;
}

/**
 * The ledger's choices as the server's filters (owner, 2026-12-05): the
 * period as Riyadh business days ending today (the last 7 days are today and
 * the 6 before it), the search as typed, trimmed.
 */
export function ledgerFilter(filters: LedgerFilters, search: string, today: string): InvoiceFilter {
  const q = search.trim();
  return {
    ...(q ? { q } : {}),
    ...periodRange(filters.period, today),
    ...(filters.type !== 'all' ? { type: filters.type } : {}),
    ...(filters.payment !== 'all' ? { payment: filters.payment } : {}),
  };
}

/** The words of the ledger's CSV file: its headings, the two kinds of document, the payment methods, the order types. */
export interface LedgerCsvWords {
  csvHeadings: readonly string[];
  csvSale: string;
  csvCreditNote: string;
  payment: Record<PaymentMethod, string>;
  orderType: Record<OrderType, string>;
}

/**
 * The ledger's CSV file (R6.4): every document exported, in the user's
 * language, through the shared writer (safe from formulas, SEC-13). Amounts
 * are plain numbers and times Riyadh's YYYY-MM-DD HH:mm, so the sheet can add
 * and sort them; amounts as stored (a credit note's are positive, its type
 * says what it is).
 */
export function ledgerCsv(rows: readonly InvoiceExportRow[], words: LedgerCsvWords): string {
  const amount = (n: number) => n.toFixed(2);
  return toCsv([
    words.csvHeadings,
    ...rows.map((inv) => [
      inv.invoice_number,
      inv.invoice_type_code === '381' ? words.csvCreditNote : words.csvSale,
      riyadhDateTime(inv.created_at),
      inv.customer_name,
      inv.customer_vat,
      words.payment[inv.payment_method],
      // Empty for a document from before the choice (2026-12-15).
      inv.order_type ? words.orderType[inv.order_type] : '',
      amount(inv.subtotal),
      amount(inv.discount_total),
      amount(inv.vat_total),
      amount(inv.grand_total),
      amount(inv.cash_amount),
      amount(inv.card_amount),
      inv.related_invoice_number ?? '',
      inv.cashier_name ?? '',
    ]),
  ]);
}
