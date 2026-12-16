import type {
  InvoiceSubtype,
  InvoiceTypeCode,
  OrderType,
  PaymentMethod,
  ProductKind,
  ShiftMovementKind,
  ShiftStatus,
  StockMovement,
  VoucherType,
  WasteReason,
} from './types';

/**
 * Named domain values (R2.2), instead of magic strings in the code. The stored
 * codes themselves stay as they are until the MariaDB schema renames them
 * (D14: 388/381 and 0100000/0200000 kept until R3).
 */
export const DOCUMENT_TYPES = {
  SALES_INVOICE: '388',
  CREDIT_NOTE: '381',
} as const satisfies Record<string, InvoiceTypeCode>;

/** Simplified (B2C) receipt or tax invoice to a VAT-registered customer (D12). */
export const INVOICE_KINDS = {
  SIMPLIFIED: '0200000',
  TAX: '0100000',
} as const satisfies Record<string, InvoiceSubtype>;

export const PAYMENT_METHODS = {
  CASH: 'cash',
  CARD: 'card',
  SPLIT: 'split',
} as const satisfies Record<string, PaymentMethod>;

/** Dine-in or takeaway (owner, 2026-12-15): the till asks for one on every sale, with no default. */
export const ORDER_TYPES = {
  DINE_IN: 'dine_in',
  TAKEAWAY: 'takeaway',
} as const satisfies Record<string, OrderType>;

export const MOVEMENT_TYPES = {
  SALE: 'sale',
  PURCHASE: 'purchase',
  ADJUSTMENT: 'adjustment',
  RETURN: 'return',
  // A voided purchase's quantities taken back out (owner, 2026-12-12).
  PURCHASE_VOID: 'purchase_void',
  // Production (owner, 2026-12-13, stage B): the ingredients a batch used, what it
  // made, and a voided batch undone (its ingredients back, its product out).
  PRODUCTION_OUT: 'production_out',
  PRODUCTION_IN: 'production_in',
  PRODUCTION_VOID: 'production_void',
  // Stock thrown away, with its reason (owner, 2026-12-14, stage C).
  WASTE: 'waste',
} as const satisfies Record<string, StockMovement['type']>;

/** Every movement type, in the order the reports list them. */
export const ALL_MOVEMENT_TYPES: readonly StockMovement['type'][] = Object.values(MOVEMENT_TYPES);

/** Why stock was thrown away, in the order the forms and the report show them (decision 5a). */
export const WASTE_REASONS = ['expired', 'spoiled', 'leftover', 'broken', 'other'] as const satisfies readonly WasteReason[];

export const isWasteReason = (value: unknown): value is WasteReason => WASTE_REASONS.some((r) => r === value);

/** What a product is (owner, 2026-12-01; see ProductKind). */
export const PRODUCT_KINDS = {
  STOCKED: 'stocked',
  DISH: 'dish',
  RAW: 'raw',
  // Made ahead from its recipe, kept and sold from stock (owner, 2026-12-13, stage B).
  PREPARED: 'prepared',
} as const satisfies Record<string, ProductKind>;

export const PRODUCT_KIND_VALUES: readonly ProductKind[] = Object.values(PRODUCT_KINDS);

/** Sold at the till and on invoices: everything but raw materials. */
export const isSellable = (product: { kind: ProductKind }): boolean => product.kind !== PRODUCT_KINDS.RAW;

/** Holds a stock balance (bought, counted, sold from stock): everything but dishes. */
export const holdsStock = (product: { kind: ProductKind }): boolean => product.kind !== PRODUCT_KINDS.DISH;

/**
 * Bought from suppliers: stocked products and raw materials. A dish holds no
 * stock, and a prepared product is made in the restaurant: production adds it
 * (owner, 2026-12-13, stage B).
 */
export const isPurchasable = (product: { kind: ProductKind }): boolean =>
  product.kind === PRODUCT_KINDS.STOCKED || product.kind === PRODUCT_KINDS.RAW;

/** Made from its recipe by a production batch (owner, 2026-12-13, stage B). */
export const isPrepared = (product: { kind: ProductKind }): boolean => product.kind === PRODUCT_KINDS.PREPARED;

/**
 * How many of the latest invoices, and of the latest purchases, the workspace
 * (GET /api/bootstrap) loads. The reports computed in the browser see no more;
 * the sales summary computed by the server sees everything (R6.1, 2026-12-01).
 */
export const WORKSPACE_LIST_LIMIT = 100;

/**
 * The most invoices one CSV file of the ledger holds (R6.4, owner's option a,
 * 2026-12-06): about two months at 900 a day. Past it the file holds the
 * oldest of them and the screen says how many were left out.
 */
export const INVOICE_EXPORT_LIMIT = 50_000;

export const VOUCHER_TYPES = {
  RECEIPT: 'receipt',
  PAYMENT: 'payment',
} as const satisfies Record<string, VoucherType>;

