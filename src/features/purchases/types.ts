import type { PurchasePaymentStatus } from '../../../shared/types';

/** What the purchase form sends (App's onCreatePurchase; the same fields as before R4.6c). */
export interface PurchasePayload {
  supplier_id: number;
  supplier_invoice_no: string;
  payment_status: PurchasePaymentStatus;
  /** What was paid up front; the server reads it for a partial payment. */
  paid_amount: number;
  notes: string;
  /** The unit costs include VAT (owner, 2026-12-06, option 1b); false: before VAT, as before. */
  prices_include_vat: boolean;
  /** Each unit_cost as the supplier's invoice shows it (see prices_include_vat). */
  items: Array<{ product_id: number; qty: number; unit_cost: number; tax_rate: number }>;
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
}

export const PAYMENT_STATUSES: readonly PurchasePaymentStatus[] = ['paid', 'credit', 'partial'];

export const isPaymentStatus = (value: string): value is PurchasePaymentStatus => (PAYMENT_STATUSES as readonly string[]).includes(value);
