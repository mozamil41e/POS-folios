/**
 * Kysely table types (R2.3) of the MySQL / MariaDB schema built by the
 * migrations in server/src/db/migrations (R3.2). Maintained by hand:
 * tests/api/mysql-schema.test.ts checks TABLE_COLUMNS against the migrated
 * database, so a column added in a migration without updating this file
 * fails CI.
 *
 * Generated<T>: the database fills it (autoincrement id or DEFAULT), so it
 * is optional on insert. DECIMAL comes back as a number, DATETIME as an ISO
 * string and DATE as YYYY-MM-DD (server/src/db/mysql.ts).
 */
import type { ColumnType, Generated } from 'kysely';
import type { ProductKind } from '../../../shared/types.ts';
import type { UnitDimension } from '../../../shared/units.ts';

/**
 * Who created the row (R3.4): NULL on rows from before the audit trail
 * (owner's option 3a) and on the demo data, which no user made. The
 * repositories require it, so every document the app saves names its creator.
 */
type CreatedBy = ColumnType<number | null, number | null, never>;

export interface AuditLogsTable {
  id: Generated<number>;
  created_at: string;
  user_id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_ref: Generated<string>;
  /** JSON text (checked by JSON_VALID); parsed by the audit module. */
  details: string;
  request_id: Generated<string>;
}

export interface CategoriesTable {
  id: Generated<number>;
  name_ar: string;
  name_en: string;
  name_key: string;
  sort_order: Generated<number>;
  created_at: string;
  updated_at: string;
}

export interface CustomersTable {
  id: Generated<number>;
  name_ar: string;
  name_en: string;
  vat_number: Generated<string>;
  cr_number: Generated<string>;
  address_ar: Generated<string>;
  phone: Generated<string>;
  created_at: string;
}

export interface DocumentSequencesTable {
  doc_type: string;
  period_year: number;
  last_value: Generated<number>;
}

export interface HeldCartsTable {
  id: Generated<number>;
  label: string;
  items_json: string;
  discount: Generated<number>;
  customer_id: number | null;
  invoice_subtype: Generated<string>;
  order_type: string | null;
  created_at: string;
}

export interface IdempotencyKeysTable {
  user_id: number;
  idem_key: string;
  endpoint: string;
  request_hash: string;
  resource_id: number;
  created_at: string;
}

export interface InvoiceItemsTable {
  id: Generated<number>;
  invoice_id: number;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  qty: number;
  unit_price: number;
  discount: Generated<number>;
  tax_rate: number;
  tax_category: Generated<string>;
  line_subtotal: number;
  line_vat: number;
  line_total: number;
  /** The product's cost at the moment of sale (R3.3, H9); never in a response. */
  unit_cost: number;
}

export interface InvoicesTable {
  id: Generated<number>;
  uuid: string;
  invoice_number: string;
  invoice_type_code: Generated<string>;
  invoice_subtype: Generated<string>;
  payment_method: Generated<string>;
  cash_amount: Generated<number>;
  card_amount: Generated<number>;
  /** dine_in or takeaway (migration 016); null before it, or when not sent. */
  order_type: string | null;
  customer_id: number | null;
  customer_name: Generated<string>;
  customer_vat: Generated<string>;
  subtotal: number;
  discount_total: Generated<number>;
  vat_total: number;
  grand_total: number;
  related_invoice_number: string | null;
  created_at: string;
  /** The Riyadh date of the sale or credit note (R3.3), for daily reports. */
  business_date: string;
  created_by: CreatedBy;
  /** The restaurant as it was when the document was issued (R3.4). */
  seller_name_ar: string;
  seller_name_en: string;
  seller_vat_number: string;
  seller_cr_number: string;
  seller_street_ar: string;
  seller_building_no: string;
  seller_city_ar: string;
  seller_postal_code: string;
  seller_country_code: string;
  /** The shift it was sold or returned in (migration 017); null before shifts. */
  shift_id: number | null;
}

export interface LoginAttemptsTable {
  email: string;
  failed_count: Generated<number>;
  window_started_at: string;
  locked_until: string | null;
}

