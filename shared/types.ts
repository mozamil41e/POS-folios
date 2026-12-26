import type { ProductUnit, Unit } from './units';

export type { ProductUnit, Unit, UnitDimension } from './units';
export type Language = 'ar' | 'en';
// Internal document codes kept until the R3 schema renames them to domain values
// (document_type: invoice | credit_note, invoice_kind: simplified | tax).
export type InvoiceTypeCode = '388' | '381' | '383';
export type InvoiceSubtype = '0200000' | '0100000';
export type PaymentMethod = 'cash' | 'card' | 'split';
/** Eaten in the restaurant or taken away (owner, 2026-12-15); a sale from before has none. */
export type OrderType = 'dine_in' | 'takeaway';
export type FontSizeLevel = 'small' | 'medium' | 'large';
/**
 * What a product is (owner, 2026-12-01): `stocked` is sold and holds stock
 * (canned drinks, water); `dish` is sold and holds none (made to order; R5
 * will take its recipe's ingredients off stock); `raw` is bought and counted,
 * never sold (meat, rice, bread); `prepared` (owner, 2026-12-13, stage B) is
 * made in the restaurant ahead of time from its recipe, kept in stock and sold
 * from it (skewers), never bought: production takes its ingredients.
 */
export type ProductKind = 'stocked' | 'dish' | 'raw' | 'prepared';
export type TablePageSize = 5 | 10 | 20 | 50;

export interface OrganizationSettings {
  id: number;
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  street_ar: string;
  building_no: string;
  city_ar: string;
  postal_code: string;
  country_code: string;
  public_base_url: string;
  thermal_width_mm: number;
  auto_print_receipt: number;
  font_size: FontSizeLevel;
  table_page_size: number;
  /** When the logo last changed (null: no logo). The image is at /api/public/logo?v=<this>. */
  logo_updated_at: string | null;
  /**
   * What the receipt, the A4 invoice and the public page show (owner,
   * 2026-12-12): 1 shown, 0 hidden. The cashier is never on the public page.
   */
  print_vat_number: number;
  print_cr_number: number;
  print_address: number;
  print_name_en: number;
  print_cashier: number;
  /** 0: no QR or link anywhere, and the public invoice page is not available (owner, 2026-12-12, option 4a). */
  public_link_enabled: number;
  /**
   * 1: the shift closes at midnight (owner, 2026-12-20): a shift opened on an
   * earlier Riyadh day takes no sale or credit note until it is closed and a
   * new one opened. 0 (the default): the shift goes on past midnight, and its
   * sales, returns and cash vouchers count on the day it was opened, until 12 noon (2026-12-23).
   */
  shift_midnight_close: number;
}

/** A product category (R1.11c). Products keep a copy of its names for display. */
export interface Category {
  id: number;
  name_ar: string;
  name_en: string;
  /** Order of the category tabs on the POS screen (ascending). */
  sort_order: number;
  /** Active products in this category. */
  product_count: number;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  /** Null only for legacy rows or inactive products whose category was deleted. */
  category_id: number | null;
  category_ar: string;
  category_en: string;
  unit_ar: string;
  unit_en: string;
  /** Omitted by the server for users without cost permission (COST_VIEW_PERMISSIONS). */
  cost_price?: number;
  sell_price: number;
  tax_rate: number;
  tax_category: 'S' | 'Z' | 'E';
  /** A dish's balance is never used (it holds no stock). */
  stock_qty: number;
  min_stock_alert: number;
  expiry_date: string | null;
  active: number;
  created_at: string;
  updated_at: string;
  kind: ProductKind;
  /** When its picture last changed, the version in its link; null or absent without one (owner, 2026-12-12). */
  image_updated_at?: string | null;
  /**
   * Its place on the till, 1 first, ties by id: one order for every device,
   * set in the till's arrange mode (owner, 2026-12-12). A new product goes last.
   */
  sort_order?: number;
  /**
   * The one unit its stock is kept in (owner, 2026-12-13); unit_ar / unit_en
   * are its names, copied for the receipt. Absent only in old test fixtures.
   */
  base_unit_id?: number;
  /** The other units it is bought in, with their factors (the server's product lists carry them). */
  purchase_units?: ProductUnit[];
}

export interface StockMovement {
  id: number;
  product_id: number;
  product_name_ar?: string;
  product_name_en?: string;
  sku?: string;
  /**
   * purchase_void: stock a voided purchase took back out (owner, 2026-12-12); not a write-off.
   * production_out / production_in: ingredients a production batch used and what it made;
   * production_void: a voided batch undone (owner, 2026-12-13, stage B).
   * waste: stock thrown away, with its reason (owner, 2026-12-14, stage C).
   */
  type: 'sale' | 'purchase' | 'return' | 'adjustment' | 'purchase_void' | 'production_out' | 'production_in' | 'production_void' | 'waste';
  qty_delta: number;
  balance_after: number;
  reference_no: string;
  notes: string;
  created_at: string;
  /** Why it was thrown away: set on waste only (migration 015). */
  waste_reason?: WasteReason | null;
}

