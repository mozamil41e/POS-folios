import type { Purchase, PurchasePaymentStatus } from '../../../shared/types';
import type { PurchaseFilter, PurchaseListStatus } from '../../../shared/schemas/purchase-list';
import type { Period } from '../../periods';

/** What the purchase form sends (App's onCreatePurchase; the same fields as before R4.6c). */
export interface PurchasePayload {
  supplier_id: number;
  supplier_invoice_no: string;
  payment_status: PurchasePaymentStatus;
  /** What was paid up front; the server reads it for a partial payment. */
  paid_amount: number;
  notes: string;
  /** The unit costs include VAT (owner, 2026-12-12, option 1b); false: before VAT, as before. */
  prices_include_vat: boolean;
  /**
   * Each unit_cost as the supplier's invoice shows it (see prices_include_vat),
   * for one of `unit_id` (owner, 2026-12-13; left out: the base unit), with the
   * actual weight of a unit received by weight.
   */
  items: Array<{ product_id: number; qty: number; unit_cost: number; tax_rate: number; unit_id?: number; actual_qty?: number; actual_unit_id?: number }>;
}

export interface SupplierPayload {
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  phone: string;
  email: string;
  address_ar: string;
}

/** A line of the purchase being typed. */
export interface DraftLine {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  unit_cost: number;
  tax_rate: number;
  /** The unit it is bought in (owner, 2026-12-13); null: the base unit. */
  unit_id: number | null;
  /** A unit received by weight: the actual weight as typed, and its unit (null: the base unit). */
  actual_qty: string;
  actual_unit_id: number | null;
}

/**
 * The invoice list's choices on screen (owner, 2026-12-15): the search as
 * typed, a payment status or void, and the period. The server filters every
 * invoice by them (GET /api/v1/purchases), and the figures add up what they keep.
 */
export interface PurchaseListFilters {
  search: string;
  status: 'all' | PurchaseListStatus;
  period: Period;
}

/** A page of the invoice list, as asked from the server. */
export interface PurchaseListQuery extends PurchaseFilter {
  page: number;
  pageSize: number;
}

/** The invoices of that page and how many the filters keep in all. */
export interface PurchaseListPage {
  rows: Purchase[];
  total: number;
}

export const PAYMENT_STATUSES: readonly PurchasePaymentStatus[] = ['paid', 'credit', 'partial'];

export const isPaymentStatus = (value: string): value is PurchasePaymentStatus => (PAYMENT_STATUSES as readonly string[]).includes(value);