export interface OrganizationSettingsTable {
  id: Generated<number>;
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  street_ar: string;
  building_no: string;
  city_ar: string;
  postal_code: string;
  country_code: Generated<string>;
  public_base_url: Generated<string>;
  thermal_width_mm: Generated<number>;
  auto_print_receipt: Generated<number>;
  font_size: Generated<string>;
  table_page_size: Generated<number>;
  /** The logo's bytes (owner, 2026-11-30); never in a settings response, served by GET /api/public/logo. */
  logo: Buffer | null;
  logo_type: string | null;
  logo_updated_at: string | null;
  /** What the receipt and the public page show, 1 or 0 (migration 008, owner 2026-12-12). */
  print_vat_number: Generated<number>;
  print_cr_number: Generated<number>;
  print_address: Generated<number>;
  print_name_en: Generated<number>;
  print_cashier: Generated<number>;
  /** 0: no QR printed, and the public invoice page answers that the link is not available. */
  public_link_enabled: Generated<number>;
  /** 1: a shift opened on an earlier Riyadh day takes no sale after midnight (migration 018, owner 2026-12-20). */
  shift_midnight_close: Generated<number>;
}

export interface ProductsTable {
  id: Generated<number>;
  sku: string;
  name_ar: string;
  name_en: string;
  category_ar: string;
  category_en: string;
  unit_ar: string;
  unit_en: string;
  cost_price: number;
  sell_price: number;
  tax_rate: Generated<number>;
  tax_category: Generated<string>;
  stock_qty: Generated<number>;
  min_stock_alert: Generated<number>;
  expiry_date: string | null;
  active: Generated<number>;
  created_at: string;
  updated_at: string;
  category_id: number | null;
  /** stocked | dish | raw (migration 006, owner 2026-12-01). */
  kind: Generated<ProductKind>;
  /** When its picture last changed; null without one (migration 007, owner 2026-12-12). */
  image_updated_at: Generated<string | null>;
  /** Its place on the till, 1 first, ties by id (migration 010, owner 2026-12-12). */
  sort_order: Generated<number>;
  /** The one unit its stock is kept in (migration 011, owner 2026-12-13). */
  base_unit_id: number;
}

/** Units of measure (migration 011): count, mass and volume units have a fixed size; a package has none. */
export interface UnitsTable {
  id: Generated<number>;
  code: Generated<string | null>;
  name_ar: string;
  name_en: Generated<string>;
  dimension: UnitDimension;
  base_size: number | null;
  created_at: string;
}

/** The other units a product is bought in (migration 011): a factor, or the actual quantity on receipt. */
export interface ProductUnitsTable {
  id: Generated<number>;
  product_id: number;
  unit_id: number;
  factor: number | null;
  weighed: Generated<number>;
  is_default: Generated<number>;
}

/** A product's picture (migration 007): never in a product list, served by GET /api/v1/products/:id/image. */
export interface ProductImagesTable {
  product_id: number;
  image_type: string;
  data: Buffer;
  updated_at: string;
}

export interface PurchaseItemsTable {
  id: Generated<number>;
  purchase_id: number;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  unit_cost: number;
  tax_rate: Generated<number>;
  line_subtotal: number;
  line_vat: number;
  line_total: number;
  /** The unit it was bought in, as on the invoice; null on lines from before (migration 012): the base unit. */
  unit_id: Generated<number | null>;
  unit_ar: Generated<string>;
  unit_en: Generated<string>;
  unit_qty: Generated<number | null>;
  unit_factor: Generated<number | null>;
  unit_price: Generated<number | null>;
}

export interface PurchasesTable {
  id: Generated<number>;
  purchase_number: string;
  supplier_id: number;
  supplier_name: string;
  supplier_vat: Generated<string>;
  supplier_invoice_no: Generated<string>;
  payment_status: Generated<string>;
  paid_amount: Generated<number>;
  subtotal: number;
  vat_total: number;
  grand_total: number;
  notes: Generated<string>;
  received_at: string;
  created_at: string;
  /** The Riyadh date the purchase was received (R3.3). */
  business_date: string;
  created_by: CreatedBy;
  /** Voided, never deleted (owner, 2026-12-12, migration 009): 'active' or 'void'. */
  status: Generated<string>;
  void_reason: Generated<string>;
  voided_at: string | null;
  voided_by: number | null;
}

