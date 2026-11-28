import { sql, type Kysely } from 'kysely';

/**
 * Schema v1 on MySQL / MariaDB (R3.2, owner's option a): the 18 tables of the
 * SQLite schema in src/server/db.ts, with the same table and column names so
 * the switch (R3.3) needs no repository rewrite. The restaurant model (R5) and
 * the audit columns (R3.4) come in later migrations.
 *
 * What changes against SQLite:
 * - money DECIMAL(12,2), unit costs DECIMAL(14,6), tax rates DECIMAL(5,2),
 *   quantities DECIMAL(14,3) (whole numbers are still the rule in validation);
 * - times DATETIME(3) in UTC; voucher and expiry dates DATE;
 * - machine codes (SKU, document numbers, hashes, enumerations, email,
 *   category key) compare exactly (utf8mb4_bin, owner's option a); human text
 *   uses utf8mb4_unicode_ci, which MySQL and MariaDB both have;
 * - a foreign key for every relationship: financial documents RESTRICT
 *   (SQLite had ON DELETE CASCADE on three of them), sessions and
 *   idempotency keys go with their user, "voided by" is cleared when a user is
 *   hard-deleted (still allowed, owner 2026-11-25, revisited in R3.4);
 * - CHECK constraints that repeat the validation rules: stock never below 0,
 *   line quantities above 0, no negative amounts, known codes only;
 * - two new columns, filled from R3.3: business_date (Riyadh date) on invoices
 *   and purchases, unit_cost (cost at the moment of sale) on invoice items.
 *
 * Free text without a length rule today (role descriptions, supplier invoice
 * number, purchase notes) is TEXT, so no input that is valid today fails.
 * Constraint names are unique per database, as MySQL requires.
 * MySQL runs DDL outside transactions: down() drops IF EXISTS, so a half-done
 * up() can be undone.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

const CREATE: string[] = [
  `CREATE TABLE roles (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    slug VARCHAR(80) ${CODE} NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    description_ar TEXT NOT NULL DEFAULT (''),
    description_en TEXT NOT NULL DEFAULT (''),
    permissions_json TEXT NOT NULL,
    is_system TINYINT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_roles_slug (slug),
    CONSTRAINT chk_roles_is_system CHECK (is_system IN (0, 1))
  ) ${TABLE}`,

  `CREATE TABLE users (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(160) ${CODE} NOT NULL,
    phone VARCHAR(30) NOT NULL DEFAULT '',
    password_hash VARCHAR(255) ${CODE} NOT NULL,
    role VARCHAR(80) ${CODE} NOT NULL DEFAULT 'cashier',
    role_id BIGINT UNSIGNED NULL,
    is_active TINYINT NOT NULL DEFAULT 1,
    last_login_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_users_email (email),
    KEY idx_users_role (role_id),
    CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
    CONSTRAINT chk_users_is_active CHECK (is_active IN (0, 1))
  ) ${TABLE}`,

  `CREATE TABLE user_sessions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    token_hash VARCHAR(64) ${CODE} NOT NULL,
    expires_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_user_sessions_token (token_hash),
    KEY idx_user_sessions_user (user_id),
    KEY idx_user_sessions_expires (expires_at),
    CONSTRAINT fk_user_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE}`,

  `CREATE TABLE idempotency_keys (
    user_id BIGINT UNSIGNED NOT NULL,
    idem_key VARCHAR(100) ${CODE} NOT NULL,
    endpoint VARCHAR(100) ${CODE} NOT NULL,
    request_hash VARCHAR(64) ${CODE} NOT NULL,
    resource_id BIGINT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (user_id, idem_key),
    KEY idx_idempotency_keys_created (created_at),
    CONSTRAINT fk_idempotency_keys_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  ) ${TABLE}`,

  // Sign-in takes any email today; an address longer than 255 cannot belong
  // to an account (160 at most), and R3.3 answers it without recording it.
  `CREATE TABLE login_attempts (
    email VARCHAR(255) ${CODE} NOT NULL,
    failed_count INT UNSIGNED NOT NULL DEFAULT 0,
    window_started_at DATETIME(3) NOT NULL,
    locked_until DATETIME(3) NULL,
    PRIMARY KEY (email)
  ) ${TABLE}`,

  `CREATE TABLE organization_settings (
    id TINYINT UNSIGNED NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    vat_number VARCHAR(20) NOT NULL,
    cr_number VARCHAR(30) NOT NULL,
    street_ar VARCHAR(120) NOT NULL,
    building_no VARCHAR(20) NOT NULL,
    city_ar VARCHAR(60) NOT NULL,
    postal_code VARCHAR(20) NOT NULL,
    country_code VARCHAR(2) ${CODE} NOT NULL DEFAULT 'SA',
    public_base_url VARCHAR(300) NOT NULL DEFAULT '',
    thermal_width_mm SMALLINT UNSIGNED NOT NULL DEFAULT 80,
    auto_print_receipt TINYINT NOT NULL DEFAULT 0,
    font_size VARCHAR(10) ${CODE} NOT NULL DEFAULT 'medium',
    table_page_size SMALLINT UNSIGNED NOT NULL DEFAULT 10,
    PRIMARY KEY (id),
    CONSTRAINT chk_settings_single_row CHECK (id = 1),
    CONSTRAINT chk_settings_thermal_width CHECK (thermal_width_mm IN (58, 80)),
    CONSTRAINT chk_settings_auto_print CHECK (auto_print_receipt IN (0, 1)),
    CONSTRAINT chk_settings_font_size CHECK (font_size IN ('small', 'medium', 'large')),
    CONSTRAINT chk_settings_page_size CHECK (table_page_size IN (5, 10, 20, 50))
  ) ${TABLE}`,

  // name_key: the normalised name (trimmed, single spaces, lower case) that
  // makes the category unique; lower-casing can lengthen text, hence 120.
  `CREATE TABLE categories (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name_ar VARCHAR(60) NOT NULL,
    name_en VARCHAR(60) NOT NULL,
    name_key VARCHAR(120) ${CODE} NOT NULL,
    sort_order INT NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_categories_name_key (name_key)
  ) ${TABLE}`,

  `CREATE TABLE products (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    sku VARCHAR(64) ${CODE} NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    category_ar VARCHAR(60) NOT NULL,
    category_en VARCHAR(60) NOT NULL,
    unit_ar VARCHAR(30) NOT NULL,
    unit_en VARCHAR(30) NOT NULL,
    cost_price DECIMAL(14,6) NOT NULL,
    sell_price DECIMAL(12,2) NOT NULL,
    tax_rate DECIMAL(5,2) NOT NULL DEFAULT 15,
    tax_category VARCHAR(1) ${CODE} NOT NULL DEFAULT 'S',
    stock_qty DECIMAL(14,3) NOT NULL DEFAULT 0,
    min_stock_alert DECIMAL(14,3) NOT NULL DEFAULT 10,
    expiry_date DATE NULL,
    active TINYINT NOT NULL DEFAULT 1,
    created_at DATETIME(3) NOT NULL,
    updated_at DATETIME(3) NOT NULL,
    category_id BIGINT UNSIGNED NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_products_sku (sku),
    KEY idx_products_category (category_id),
    KEY idx_products_active (active, id),
    CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories (id) ON DELETE SET NULL,
    CONSTRAINT chk_products_cost_price CHECK (cost_price >= 0),
    CONSTRAINT chk_products_sell_price CHECK (sell_price >= 0),
    CONSTRAINT chk_products_tax_rate CHECK (tax_rate BETWEEN 0 AND 100),
    CONSTRAINT chk_products_tax_category CHECK (tax_category IN ('S', 'Z', 'E')),
    CONSTRAINT chk_products_stock_qty CHECK (stock_qty >= 0),
    CONSTRAINT chk_products_min_stock CHECK (min_stock_alert >= 0),
    CONSTRAINT chk_products_active CHECK (active IN (0, 1))
  ) ${TABLE}`,

  `CREATE TABLE stock_movements (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    product_id BIGINT UNSIGNED NOT NULL,
    type VARCHAR(20) ${CODE} NOT NULL,
    qty_delta DECIMAL(14,3) NOT NULL,
    balance_after DECIMAL(14,3) NOT NULL,
    reference_no VARCHAR(60) ${CODE} NOT NULL,
    notes VARCHAR(300) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_stock_movements_product (product_id, created_at),
    KEY idx_stock_movements_created (created_at),
    CONSTRAINT fk_stock_movements_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
    CONSTRAINT chk_stock_movements_type CHECK (type IN ('sale', 'purchase', 'adjustment', 'return')),
    CONSTRAINT chk_stock_movements_balance CHECK (balance_after >= 0)
  ) ${TABLE}`,

  `CREATE TABLE customers (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    vat_number VARCHAR(20) NOT NULL DEFAULT '',
    cr_number VARCHAR(30) NOT NULL DEFAULT '',
    address_ar VARCHAR(300) NOT NULL DEFAULT '',
    phone VARCHAR(30) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id)
  ) ${TABLE}`,

  `CREATE TABLE suppliers (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    vat_number VARCHAR(20) NOT NULL DEFAULT '',
    cr_number VARCHAR(30) NOT NULL DEFAULT '',
    phone VARCHAR(30) NOT NULL DEFAULT '',
    email VARCHAR(160) NOT NULL DEFAULT '',
    address_ar VARCHAR(300) NOT NULL DEFAULT '',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id)
  ) ${TABLE}`,

  // Credit notes copy the amounts of their invoice as positive values; the
  // document type (381) tells them apart.
  `CREATE TABLE invoices (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    uuid VARCHAR(36) ${CODE} NOT NULL,
    invoice_number VARCHAR(30) ${CODE} NOT NULL,
    invoice_type_code VARCHAR(3) ${CODE} NOT NULL DEFAULT '388',
    invoice_subtype VARCHAR(7) ${CODE} NOT NULL DEFAULT '0200000',
    payment_method VARCHAR(10) ${CODE} NOT NULL DEFAULT 'cash',
    cash_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    card_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    customer_id BIGINT UNSIGNED NULL,
    customer_name VARCHAR(120) NOT NULL DEFAULT '',
    customer_vat VARCHAR(20) NOT NULL DEFAULT '',
    subtotal DECIMAL(12,2) NOT NULL,
    discount_total DECIMAL(12,2) NOT NULL DEFAULT 0,
    vat_total DECIMAL(12,2) NOT NULL,
    grand_total DECIMAL(12,2) NOT NULL,
    related_invoice_number VARCHAR(30) ${CODE} NULL,
    created_at DATETIME(3) NOT NULL,
    business_date DATE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_invoices_uuid (uuid),
    UNIQUE KEY uq_invoices_number (invoice_number),
    KEY idx_invoices_customer (customer_id),
    KEY idx_invoices_created (created_at),
    KEY idx_invoices_business_date (business_date),
    KEY idx_invoices_related (related_invoice_number),
    CONSTRAINT fk_invoices_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE RESTRICT,
    CONSTRAINT chk_invoices_type CHECK (invoice_type_code IN ('388', '381')),
    CONSTRAINT chk_invoices_subtype CHECK (invoice_subtype IN ('0200000', '0100000')),
    CONSTRAINT chk_invoices_payment_method CHECK (payment_method IN ('cash', 'card', 'split')),
    CONSTRAINT chk_invoices_amounts CHECK (
      cash_amount >= 0 AND card_amount >= 0 AND subtotal >= 0 AND discount_total >= 0
      AND vat_total >= 0 AND grand_total >= 0
    )
  ) ${TABLE}`,

  `CREATE TABLE invoice_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    invoice_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    sku VARCHAR(64) ${CODE} NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    unit_ar VARCHAR(30) NOT NULL,
    qty DECIMAL(14,3) NOT NULL,
    unit_price DECIMAL(12,2) NOT NULL,
    discount DECIMAL(12,2) NOT NULL DEFAULT 0,
    tax_rate DECIMAL(5,2) NOT NULL,
    tax_category VARCHAR(1) ${CODE} NOT NULL DEFAULT 'S',
    line_subtotal DECIMAL(12,2) NOT NULL,
    line_vat DECIMAL(12,2) NOT NULL,
    line_total DECIMAL(12,2) NOT NULL,
    unit_cost DECIMAL(14,6) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_invoice_items_invoice (invoice_id),
    KEY idx_invoice_items_product (product_id),
    CONSTRAINT fk_invoice_items_invoice FOREIGN KEY (invoice_id) REFERENCES invoices (id) ON DELETE RESTRICT,
    CONSTRAINT fk_invoice_items_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
    CONSTRAINT chk_invoice_items_qty CHECK (qty > 0),
    CONSTRAINT chk_invoice_items_tax_category CHECK (tax_category IN ('S', 'Z', 'E')),
    CONSTRAINT chk_invoice_items_amounts CHECK (
      unit_price >= 0 AND discount >= 0 AND tax_rate >= 0 AND line_subtotal >= 0
      AND line_vat >= 0 AND line_total >= 0 AND unit_cost >= 0
    )
  ) ${TABLE}`,

  `CREATE TABLE held_carts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    label VARCHAR(60) NOT NULL,
    items_json MEDIUMTEXT NOT NULL,
    discount DECIMAL(12,2) NOT NULL DEFAULT 0,
    customer_id BIGINT UNSIGNED NULL,
    invoice_subtype VARCHAR(7) ${CODE} NOT NULL DEFAULT '0200000',
    created_at DATETIME(3) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_held_carts_customer (customer_id),
    CONSTRAINT fk_held_carts_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
    CONSTRAINT chk_held_carts_discount CHECK (discount >= 0),
    CONSTRAINT chk_held_carts_subtype CHECK (invoice_subtype IN ('0200000', '0100000'))
  ) ${TABLE}`,

  `CREATE TABLE purchases (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    purchase_number VARCHAR(30) ${CODE} NOT NULL,
    supplier_id BIGINT UNSIGNED NOT NULL,
    supplier_name VARCHAR(120) NOT NULL,
    supplier_vat VARCHAR(20) NOT NULL DEFAULT '',
    supplier_invoice_no TEXT NOT NULL DEFAULT (''),
    payment_status VARCHAR(10) ${CODE} NOT NULL DEFAULT 'paid',
    paid_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
    subtotal DECIMAL(12,2) NOT NULL,
    vat_total DECIMAL(12,2) NOT NULL,
    grand_total DECIMAL(12,2) NOT NULL,
    notes TEXT NOT NULL DEFAULT (''),
    received_at DATETIME(3) NOT NULL,
    created_at DATETIME(3) NOT NULL,
    business_date DATE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_purchases_number (purchase_number),
    KEY idx_purchases_supplier (supplier_id),
    KEY idx_purchases_received (received_at),
    KEY idx_purchases_business_date (business_date),
    CONSTRAINT fk_purchases_supplier FOREIGN KEY (supplier_id) REFERENCES suppliers (id) ON DELETE RESTRICT,
    CONSTRAINT chk_purchases_payment_status CHECK (payment_status IN ('paid', 'credit', 'partial')),
    CONSTRAINT chk_purchases_amounts CHECK (paid_amount >= 0 AND subtotal >= 0 AND vat_total >= 0 AND grand_total >= 0)
  ) ${TABLE}`,

  `CREATE TABLE purchase_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    purchase_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    sku VARCHAR(64) ${CODE} NOT NULL,
    name_ar VARCHAR(120) NOT NULL,
    name_en VARCHAR(120) NOT NULL,
    qty DECIMAL(14,3) NOT NULL,
    unit_cost DECIMAL(14,6) NOT NULL,
    tax_rate DECIMAL(5,2) NOT NULL DEFAULT 15,
    line_subtotal DECIMAL(12,2) NOT NULL,
    line_vat DECIMAL(12,2) NOT NULL,
    line_total DECIMAL(12,2) NOT NULL,
    PRIMARY KEY (id),
    KEY idx_purchase_items_purchase (purchase_id),
    KEY idx_purchase_items_product (product_id),
    CONSTRAINT fk_purchase_items_purchase FOREIGN KEY (purchase_id) REFERENCES purchases (id) ON DELETE RESTRICT,
    CONSTRAINT fk_purchase_items_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
    CONSTRAINT chk_purchase_items_qty CHECK (qty > 0),
    CONSTRAINT chk_purchase_items_tax_rate CHECK (tax_rate IN (0, 15)),
    CONSTRAINT chk_purchase_items_amounts CHECK (unit_cost >= 0 AND line_subtotal >= 0 AND line_vat >= 0 AND line_total >= 0)
  ) ${TABLE}`,

  `CREATE TABLE vouchers (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    voucher_number VARCHAR(30) ${CODE} NOT NULL,
    voucher_type VARCHAR(10) ${CODE} NOT NULL,
    payment_channel VARCHAR(10) ${CODE} NOT NULL DEFAULT 'cash',
    party_name VARCHAR(120) NOT NULL,
    category VARCHAR(60) NOT NULL DEFAULT '',
    amount DECIMAL(12,2) NOT NULL,
    notes VARCHAR(300) NOT NULL DEFAULT '',
    voucher_date DATE NOT NULL,
    created_at DATETIME(3) NOT NULL,
    status VARCHAR(10) ${CODE} NOT NULL DEFAULT 'active',
    void_reason VARCHAR(300) NOT NULL DEFAULT '',
    voided_at DATETIME(3) NULL,
    voided_by BIGINT UNSIGNED NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_vouchers_number (voucher_number),
    KEY idx_vouchers_date (voucher_date),
    KEY idx_vouchers_voided_by (voided_by),
    CONSTRAINT fk_vouchers_voided_by FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE SET NULL,
    CONSTRAINT chk_vouchers_type CHECK (voucher_type IN ('receipt', 'payment')),
    CONSTRAINT chk_vouchers_channel CHECK (payment_channel IN ('cash', 'bank')),
    CONSTRAINT chk_vouchers_amount CHECK (amount > 0),
    CONSTRAINT chk_vouchers_status CHECK (status IN ('active', 'void'))
  ) ${TABLE}`,

  // Atomic yearly document numbering (R1.8), inside the document's transaction.
  // last_value is a reserved word in MySQL 8+ (the LAST_VALUE window function):
  // hand-written SQL must quote it; Kysely quotes every identifier by itself.
  `CREATE TABLE document_sequences (
    doc_type VARCHAR(10) ${CODE} NOT NULL,
    period_year SMALLINT UNSIGNED NOT NULL,
    \`last_value\` INT UNSIGNED NOT NULL DEFAULT 0,
    PRIMARY KEY (doc_type, period_year)
  ) ${TABLE}`,
];

/** Children before parents. */
const DROP_ORDER = [
  'document_sequences',
  'vouchers',
  'purchase_items',
  'purchases',
  'held_carts',
  'invoice_items',
  'invoices',
  'suppliers',
  'customers',
  'stock_movements',
  'products',
  'categories',
  'organization_settings',
  'login_attempts',
  'idempotency_keys',
  'user_sessions',
  'users',
  'roles',
];

export async function up(db: Kysely<unknown>): Promise<void> {
  // Fixed DDL text from this file, never user input.
  for (const statement of CREATE) await sql.raw(statement).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const table of DROP_ORDER) await sql.raw(`DROP TABLE IF EXISTS ${table}`).execute(db);
}

export const TABLES_V1 = [...DROP_ORDER].reverse();
