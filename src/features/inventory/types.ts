import type { ProductKind, UnitDimension, WasteReason } from '../../../shared/types';

/** A purchase unit as the product form sends it (owner, 2026-12-13): a factor, or weighed on receipt. */
export interface PurchaseUnitPayload {
  unit_id: number;
  factor: number | null;
  weighed: boolean;
  is_default: boolean;
}

/** What the product form sends (App's onCreateProduct / onUpdateProduct; the same fields as before R4.6b). */
export type ProductPayload = {
  sku: string;
  name_ar: string;
  name_en: string;
  /** Chosen from the list (R1.11c); undefined keeps the current category. */
  category_id: number | undefined;
  /**
   * The unit the stock is kept in, and the units it is bought in (owner,
   * 2026-12-13). Without the units list (none loaded) the form sends the
   * unit's text instead, as before.
   */
  base_unit_id?: number;
  purchase_units?: PurchaseUnitPayload[];
  unit_ar?: string;
  unit_en?: string;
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

/**
 * A change of the product's picture made in its form (owner, 2026-12-12),
 * sent after the product is saved: a data URL to store, null to remove it.
 */
export type ProductImageChange = string | null;

/** A new unit of measure (POST /api/units). */
export interface UnitPayload {
  name_ar: string;
  name_en: string;
  dimension: UnitDimension;
  /** Its size in the dimension's smallest unit (a dozen: 12); null for a package. */
  base_size: number | null;
}

export type MovementType = 'purchase' | 'adjustment' | 'return';

/** A manual stock movement (POST /api/inventory/movement). */
export interface StockMovementPayload {
  product_id: number;
  type: MovementType;
  qty: number;
  notes: string;
}

/** Stock thrown away, as the waste window sends it (owner, 2026-12-14, stage C). */
export interface WastePayload {
  product_id: number;
  /** In the product's base unit. */
  qty: number;
  reason: WasteReason;
  notes: string;
}