/** A shift is open until it is closed with the cash counted (owner, 2026-12-16). */
export const SHIFT_STATUSES = {
  OPEN: 'open',
  CLOSED: 'closed',
} as const satisfies Record<string, ShiftStatus>;

/** Cash taken out of the drawer (to the bank) or put in (more change) during a shift: not a voucher. */
export const SHIFT_MOVEMENT_KINDS = {
  WITHDRAWAL: 'withdrawal',
  DEPOSIT: 'deposit',
} as const satisfies Record<string, ShiftMovementKind>;

/**
 * What the audit log records (R3.4): `<entity>.<what happened>`. The entity
 * (the part before the dot) is what the row's entity_id points at. Every
 * financial or administrative change has one; held carts and sign-ins do not
 * (not documents; sign-ins have their own records).
 */
export const AUDIT_ACTIONS = {
  SALE: 'invoice.create',
  CREDIT_NOTE: 'credit_note.create',
  PURCHASE: 'purchase.create',
  PURCHASE_PAYMENT: 'purchase.pay',
  // Voided with a reason, never deleted (owner, 2026-12-12, option 2a).
  PURCHASE_VOID: 'purchase.void',
  VOUCHER: 'voucher.create',
  VOUCHER_VOID: 'voucher.void',
  STOCK_MOVEMENT: 'stock_movement.create',
  // Stock thrown away, with its reason (owner, 2026-12-14, stage C).
  STOCK_WASTE: 'stock_movement.waste',
  PRODUCT_CREATE: 'product.create',
  PRODUCT_UPDATE: 'product.update',
  PRODUCT_DELETE: 'product.delete',
  // Disabled and enabled again (owner, 2026-12-12); before that date product.delete only hid a product.
  PRODUCT_DEACTIVATE: 'product.deactivate',
  PRODUCT_ACTIVATE: 'product.activate',
  PRODUCT_IMPORT: 'product.import',
  CATEGORY_CREATE: 'category.create',
  CATEGORY_UPDATE: 'category.update',
  CATEGORY_DELETE: 'category.delete',
  CATEGORY_REORDER: 'category.reorder',
  // The till's order of the products (owner, 2026-12-12).
  PRODUCT_REORDER: 'product.reorder',
  // Units of measure (owner, 2026-12-13).
  UNIT_CREATE: 'unit.create',
  UNIT_UPDATE: 'unit.update',
  // Recipes and production (owner, 2026-12-13, stage B).
  RECIPE_UPDATE: 'recipe.update',
  PRODUCTION_CREATE: 'production.create',
  PRODUCTION_VOID: 'production.void',
  CUSTOMER_CREATE: 'customer.create',
  CUSTOMER_UPDATE: 'customer.update',
  SUPPLIER_CREATE: 'supplier.create',
  SUPPLIER_UPDATE: 'supplier.update',
  SETTINGS_UPDATE: 'settings.update',
  USER_CREATE: 'user.create',
  USER_UPDATE: 'user.update',
  USER_DELETE: 'user.delete',
  ROLE_CREATE: 'role.create',
  ROLE_UPDATE: 'role.update',
  ROLE_DELETE: 'role.delete',
  // Shifts (owner, 2026-12-16): the close records what was expected, counted and the difference.
  SHIFT_OPEN: 'shift.open',
  SHIFT_CLOSE: 'shift.close',
  SHIFT_CASH_MOVEMENT: 'shift.cash_movement',
  SHIFT_UPDATE: 'shift.update',
  SETUP: 'system.setup',
  // A copy of the whole database leaving the server (R8.6): who took one, and when.
  BACKUP_DOWNLOAD: 'backup.download',
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const AUDIT_ACTION_LIST: readonly AuditAction[] = Object.values(AUDIT_ACTIONS);

/** The pictures the server takes (the logo, products): their bytes must match the type. */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type ImageType = (typeof IMAGE_TYPES)[number];

/**
 * The restaurant's logo (owner, 2026-11-30). The settings screen reduces it
 * to the 80mm receipt's width (576 dots at 203 dpi) before sending it.
 */
export const LOGO_MAX_BYTES = 200 * 1024;
export const LOGO_MAX_WIDTH_PX = 576;

/**
 * A product's picture (owner, 2026-12-12): the browser crops it square and
 * shrinks it to about PRODUCT_IMAGE_TARGET_BYTES, so 200 products' pictures
 * load quickly on the till; the server refuses anything above the max.
 */
export const PRODUCT_IMAGE_SIZE_PX = 320;
export const PRODUCT_IMAGE_TARGET_BYTES = 30 * 1024;
export const PRODUCT_IMAGE_MAX_BYTES = 200 * 1024;

/** Standard KSA VAT rate in percent; 0 for zero-rated (Z) or exempt (E) items. */
export const STANDARD_VAT_RATE = 15;

/**
 * Backups (R8.6, owner 2026-12-06): downloaded by hand from the settings.
 * Hostinger keeps its own daily backups for about 7 days, so a copy at least
 * once a week covers what is older; the settings turn red after this many days.
 */
export const BACKUP_REMINDER_DAYS = 7;