/** A prepared product's recipe (owner, 2026-12-13, migration 013): one per product. */
export interface RecipesTable {
  id: Generated<number>;
  product_id: number;
  yield_qty: Generated<number>;
  notes: Generated<string>;
  created_at: string;
  updated_at: string;
}

/** An ingredient of a recipe: qty in its base unit, unit_id / unit_qty as written. */
export interface RecipeLinesTable {
  id: Generated<number>;
  recipe_id: number;
  component_id: number;
  qty: number;
  unit_id: number;
  unit_qty: number;
  sort_order: Generated<number>;
}

/** A production batch (owner, 2026-12-13, migration 014): voided whole, never deleted. */
export interface ProductionBatchesTable {
  id: Generated<number>;
  batch_number: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: Generated<string>;
  unit_ar: Generated<string>;
  unit_en: Generated<string>;
  qty: number;
  yield_qty: number;
  unit_cost: Generated<number>;
  total_cost: Generated<number>;
  notes: Generated<string>;
  business_date: string;
  created_at: string;
  created_by: number;
  status: Generated<string>;
  void_reason: Generated<string>;
  voided_at: string | null;
  voided_by: number | null;
}

/** What a batch used of one ingredient, as it was then. */
export interface ProductionLinesTable {
  id: Generated<number>;
  batch_id: number;
  component_id: number;
  sku: string;
  name_ar: string;
  name_en: Generated<string>;
  unit_ar: Generated<string>;
  unit_en: Generated<string>;
  qty: number;
  unit_cost: Generated<number>;
  line_cost: Generated<number>;
}

export interface RolesTable {
  id: Generated<number>;
  slug: string;
  name_ar: string;
  name_en: string;
  description_ar: Generated<string>;
  description_en: Generated<string>;
  permissions_json: string;
  is_system: Generated<number>;
  created_at: string;
}

export interface StockMovementsTable {
  id: Generated<number>;
  product_id: number;
  type: string;
  qty_delta: number;
  balance_after: number;
  reference_no: string;
  notes: Generated<string>;
  created_at: string;
  created_by: CreatedBy;
  /** Cost per base unit when it was made (migration 012); null on movements from before. */
  unit_cost: Generated<number | null>;
  /** Why it was thrown away (migration 015): set on waste only. */
  waste_reason: Generated<string | null>;
}

export interface SuppliersTable {
  id: Generated<number>;
  name_ar: string;
  name_en: string;
  vat_number: Generated<string>;
  cr_number: Generated<string>;
  phone: Generated<string>;
  email: Generated<string>;
  address_ar: Generated<string>;
  created_at: string;
}