/**
 * Why stock was thrown away (owner, 2026-12-13, decision 5a): expired, spoiled,
 * left over and no longer fit to sell, broken or spilt, or another reason
 * (a note then says which).
 */
export type WasteReason = 'expired' | 'spoiled' | 'leftover' | 'broken' | 'other';

export interface Customer {
  id: number;
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  address_ar: string;
  phone: string;
  created_at: string;
}

export interface InvoiceItem {
  id?: number;
  invoice_id?: number;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  qty: number;
  unit_price: number;
  discount: number;
  tax_rate: number;
  tax_category: 'S' | 'Z' | 'E';
  line_subtotal: number;
  line_vat: number;
  line_total: number;
}

export interface Invoice {
  id: number;
  uuid: string;
  invoice_number: string;
  invoice_type_code: InvoiceTypeCode;
  invoice_subtype: InvoiceSubtype;
  payment_method: PaymentMethod;
  cash_amount: number;
  card_amount: number;
  /** Dine-in or takeaway (owner, 2026-12-15); null on documents from before, and on a sale sent without it. A credit note copies its sale's. */
  order_type: OrderType | null;
  customer_id: number | null;
  customer_name: string;
  customer_vat: string;
  subtotal: number;
  discount_total: number;
  vat_total: number;
  grand_total: number;
  related_invoice_number: string | null;
  created_at: string;
  /** Who issued it (R3.4's created_by), printed on the receipt; null on documents from before R3.4. */
  cashier_name: string | null;
  /** The restaurant as it was when this document was issued (R3.4); the receipt prints these. */
  seller_name_ar: string;
  seller_name_en: string;
  seller_vat_number: string;
  seller_cr_number: string;
  seller_street_ar: string;
  seller_building_no: string;
  seller_city_ar: string;
  seller_postal_code: string;
  seller_country_code: string;
  items?: InvoiceItem[];
}

/**
 * A row of the invoice list (GET /api/v1/invoices, owner 2026-12-05): the
 * credit note that returned a sale, so the screen knows it without holding
 * that credit note; null for a sale not returned and for a credit note.
 */
export type LedgerInvoice = Invoice & { returned_by: string | null };

/** A document of the ledger's CSV file (R6.4): its header only, no lines, no cost. */
export type InvoiceExportRow = Pick<
  Invoice,
  | 'id'
  | 'invoice_number'
  | 'invoice_type_code'
  | 'created_at'
  | 'customer_name'
  | 'customer_vat'
  | 'payment_method'
  | 'order_type'
  | 'cash_amount'
  | 'card_amount'
  | 'subtotal'
  | 'discount_total'
  | 'vat_total'
  | 'grand_total'
  | 'related_invoice_number'
  | 'cashier_name'
>;

/**
 * Every document the ledger's filters keep, oldest first, up to `limit`
 * (INVOICE_EXPORT_LIMIT); `row_count` is how many they keep in all, so the
 * screen can say when the file was cut.
 */
export interface InvoiceExport {
  rows: InvoiceExportRow[];
  row_count: number;
  limit: number;
}

/**
 * The sales screen's figures (owner, 2026-12-15, options 3a 4a): every
 * document the ledger's filters keep, added up by the server, a credit note
 * taken off. The profit is each line's cost when sold (`invoice_items.unit_cost`),
 * null for a user who may not see costs; the margin is the profit over the
 * sales before VAT, in percent, one decimal (0 when those are not above 0).
 */
export interface InvoiceSummary {
  sales_count: number;
  returns_count: number;
  /** With VAT: sales less credit notes. */
  net_sales: number;
  returns_total: number;
  net_vat: number;
  /** What came in cash and by card, credit notes taken off, never below 0. */
  cash_total: number;
  card_total: number;
  /** Before VAT, credit notes taken off. */
  net_revenue: number;
  gross_profit: number | null;
  profit_margin: number | null;
}

/** One business day of the documents the ledger's filters keep. */
export interface InvoiceDayFigures {
  date: string;
  sales_count: number;
  returns_count: number;
  net_sales: number;
  net_vat: number;
}

/** One product's lines in those documents, credit notes taken off; cost, profit and margin null without cost permission. */
export interface InvoiceProductFigures {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  net_qty: number;
  net_revenue: number;
  net_cost: number | null;
  profit: number | null;
  margin: number | null;
}

/** The sales screen's analytics tab: each day, newest first, and the products by net revenue. */
export interface InvoiceAnalytics {
  days: InvoiceDayFigures[];
  products: InvoiceProductFigures[];
}

/** A customer's documents, all of them (the customers tab): its sales, and what it bought less what it returned. */
export interface CustomerSalesTotals {
  customer_id: number;
  sales_count: number;
  net_total: number;
}

