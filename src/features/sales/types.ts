import type { InvoiceSubtype, PaymentMethod } from '../../../shared/types';

/** What the manual sale sends (App's onCreateSale; the same fields as before R4.6d). */
export interface SalePayload {
  items: Array<{ product_id: number; qty: number }>;
  invoice_subtype: InvoiceSubtype;
  payment_method: PaymentMethod;
  cash_amount: number;
  discount_total: number;
  customer_id: number | null;
  /** One key per sale attempt (R2.5a): a retry of the same sale reuses it. */
  idempotency_key: string;
}

export interface CustomerPayload {
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  address_ar: string;
  phone: string;
}

/** A line of the sale being typed. */
export interface DraftSaleLine {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  /** VAT included (D5). */
  sell_price: number;
  cost_price: number;
  tax_rate: number;
  max_stock: number;
}

/** The Idempotency-Key of the sale being sent, kept across retries of the same sale. */
export interface PendingSale {
  signature: string;
  key: string;
}

export const isPaymentMethod = (value: string): value is PaymentMethod => value === 'cash' || value === 'card' || value === 'split';
export const isInvoiceSubtype = (value: string): value is InvoiceSubtype => value === '0200000' || value === '0100000';