export interface UserSessionsTable {
  id: Generated<number>;
  user_id: number;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface UsersTable {
  id: Generated<number>;
  full_name: string;
  email: string;
  phone: Generated<string>;
  password_hash: string;
  role: Generated<string>;
  role_id: number | null;
  is_active: Generated<number>;
  last_login_at: string | null;
  created_at: string;
}

export interface VouchersTable {
  id: Generated<number>;
  voucher_number: string;
  voucher_type: string;
  payment_channel: Generated<string>;
  party_name: string;
  category: Generated<string>;
  amount: number;
  notes: Generated<string>;
  voucher_date: string;
  created_at: string;
  status: Generated<string>;
  void_reason: Generated<string>;
  voided_at: string | null;
  voided_by: number | null;
  created_by: CreatedBy;
  /** A cash voucher dated the day it was made, in the shift then open (migration 017). */
  shift_id: number | null;
}

/**
 * A shift (owner, 2026-12-16, migration 017): one drawer, at most one open.
 * What the close computed is kept as it was then, so nothing voided later
 * changes a closed shift.
 */
export interface ShiftsTable {
  id: Generated<number>;
  shift_number: string;
  status: Generated<string>;
  /** 1 while open, null once closed (generated, never written): its unique key allows one open shift. */
  open_slot: ColumnType<number | null, never, never>;
  business_date: string;
  opened_at: string;
  opened_by: number;
  opening_float: Generated<number>;
  closed_at: string | null;
  closed_by: number | null;
  counted_cash: number | null;
  expected_cash: number | null;
  cash_difference: number | null;
  card_terminal_total: number | null;
  card_expected: number | null;
  card_difference: number | null;
  sales_count: Generated<number>;
  returns_count: Generated<number>;
  sales_total: Generated<number>;
  returns_total: Generated<number>;
  discount_total: Generated<number>;
  cash_sales: Generated<number>;
  cash_returns: Generated<number>;
  card_sales: Generated<number>;
  card_returns: Generated<number>;
  cash_receipts: Generated<number>;
  cash_payments: Generated<number>;
  withdrawals: Generated<number>;
  deposits: Generated<number>;
  notes: Generated<string>;
}

/** Cash taken out of the drawer or put in during a shift: not a voucher. */
export interface ShiftCashMovementsTable {
  id: Generated<number>;
  shift_id: number;
  kind: string;
  amount: number;
  reason: string;
  created_at: string;
  created_by: number;
}

export interface Database {
  audit_logs: AuditLogsTable;
  categories: CategoriesTable;
  customers: CustomersTable;
  document_sequences: DocumentSequencesTable;
  held_carts: HeldCartsTable;
  idempotency_keys: IdempotencyKeysTable;
  invoice_items: InvoiceItemsTable;
  invoices: InvoicesTable;
  login_attempts: LoginAttemptsTable;
  organization_settings: OrganizationSettingsTable;
  product_images: ProductImagesTable;
  products: ProductsTable;
  product_units: ProductUnitsTable;
  purchase_items: PurchaseItemsTable;
  purchases: PurchasesTable;
  production_batches: ProductionBatchesTable;
  production_lines: ProductionLinesTable;
  recipe_lines: RecipeLinesTable;
  recipes: RecipesTable;
  roles: RolesTable;
  shift_cash_movements: ShiftCashMovementsTable;
  shifts: ShiftsTable;
  stock_movements: StockMovementsTable;
  suppliers: SuppliersTable;
  units: UnitsTable;
  user_sessions: UserSessionsTable;
  users: UsersTable;
  vouchers: VouchersTable;
}

/** Column names per table, in schema order (checked against the database by a test). */
export const TABLE_COLUMNS = {
  audit_logs: ['id', 'created_at', 'user_id', 'action', 'entity_type', 'entity_id', 'entity_ref', 'details', 'request_id'],
  categories: ['id', 'name_ar', 'name_en', 'name_key', 'sort_order', 'created_at', 'updated_at'],
  customers: ['id', 'name_ar', 'name_en', 'vat_number', 'cr_number', 'address_ar', 'phone', 'created_at'],
  document_sequences: ['doc_type', 'period_year', 'last_value'],
  held_carts: ['id', 'label', 'items_json', 'discount', 'customer_id', 'invoice_subtype', 'order_type', 'created_at'],
  idempotency_keys: ['user_id', 'idem_key', 'endpoint', 'request_hash', 'resource_id', 'created_at'],
  invoice_items: ['id', 'invoice_id', 'product_id', 'sku', 'name_ar', 'name_en', 'unit_ar', 'qty', 'unit_price', 'discount', 'tax_rate', 'tax_category', 'line_subtotal', 'line_vat', 'line_total', 'unit_cost'],
  invoices: ['id', 'uuid', 'invoice_number', 'invoice_type_code', 'invoice_subtype', 'payment_method', 'cash_amount', 'card_amount', 'order_type', 'customer_id', 'customer_name', 'customer_vat', 'subtotal', 'discount_total', 'vat_total', 'grand_total', 'related_invoice_number', 'created_at', 'business_date', 'created_by', 'seller_name_ar', 'seller_name_en', 'seller_vat_number', 'seller_cr_number', 'seller_street_ar', 'seller_building_no', 'seller_city_ar', 'seller_postal_code', 'seller_country_code', 'shift_id'],
  login_attempts: ['email', 'failed_count', 'window_started_at', 'locked_until'],
  organization_settings: ['id', 'name_ar', 'name_en', 'vat_number', 'cr_number', 'street_ar', 'building_no', 'city_ar', 'postal_code', 'country_code', 'public_base_url', 'thermal_width_mm', 'auto_print_receipt', 'font_size', 'table_page_size', 'logo', 'logo_type', 'logo_updated_at', 'print_vat_number', 'print_cr_number', 'print_address', 'print_name_en', 'print_cashier', 'public_link_enabled', 'shift_midnight_close'],
  product_images: ['product_id', 'image_type', 'data', 'updated_at'],
  products: ['id', 'sku', 'name_ar', 'name_en', 'category_ar', 'category_en', 'unit_ar', 'unit_en', 'cost_price', 'sell_price', 'tax_rate', 'tax_category', 'stock_qty', 'min_stock_alert', 'expiry_date', 'active', 'created_at', 'updated_at', 'category_id', 'kind', 'image_updated_at', 'sort_order', 'base_unit_id'],
  product_units: ['id', 'product_id', 'unit_id', 'factor', 'weighed', 'is_default'],
  purchase_items: ['id', 'purchase_id', 'product_id', 'sku', 'name_ar', 'name_en', 'qty', 'unit_cost', 'tax_rate', 'line_subtotal', 'line_vat', 'line_total', 'unit_id', 'unit_ar', 'unit_en', 'unit_qty', 'unit_factor', 'unit_price'],
  purchases: ['id', 'purchase_number', 'supplier_id', 'supplier_name', 'supplier_vat', 'supplier_invoice_no', 'payment_status', 'paid_amount', 'subtotal', 'vat_total', 'grand_total', 'notes', 'received_at', 'created_at', 'business_date', 'created_by', 'status', 'void_reason', 'voided_at', 'voided_by'],
  production_batches: ['id', 'batch_number', 'product_id', 'sku', 'name_ar', 'name_en', 'unit_ar', 'unit_en', 'qty', 'yield_qty', 'unit_cost', 'total_cost', 'notes', 'business_date', 'created_at', 'created_by', 'status', 'void_reason', 'voided_at', 'voided_by'],
  production_lines: ['id', 'batch_id', 'component_id', 'sku', 'name_ar', 'name_en', 'unit_ar', 'unit_en', 'qty', 'unit_cost', 'line_cost'],
  recipe_lines: ['id', 'recipe_id', 'component_id', 'qty', 'unit_id', 'unit_qty', 'sort_order'],
  recipes: ['id', 'product_id', 'yield_qty', 'notes', 'created_at', 'updated_at'],
  roles: ['id', 'slug', 'name_ar', 'name_en', 'description_ar', 'description_en', 'permissions_json', 'is_system', 'created_at'],
  shift_cash_movements: ['id', 'shift_id', 'kind', 'amount', 'reason', 'created_at', 'created_by'],
  shifts: ['id', 'shift_number', 'status', 'open_slot', 'business_date', 'opened_at', 'opened_by', 'opening_float', 'closed_at', 'closed_by', 'counted_cash', 'expected_cash', 'cash_difference', 'card_terminal_total', 'card_expected', 'card_difference', 'sales_count', 'returns_count', 'sales_total', 'returns_total', 'discount_total', 'cash_sales', 'cash_returns', 'card_sales', 'card_returns', 'cash_receipts', 'cash_payments', 'withdrawals', 'deposits', 'notes'],
  stock_movements: ['id', 'product_id', 'type', 'qty_delta', 'balance_after', 'reference_no', 'notes', 'created_at', 'created_by', 'unit_cost', 'waste_reason'],
  suppliers: ['id', 'name_ar', 'name_en', 'vat_number', 'cr_number', 'phone', 'email', 'address_ar', 'created_at'],
  units: ['id', 'code', 'name_ar', 'name_en', 'dimension', 'base_size', 'created_at'],
  user_sessions: ['id', 'user_id', 'token_hash', 'expires_at', 'created_at'],
  users: ['id', 'full_name', 'email', 'phone', 'password_hash', 'role', 'role_id', 'is_active', 'last_login_at', 'created_at'],
  vouchers: ['id', 'voucher_number', 'voucher_type', 'payment_channel', 'party_name', 'category', 'amount', 'notes', 'voucher_date', 'created_at', 'status', 'void_reason', 'voided_at', 'voided_by', 'created_by', 'shift_id'],
} as const satisfies Record<keyof Database, readonly string[]>;