/** The seller fields of an invoice (R3.4): a copy of the settings when it was issued. */
export type InvoiceSeller = Pick<
  Invoice,
  | 'seller_name_ar'
  | 'seller_name_en'
  | 'seller_vat_number'
  | 'seller_cr_number'
  | 'seller_street_ar'
  | 'seller_building_no'
  | 'seller_city_ar'
  | 'seller_postal_code'
  | 'seller_country_code'
>;

/** One row of the audit log (R3.4), as GET /api/v1/audit-logs returns it. */
export interface AuditLogEntry {
  id: number;
  created_at: string;
  user_id: number;
  user_name: string;
  /** One of AUDIT_ACTIONS (shared/constants.ts). */
  action: string;
  entity_type: string;
  entity_id: number | null;
  /** A document number or a name, to read the row without looking anything up. */
  entity_ref: string;
  /** What changed: key facts of a new document, or { changes: { field: { from, to } } }. */
  details: Record<string, unknown>;
  request_id: string;
}

/** A backup downloaded from the settings (R8.6), as the audit log recorded it. */
export interface BackupRecord {
  /** When it was made (ISO, UTC). */
  at: string;
  user_name: string;
  file: string;
  /** The gzipped file's size. */
  bytes: number;
  tables: number;
  rows: number;
}

/** GET /api/v1/backups/status: the latest backup downloaded, null before the first. */
export interface BackupStatus {
  latest: BackupRecord | null;
}

export interface HeldCart {
  id: number;
  label: string;
  items_json: string;
  discount: number;
  customer_id: number | null;
  invoice_subtype: InvoiceSubtype;
  /** Kept with the cart, so the order goes on as it was chosen (owner, 2026-12-15). */
  order_type: OrderType | null;
  created_at: string;
}

export type PurchasePaymentStatus = 'paid' | 'credit' | 'partial';

export interface Supplier {
  id: number;
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  phone: string;
  email: string;
  address_ar: string;
  created_at: string;
}

export interface PurchaseItem {
  id?: number;
  purchase_id?: number;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  unit_cost: number;
  tax_rate: number;
  line_subtotal: number;
  line_vat: number;
  line_total: number;
  /**
   * The unit it was bought in (owner, 2026-12-13): `qty` is what entered
   * stock in the base unit, `unit_qty` the quantity in this unit and
   * `unit_price` its price as on the supplier's invoice. Null on lines from
   * before units, bought in the base unit.
   */
  unit_id?: number | null;
  unit_ar?: string;
  unit_en?: string;
  unit_qty?: number | null;
  unit_factor?: number | null;
  unit_price?: number | null;
}

export interface Purchase {
  id: number;
  purchase_number: string;
  supplier_id: number;
  supplier_name: string;
  supplier_vat: string;
  supplier_invoice_no: string;
  payment_status: PurchasePaymentStatus;
  paid_amount: number;
  subtotal: number;
  vat_total: number;
  grand_total: number;
  notes: string;
  received_at: string;
  created_at: string;
  /**
   * Voided, never deleted (owner, 2026-12-12, option 2a): a void purchase took its
   * quantities back out of stock, is in no total or report, and takes no payment.
   */
  status: 'active' | 'void';
  void_reason: string;
  voided_at: string | null;
  voided_by: number | null;
  /** The name of who voided it (their current name). */
  voided_by_name: string | null;
  items?: PurchaseItem[];
}

/**
 * What the purchase list's filters keep, added up by the server over every
 * invoice (owner, 2026-12-15): the purchases screen's figures. A void invoice
 * counts in none of them, as in the reports.
 */
export interface PurchaseSummary {
  /** Active invoices kept. */
  invoices: number;
  total: number;
  vat: number;
  /** What is still owed on them; with no filter, everything owed to suppliers now. */
  due: number;
}

/** A supplier's active purchase invoices, all of them: how many, their total, what is still owed. */
export interface SupplierPurchaseTotals {
  supplier_id: number;
  invoices: number;
  total: number;
  due: number;
}

/** One ingredient of a prepared product's recipe (owner, 2026-12-13, stage B). */
export interface RecipeLine {
  component_id: number;
  /** In the ingredient's base unit: what one round of the recipe takes. */
  qty: number;
  /** The unit it was written in (the base unit, or one of its dimension: 0.12 kg of meat kept in g), and the quantity in it. */
  unit_id: number;
  unit_qty: number;
}

/** A prepared product's recipe: one per product; changing it never touches the batches made before. */
export interface Recipe {
  id: number;
  product_id: number;
  /** How many of the product one round of the recipe makes, in its base unit. */
  yield_qty: number;
  notes: string;
  lines: RecipeLine[];
  updated_at: string;
}

/** What a batch used of one ingredient: the recipe as it was, at the cost of that moment. */
export interface ProductionLine {
  component_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  qty: number;
  /** Per base unit, and the line's cost; omitted for users without cost permission. */
  unit_cost?: number;
  line_cost?: number;
}

/**
 * A production batch (owner, 2026-12-13, stage B): its ingredients left stock
 * and its product came in, in one transaction. Voided whole, never deleted.
 */
