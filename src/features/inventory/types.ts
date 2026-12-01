import type { ProductKind } from '../../../shared/types';

/** What the product form sends (App's onCreateProduct / onUpdateProduct; the same fields as before R4.6b). */
export type ProductPayload = {
  sku: string;
  name_ar: string;
  name_en: string;
  /** Chosen from the list (R1.11c); undefined keeps the current category. */
  category_id: number | undefined;
  unit_ar: string;
  unit_en: string;
  cost_price: number;
  /** VAT included (D5): what the customer pays. */
  sell_price: number;
  tax_rate: number;
  tax_category: 'S' | 'Z';
  stock_qty: number;
  min_stock_alert: number;
  expiry_date: string | null;
  /** stocked | dish | raw (owner, 2026-12-01). */
  kind: ProductKind;
};

export type MovementType = 'purchase' | 'adjustment' | 'return';

/** A manual stock movement (POST /api/inventory/movement). */
export interface StockMovementPayload {
  product_id: number;
  type: MovementType;
  qty: number;
  notes: string;
}