export interface ProductionBatch {
  id: number;
  batch_number: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  qty: number;
  /** The recipe's yield when it was made. */
  yield_qty: number;
  /** Per unit made, and the whole batch, from what the ingredients cost; omitted without cost permission. */
  unit_cost?: number;
  total_cost?: number;
  notes: string;
  /** The Riyadh day it was made. */
  business_date: string;
  created_at: string;
  created_by: number | null;
  created_by_name: string | null;
  status: 'active' | 'void';
  void_reason: string;
  voided_at: string | null;
  voided_by: number | null;
  voided_by_name: string | null;
  lines: ProductionLine[];
}

export type UserRole = string;

export type PermissionKey =
  | 'pos.access'
  | 'pos.discount'
  | 'pos.hold'
  | 'sales.view'
  | 'sales.return'
  | 'customers.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'inventory.adjust'
  | 'purchases.view'
  | 'purchases.manage'
  | 'reports.view'
  | 'vouchers.manage'
  | 'settings.manage'
  | 'users.manage'
  | 'audit.view'
  | 'production.manage'
  | 'shifts.operate'
  | 'shifts.manage';

export interface RoleRecord {
  id: number;
  slug: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  permissions: PermissionKey[];
  is_system: number;
  users_count?: number;
  created_at: string;
}

export interface ManagedUser {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  role_id: number;
  role_name_ar: string;
  role_name_en: string;
  permissions_count: number;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
}

export type VoucherType = 'receipt' | 'payment';
export type VoucherChannel = 'cash' | 'bank';

export interface Voucher {
  id: number;
  voucher_number: string;
  voucher_type: VoucherType;
  payment_channel: VoucherChannel;
  party_name: string;
  category: string;
  amount: number;
  notes: string;
  voucher_date: string;
  created_at: string;
  /** Vouchers are voided, never deleted (R1.8). Void vouchers are excluded from all totals. */
  status: 'active' | 'void';
  void_reason: string;
  voided_at: string | null;
  voided_by: number | null;
}

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  phone?: string;
  role: UserRole;
  role_id: number;
  role_name_ar: string;
  role_name_en: string;
  permissions: PermissionKey[];
  is_active: number;
  created_at: string;
}

// Every list is optional: the server only sends what the user may read
// (DATA_VISIBILITY in permissions.ts). Product cost_price is also omitted for
// users without cost permission. Pass `?? []` when handing lists to screens.
export interface BootstrapPayload {
  settings: OrganizationSettings;
  products?: Product[];
  categories?: Category[];
  /** Units of measure (owner, 2026-12-13): whoever sees the products. */
  units?: Unit[];
  customers?: Customer[];
  suppliers?: Supplier[];
  purchases?: Purchase[];
  invoices?: Invoice[];
  movements?: StockMovement[];
  heldCarts?: HeldCart[];
  vouchers?: Voucher[];
  users?: ManagedUser[];
  roles?: RoleRecord[];
}

/**
 * The sales summary of a period (R6.1, first step, 2026-12-01): computed by the
 * server from every document of the period, so it is right whatever the
 * number of invoices (the screens only load the latest 100). Dates are Riyadh
 * business days, both included. Amounts in SAR.
 */
export interface SalesSummary {
  from: string;
  to: string;
  /** Sales invoices: what the customers paid (VAT included), the discounts given, the VAT, and the rest. */
  sales: { count: number; total: number; discount: number; vat: number; net: number };
  /** Credit notes issued in the period (counted on the day they are issued). */
  returns: { count: number; total: number; vat: number; net: number };
  after_returns: { total: number; vat: number; net: number };
  /** Cash and card after returns; a split sale counts in both. */
  payments: { cash: number; card: number };
  /** The cost of what was sold (each line's cost when sold) and the gross profit; only for users who may see costs. */
  profit?: { cost: number; gross_profit: number };
  purchases: { count: number; net: number; vat: number; total: number; unpaid: number };
  /** Active vouchers only: a void one counts nowhere. */
  vouchers: { receipts: number; payments: number };
  /** VAT on sales after returns, less the VAT paid on the period's purchases. */
  vat_due: number;
  /** The best sellers, returns taken off; amounts before the invoice discount. */
  top_items: Array<{ product_id: number; name_ar: string; name_en: string; qty: number; total: number }>;
  /** Each day with sales or returns. */
  days: Array<{ date: string; invoices: number; sales: number; returns: number; net: number }>;
  /**
   * The sales invoices by the Riyadh hour they were issued, 0 to 23 (the
   * dashboard, 2026-12-06): how many and their total with VAT; credit notes
   * left out. Only the hours with a sale, earliest first.
   */
  hours: Array<{ hour: number; invoices: number; sales: number }>;
}

// ------------------------------------------- sales reports (R6.1b, 2026-12-05)
//
// The reports of the reports screen's sales and returns groups, computed by
// the server over every document of a period (GET /api/v1/reports/<name>,
// shared/schemas/reports.ts), never over the lists the screens load. Signed
// figures: a credit note counts against sales on the day it is issued. Cost
// and profit come from each line's cost when sold, and are null for users who
// may not see costs.

/** A report's rows: at most REPORT_ROW_LIMIT; row_count is how many the period holds. */
export interface ReportList<T> {
  rows: T[];
  row_count: number;
}

/** Each day with sales or returns, newest first: counts, and amounts after returns. */
export interface DailySalesReport {
  days: Array<{ date: string; sales: number; returns: number; subtotal: number; vat: number; total: number }>;
  totals: { sales: number; returns: number; subtotal: number; vat: number; total: number };
}

/**
 * Cash and card received on sales and refunded on returns (a split sale's two
 * parts go to each), and the split sales themselves for reference. The
 * invoices counted are the sales paid that way.
 */
export interface PaymentMethodsReport {
  cash: { invoices: number; received: number; refunded: number };
  card: { invoices: number; received: number; refunded: number };
  split: { invoices: number; sales_total: number; returns_total: number };
}

/** A product's sales after returns: quantity, revenue before VAT, profit. */
export interface ItemSalesRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  revenue: number;
  profit: number | null;
}

export interface TopItemsReport extends ReportList<ItemSalesRow> {
  totals: { qty: number; revenue: number };
}

export interface CreditNoteRow {
  id: number;
  invoice_number: string;
  related_invoice_number: string | null;
  created_at: string;
  customer_name: string;
  vat_total: number;
  grand_total: number;
}

export interface CreditNotesReport extends ReportList<CreditNoteRow> {
  totals: { count: number; subtotal: number; vat: number; total: number };
}

export interface ReturnedItemRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  qty: number;
  /** What was refunded for it, VAT included. */
  total: number;
}

export interface ReturnedItemsReport extends ReportList<ReturnedItemRow> {
  totals: { qty: number; total: number; credit_notes: number };
}

/** A registered customer: sales in the period and what they bought after returns, VAT included. */
export interface CustomerSalesRow {
  id: number;
  name_ar: string;
  name_en: string;
  vat_number: string;
  phone: string;
  invoices: number;
  total: number;
}

export interface CustomersReport extends ReportList<CustomerSalesRow> {
  /** customers: how many are registered; all_total: every sale after returns, walk-in included. */
  totals: { customers: number; registered_total: number; all_total: number; sales_count: number };
}

/** A customer (or a walk-in name): sales, net sales after returns, cost and profit. */
export interface CustomerProfitRow {
  customer_id: number | null;
  name: string;
  invoices: number;
  net_sales: number;
  cost: number | null;
  profit: number | null;
}

export interface CustomerProfitReport extends ReportList<CustomerProfitRow> {
  totals: { invoices: number; net_sales: number; cost: number | null; profit: number | null };
}

/** A sale or a credit note: revenue before VAT and its cost, negative for a credit note. */
export interface InvoiceProfitRow {
  id: number;
  invoice_number: string;
  invoice_type_code: InvoiceTypeCode;
  created_at: string;
  customer_name: string;
  revenue: number;
  cost: number | null;
}

export interface GrossProfitReport extends ReportList<InvoiceProfitRow> {
  totals: { net_sales: number; cost: number | null; profit: number | null };
}

/** A product in stock sold twice or less in the period: what it holds, its last sale, the money tied up. */
export interface SlowMoverRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  stock_qty: number;
  sold: number;
  /** The last business day it was sold in the period, or null. */
  last_sale: string | null;
  capital: number | null;
}

export interface SlowMoversReport extends ReportList<SlowMoverRow> {
  /** stock_value: the cost of everything in stock, to compare the money tied up with. */
  totals: { zero_sale: number; capital: number | null; stock_value: number | null };
}

/** Each sales report by the name in its path. */
export interface SalesReports {
  'daily-sales': DailySalesReport;
  'payment-methods': PaymentMethodsReport;
  'top-items': TopItemsReport;
  'credit-notes': CreditNotesReport;
  'returned-items': ReturnedItemsReport;
  customers: CustomersReport;
  'customer-profit': CustomerProfitReport;
  'gross-profit': GrossProfitReport;
  'slow-movers': SlowMoversReport;
}

export type SalesReportName = keyof SalesReports;

// ----------------------------- purchases and vouchers reports (R6.1c, 2026-12-05)
//
// The reports screen's purchases, suppliers and vouchers reports, computed by
// the server over every document of a period, as the sales reports above. A
// purchase counts on the Riyadh day it was received, a voucher on its date; a
// void voucher is listed but counts in no total.

/** A purchase invoice: its amounts and what is still owed on it (never below 0). */
export interface PurchaseRow {
  id: number;
  purchase_number: string;
  business_date: string;
  supplier_name: string;
  supplier_invoice_no: string;
  subtotal: number;
  vat_total: number;
  grand_total: number;
  due: number;
}

export interface PurchasesReport extends ReportList<PurchaseRow> {
  /** due: everything not paid yet (total less paid). */
  totals: { count: number; subtotal: number; vat: number; total: number; paid: number; due: number };
}

/** A supplier the period bought from: invoices, amounts, and what is still owed (never below 0). */
export interface SupplierPurchasesRow {
  supplier_id: number;
  name: string;
  invoices: number;
  subtotal: number;
  vat: number;
  total: number;
  due: number;
}

export interface PurchasesBySupplierReport extends ReportList<SupplierPurchasesRow> {
  totals: { total: number; paid: number; due: number };
}

/** A registered supplier: the period's purchases, what was paid on them, what is left. */
export interface SupplierPayableRow {
  id: number;
  name_ar: string;
  name_en: string;
  vat_number: string;
  invoices: number;
  total: number;
  paid: number;
  due: number;
}

export interface SupplierPayablesReport extends ReportList<SupplierPayableRow> {
  /** suppliers: how many are registered. */
  totals: { suppliers: number; invoices: number; total: number; paid: number; due: number };
}

export type VoucherRow = Pick<
  Voucher,
  'id' | 'voucher_number' | 'voucher_date' | 'voucher_type' | 'payment_channel' | 'party_name' | 'category' | 'notes' | 'amount' | 'status' | 'void_reason'
>;

export interface VouchersReport extends ReportList<VoucherRow> {
  /** Active vouchers only; active: how many. */
  totals: { receipts: number; payments: number; active: number };
}

export type ExpenseRow = Pick<Voucher, 'id' | 'voucher_number' | 'voucher_date' | 'category' | 'party_name' | 'notes' | 'payment_channel' | 'amount'>;

/** The active payment vouchers. */
export interface OperatingExpensesReport extends ReportList<ExpenseRow> {
  totals: { total: number; cash: number; bank: number };
}

/**
 * A line of the revenues and expenses statement: a sale or a receipt voucher
 * (revenue), a credit note (revenue taken back, negative: owner's option a,
 * 2026-12-05), a purchase or a payment voucher (expense). Before VAT.
 */
export interface RevenueExpenseRow {
  kind: 'sale' | 'credit_note' | 'receipt' | 'purchase' | 'payment';
  id: number;
  date: string;
  reference: string;
  party: string;
  /** The voucher's category; empty for sales and purchases. */
  category: string;
  amount: number;
}

export interface RevenuesExpensesReport extends ReportList<RevenueExpenseRow> {
  totals: { revenue: number; expense: number };
}

/** Each purchases or vouchers report by the name in its path. */
export interface PurchaseReports {
  purchases: PurchasesReport;
  'purchases-by-supplier': PurchasesBySupplierReport;
  'supplier-payables': SupplierPayablesReport;
  vouchers: VouchersReport;
  'operating-expenses': OperatingExpensesReport;
  'revenues-expenses': RevenuesExpensesReport;
}

export type PurchaseReportName = keyof PurchaseReports;

// ------------------------------------- stock movements reports (R6.1d, 2026-12-05)
//
// The reports screen's stock movement reports, computed by the server over
// every movement of a period (a movement counts on its Riyadh day), instead of
// the latest 80 the workspace loads.

/**
 * A stock movement with its product: what changed, the balances before and
 * after it, the reference. The unit, the balance before, the cost and the user
 * came with stage D (2026-12-14): the base unit the quantities are in, the
 * cost per base unit the movement kept (null for one from before migration
 * 012, which kept none, and for a user who may not see costs), and who made
 * it (empty for a movement from before users were recorded).
 */
export interface StockMovementRow {
  id: number;
  created_at: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  type: StockMovement['type'];
  qty_delta: number;
  balance_before: number;
  balance_after: number;
  unit_cost: number | null;
  user_name: string;
  reference_no: string;
  notes: string;
}

export interface StockMovementsReport extends ReportList<StockMovementRow> {
  /** The quantities that came in and went out (both positive). */
  totals: { count: number; qty_in: number; qty_out: number };
}

/**
 * Stock lost: waste with its reason (stage C, 2026-12-14), and an adjustment
 * that took stock out (a shortage found at a count, or a write-off recorded
 * before stage C; decision C3a), whose reason is null. Valued at the cost the
 * movement kept, or the product's cost today for one from before migration 012.
 */
export interface WastageRow {
  id: number;
  created_at: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  type: 'waste' | 'adjustment';
  reason: WasteReason | null;
  qty: number;
  unit_cost: number | null;
  loss: number | null;
  reference_no: string;
  notes: string;
}

/** The quantity and loss of one reason; reason null: the adjustments. */
export interface WastageByReason {
  reason: WasteReason | null;
  count: number;
  loss: number | null;
}

export interface WastageReport extends ReportList<WastageRow> {
  /** stock_value: the cost of everything in stock, to compare the loss with. */
  totals: { qty: number; loss: number | null; stock_value: number | null };
  /** Every reason that has a movement in the period, in WASTE_REASONS order, the adjustments last. */
  by_reason: WastageByReason[];
}

/** Each stock movements report by the name in its path. */
export interface MovementReports {
  'stock-movements': StockMovementsReport;
  wastage: WastageReport;
}

export type MovementReportName = keyof MovementReports;

// ------------------------------------- inventory and production reports (stage D, 2026-12-14)
//
// The restaurant manager's reports on what is bought, made and used (owner,
// 2026-12-14, decisions D1 D2 D3 all (a)), computed by the server over every
// document of a period. Quantities are in each product's base unit; a cost
// is null for a user who may not see costs.

/**
 * A prepared product over a period (decision D2a): its balance at the start
 * and at the end (each the balance after its last movement before that
 * moment), and what moved it between them. opening + produced − sold −
 * wasted − used + other = closing.
 */
export interface PreparedProductRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  opening: number;
  /** Made, less what voided batches took back. */
  produced: number;
  /** Sold, less what came back on credit notes. */
  sold: number;
  wasted: number;
  /** Taken as an ingredient of another product, less what voided batches gave back. */
  used: number;
  /** Count adjustments and opening stock (either sign). */
  other: number;
  closing: number;
}

export interface PreparedProductsReport extends ReportList<PreparedProductRow> {
  /** How many prepared products, how many were made in the period, how many end it with none, how many had waste. */
  totals: { products: number; produced: number; out_of_stock: number; wasted: number };
}

/**
 * A purchase line as the supplier invoiced it (decision D1a): the quantity in
 * the supplier's unit and its price as typed (with VAT when the invoice was
 * entered with VAT), beside what entered stock in the base unit and its cost
 * per base unit before VAT. A line from before migration 012 kept no unit of
 * its own: it shows the base unit, its quantity and cost.
 */
export interface PurchaseItemRow {
  id: number;
  purchase_id: number;
  purchase_number: string;
  business_date: string;
  supplier_name: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_qty: number;
  unit_ar: string;
  unit_en: string;
  unit_price: number;
  qty: number;
  base_unit_ar: string;
  base_unit_en: string;
  unit_cost: number;
  line_subtotal: number;
  line_vat: number;
  line_total: number;
}

export interface PurchaseItemsReport extends ReportList<PurchaseItemRow> {
  totals: { lines: number; subtotal: number; vat: number; total: number };
}

/**
 * What production used of one ingredient in a period: what batches took,
 * what voided batches gave back, and the difference, at the cost each
 * movement kept.
 */
export interface RawConsumptionRow {
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  kind: ProductKind;
  used: number;
  returned: number;
  net: number;
  cost: number | null;
}

export interface RawConsumptionReport extends ReportList<RawConsumptionRow> {
  totals: { products: number; cost: number | null };
}

/** The batches of one product made on one business day (void batches not counted). */
export interface DailyProductionRow {
  business_date: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  batches: number;
  qty: number;
  total_cost: number | null;
}

export interface DailyProductionReport extends ReportList<DailyProductionRow> {
  totals: { batches: number; days: number; total_cost: number | null };
}

/**
 * A batch's cost (decision D3a): what one unit cost when it was made, beside
 * what the product's recipe would make it cost at today's costs (null when
 * the product has no recipe now), and the difference.
 */
export interface ProductionCostRow {
  id: number;
  batch_number: string;
  business_date: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  qty: number;
  unit_cost: number;
  total_cost: number;
  estimate_unit_cost: number | null;
  /** unit_cost − estimate_unit_cost. */
  difference: number | null;
  /** The difference as a percent of the estimate; null without an estimate above zero. */
  difference_pct: number | null;
}

export interface ProductionCostReport extends ReportList<ProductionCostRow> {
  /** estimate_cost and difference over the batches that have an estimate. */
  totals: { batches: number; total_cost: number; estimate_cost: number; difference: number };
}

/** Each inventory and production report by the name in its path. */
export interface ProductionReports {
  'prepared-products': PreparedProductsReport;
  'purchase-items': PurchaseItemsReport;
  'raw-consumption': RawConsumptionReport;
  'daily-production': DailyProductionReport;
  'production-cost': ProductionCostReport;
}

export type ProductionReportName = keyof ProductionReports;

// ------------------------------------- financial statements (R6.1e, 2026-12-05)
//
// The reports screen's financial statements, computed by the server over every
// document of a period with the rules they always had (owner, 2026-12-05: the
// accountant reviews them later, docs/ACCOUNTING_RULES.md). Cash and bank are
// the period's movements only; stock is valued today at today's cost; the
// cost of what was sold is each line's cost when sold. The screen gives each
// line its words by its code.

/** The trial balance's accounts. */
export type TrialAccountCode = '1101' | '1102' | '1201' | '2101' | '2201' | '4101' | '4102' | '4201' | '5101' | '5201';

export interface TrialBalanceReport {
  accounts: Array<{ code: TrialAccountCode; debit: number; credit: number; debit_balance: number; credit_balance: number }>;
  totals: { debit: number; credit: number; debit_balance: number; credit_balance: number };
}

/** Current assets and liabilities: cash, bank, stock and input VAT against suppliers and output VAT. */
export type PositionItemCode = 'cash' | 'bank' | 'inventory' | 'input_vat' | 'payables' | 'output_vat';

export interface FinancialPositionReport {
  /** A liability is negative; share: the item's percent of its group (an asset's of the assets, a liability's of the liabilities). */
  items: Array<{ code: PositionItemCode; amount: number; share: number }>;
  /** current_ratio: assets over liabilities, null without liabilities. */
  totals: { current_assets: number; liabilities: number; net_position: number; current_ratio: number | null };
}

/** The balance sheet's lines; overdraft appears only when cash or bank went below zero. */
export type BalanceLineCode = 'cash' | 'bank' | 'inventory' | 'input_vat' | 'payables' | 'output_vat' | 'overdraft' | 'capital' | 'net_profit';

export interface BalanceSheetReport {
  rows: Array<{ code: BalanceLineCode; section: 'assets' | 'liabilities' | 'equity'; amount: number }>;
  /** equity is assets less liabilities: the sheet balances by construction (a rule for the accountant to review). */
  totals: { assets: number; liabilities: number; equity: number };
}

/** The income statement's figures, before VAT. */
export interface NetProfitReport {
  gross_sales: number;
  returns: number;
  net_sales: number;
  cost: number;
  gross_profit: number;
  receipts: number;
  payments: number;
  net_profit: number;
}

/** A cash drawer movement: a cash sale or refund, or a cash voucher, with the drawer's running balance after it. */
export interface DrawerRow {
  kind: 'sale' | 'return' | 'receipt' | 'payment';
  id: number;
  at: string;
  reference: string;
  party: string;
  inflow: number;
  outflow: number;
  balance: number;
}

export interface CashDrawerReport extends ReportList<DrawerRow> {
  /** balance: in less out over the whole period (it starts from zero, as the screen always counted). */
  totals: { inflow: number; outflow: number; balance: number };
}

/** Each financial statement by the name in its path. */
export interface FinancialReports {
  'trial-balance': TrialBalanceReport;
  'financial-position': FinancialPositionReport;
  'balance-sheet': BalanceSheetReport;
  'net-profit': NetProfitReport;
  'cash-drawer': CashDrawerReport;
}

export type FinancialReportName = keyof FinancialReports;

/** Every report the server computes for the reports screen (GET /api/v1/reports/<name>). */
export type ServerReports = SalesReports & PurchaseReports & MovementReports & ProductionReports & FinancialReports;
export type ServerReportName = keyof ServerReports;

/** Shifts (owner, 2026-12-16): one drawer, at most one shift open at a time. */
export type ShiftStatus = 'open' | 'closed';
export type ShiftMovementKind = 'withdrawal' | 'deposit';

/**
 * What passed through a shift. While it is open the server computes them from
 * the documents linked to it (only for shifts.manage: the cashier counts
 * blind); the close keeps a copy, so a voucher voided later changes nothing.
 * expected_cash = opening float + cash sales − cash returns + cash receipts
 * − cash payments − withdrawals + deposits; card_expected = card sales − card
 * returns (a split sale counts its cash part in cash and the rest in card).
 */
export interface ShiftFigures {
  sales_count: number;
  returns_count: number;
  sales_total: number;
  returns_total: number;
  discount_total: number;
  cash_sales: number;
  cash_returns: number;
  card_sales: number;
  card_returns: number;
  cash_receipts: number;
  cash_payments: number;
  withdrawals: number;
  deposits: number;
  expected_cash: number;
  card_expected: number;
}

export interface Shift {
  id: number;
  shift_number: string;
  status: ShiftStatus;
  /** The Riyadh day it was opened. */
  business_date: string;
  opened_at: string;
  opened_by: number;
  opened_by_name: string;
  opening_float: number;
  closed_at: string | null;
  closed_by: number | null;
  closed_by_name: string | null;
  counted_cash: number | null;
  /** counted − expected: below 0 a shortage, above 0 an overage; null while open. */
  cash_difference: number | null;
  card_terminal_total: number | null;
  /** The terminal's total − card_expected; null when no total was typed. */
  card_difference: number | null;
  notes: string;
  /**
   * Still open past its end (shared/shifts.ts): midnight with the settings'
   * midnight close on, the next noon with it off. No sale until it is closed
   * and a new one opened.
   */
  expired: boolean;
  /** null for the open shift when the reader may not see it (the blind count). */
  figures: ShiftFigures | null;
}

export interface ShiftCashMovement {
  id: number;
  shift_id: number;
  kind: ShiftMovementKind;
  amount: number;
  reason: string;
  created_at: string;
  created_by: number;
  created_by_name: string;
}

export interface ShiftDetails extends Shift {
  movements: ShiftCashMovement[];
}
