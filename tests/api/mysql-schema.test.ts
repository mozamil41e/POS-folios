import { sql, type Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrateDownAll, migrateToLatest, pendingMigrations } from '../../server/src/db/migrate.ts';
import { DEFAULT_ROLES, DEFAULT_SETTINGS } from '../../server/src/db/migrations/002-default-data.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { SQL_MODE } from '../../server/src/db/mysql.ts';
import { TABLE_COLUMNS } from '../../server/src/db/schema.ts';
import { createTestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer, type TestDatabase } from '../helpers/mysql.ts';

// R3.2: the MySQL / MariaDB schema, before the app uses it (R3.3). Needs a
// database server (DB_* variables): always in CI, optional locally.
// (These imports open no database: they are the migrations and plain types.)

type Db = Kysely<Record<string, never>>;

/** Columns that exist only in the MySQL schema until R3.3 starts writing them. */
const ADDED_IN_R3: Record<string, string[]> = {
  invoices: ['business_date'],
  purchases: ['business_date'],
  invoice_items: ['unit_cost'],
};

const OWN_TABLES = sql`TABLE_SCHEMA = DATABASE() AND TABLE_NAME NOT LIKE 'kysely%'`;

async function columnsOf(db: Db) {
  return (
    await sql<{ table: string; column: string; type: string; nullable: string; dflt: string | null; collation: string | null }>`
      SELECT TABLE_NAME AS \`table\`, COLUMN_NAME AS \`column\`, COLUMN_TYPE AS type, IS_NULLABLE AS nullable,
             COLUMN_DEFAULT AS dflt, COLLATION_NAME AS collation
      FROM information_schema.COLUMNS WHERE ${OWN_TABLES}
      ORDER BY TABLE_NAME, ORDINAL_POSITION
    `.execute(db)
  ).rows;
}

/** Everything that defines the schema, to compare one state with another. */
async function snapshot(db: Db) {
  const tables = (
    await sql<{ name: string; engine: string; collation: string }>`
      SELECT TABLE_NAME AS name, ENGINE AS engine, TABLE_COLLATION AS collation
      FROM information_schema.TABLES WHERE ${OWN_TABLES} ORDER BY TABLE_NAME
    `.execute(db)
  ).rows;
  const indexes = (
    await sql<{ table: string; name: string; seq: number; column: string; nonUnique: number }>`
      SELECT TABLE_NAME AS \`table\`, INDEX_NAME AS name, SEQ_IN_INDEX AS seq, COLUMN_NAME AS \`column\`, NON_UNIQUE AS nonUnique
      FROM information_schema.STATISTICS WHERE ${OWN_TABLES}
      ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX
    `.execute(db)
  ).rows;
  const foreignKeys = await foreignKeysOf(db);
  const checks = (
    await sql<{ name: string; clause: string }>`
      SELECT CONSTRAINT_NAME AS name, CHECK_CLAUSE AS clause
      FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() ORDER BY CONSTRAINT_NAME
    `.execute(db)
  ).rows;
  return { tables, columns: await columnsOf(db), indexes, foreignKeys, checks };
}

/** Sorted here, not in SQL: MariaDB orders information_schema names case-insensitively ('_' after 's'). */
const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

async function foreignKeysOf(db: Db) {
  return (
    await sql<{ name: string; table: string; references: string; onDelete: string }>`
      SELECT CONSTRAINT_NAME AS name, TABLE_NAME AS \`table\`, REFERENCED_TABLE_NAME AS \`references\`, DELETE_RULE AS onDelete
      FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE()
    `.execute(db)
  ).rows.sort(byName);
}

const server = testServer();

describe.skipIf(!server)('schema v1 on MySQL / MariaDB (R3.2)', () => {
  let t: TestDatabase<Record<string, never>>;
  let applied: string[];

  beforeAll(async () => {
    if (!server) throw new Error('no database server');
    t = await createTestDatabase(server);
    applied = await migrateToLatest(t.kysely);
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('applies every migration once, in order', async () => {
    expect(applied).toEqual(Object.keys(MIGRATIONS));
    expect(await migrateToLatest(t.kysely)).toEqual([]);
    expect(await pendingMigrations(t.kysely)).toEqual([]);
  });

  it('has exactly the tables and columns the code knows, plus the R3 additions', async () => {
    const actual: Record<string, string[]> = {};
    for (const c of await columnsOf(t.kysely)) (actual[c.table] ??= []).push(c.column);
    const expected = Object.fromEntries(
      Object.entries(TABLE_COLUMNS).map(([table, columns]) => [table, [...columns, ...(ADDED_IN_R3[table] ?? [])].sort()])
    );
    expect(Object.fromEntries(Object.entries(actual).map(([table, columns]) => [table, [...columns].sort()]))).toEqual(expected);
  });

  it('uses the agreed types: InnoDB, no floating point, DECIMAL money, UTC times, exact codes', async () => {
    const { tables, columns } = await snapshot(t.kysely);
    expect(tables.filter((x) => x.engine !== 'InnoDB' || x.collation !== 'utf8mb4_unicode_ci')).toEqual([]);
    expect(columns.filter((c) => /float|double|real/i.test(c.type))).toEqual([]);
    // Every time stamp is DATETIME(3); dates without a time are DATE.
    expect(columns.filter((c) => c.column.endsWith('_at') && c.type !== 'datetime(3)')).toEqual([]);
    expect(columns.filter((c) => c.collation && !['utf8mb4_unicode_ci', 'utf8mb4_bin'].includes(c.collation))).toEqual([]);

    const typeOf = (table: string, column: string) => columns.find((c) => c.table === table && c.column === column)?.type;
    const collationOf = (table: string, column: string) => columns.find((c) => c.table === table && c.column === column)?.collation;
    expect({
      grand_total: typeOf('invoices', 'grand_total'),
      amount: typeOf('vouchers', 'amount'),
      cost_price: typeOf('products', 'cost_price'),
      unit_cost: typeOf('invoice_items', 'unit_cost'),
      stock_qty: typeOf('products', 'stock_qty'),
      qty: typeOf('invoice_items', 'qty'),
      tax_rate: typeOf('products', 'tax_rate'),
      voucher_date: typeOf('vouchers', 'voucher_date'),
      expiry_date: typeOf('products', 'expiry_date'),
      business_date: typeOf('invoices', 'business_date'),
    }).toEqual({
      grand_total: 'decimal(12,2)',
      amount: 'decimal(12,2)',
      cost_price: 'decimal(14,6)',
      unit_cost: 'decimal(14,6)',
      stock_qty: 'decimal(14,3)',
      qty: 'decimal(14,3)',
      tax_rate: 'decimal(5,2)',
      voucher_date: 'date',
      expiry_date: 'date',
      business_date: 'date',
    });
    expect({
      sku: collationOf('products', 'sku'),
      invoice_number: collationOf('invoices', 'invoice_number'),
      email: collationOf('users', 'email'),
      name_key: collationOf('categories', 'name_key'),
      payment_method: collationOf('invoices', 'payment_method'),
      name_ar: collationOf('products', 'name_ar'),
      notes: collationOf('vouchers', 'notes'),
    }).toEqual({
      sku: 'utf8mb4_bin',
      invoice_number: 'utf8mb4_bin',
      email: 'utf8mb4_bin',
      name_key: 'utf8mb4_bin',
      payment_method: 'utf8mb4_bin',
      name_ar: 'utf8mb4_unicode_ci',
      notes: 'utf8mb4_unicode_ci',
    });
  });

  it('links every relationship with a foreign key', async () => {
    expect(await foreignKeysOf(t.kysely)).toEqual([
      { name: 'fk_held_carts_customer', table: 'held_carts', references: 'customers', onDelete: 'SET NULL' },
      { name: 'fk_idempotency_keys_user', table: 'idempotency_keys', references: 'users', onDelete: 'CASCADE' },
      { name: 'fk_invoice_items_invoice', table: 'invoice_items', references: 'invoices', onDelete: 'RESTRICT' },
      { name: 'fk_invoice_items_product', table: 'invoice_items', references: 'products', onDelete: 'RESTRICT' },
      { name: 'fk_invoices_customer', table: 'invoices', references: 'customers', onDelete: 'RESTRICT' },
      { name: 'fk_products_category', table: 'products', references: 'categories', onDelete: 'SET NULL' },
      { name: 'fk_purchase_items_product', table: 'purchase_items', references: 'products', onDelete: 'RESTRICT' },
      { name: 'fk_purchase_items_purchase', table: 'purchase_items', references: 'purchases', onDelete: 'RESTRICT' },
      { name: 'fk_purchases_supplier', table: 'purchases', references: 'suppliers', onDelete: 'RESTRICT' },
      { name: 'fk_stock_movements_product', table: 'stock_movements', references: 'products', onDelete: 'RESTRICT' },
      { name: 'fk_user_sessions_user', table: 'user_sessions', references: 'users', onDelete: 'CASCADE' },
      { name: 'fk_users_role', table: 'users', references: 'roles', onDelete: 'RESTRICT' },
      { name: 'fk_vouchers_voided_by', table: 'vouchers', references: 'users', onDelete: 'SET NULL' },
    ]);
  });

  it('starts with the same four roles and settings row that the SQLite schema creates today', async () => {
    const roles = (
      await sql<{ slug: string; name_ar: string; name_en: string; description_ar: string; description_en: string; permissions_json: string; is_system: number }>`
        SELECT slug, name_ar, name_en, description_ar, description_en, permissions_json, is_system FROM roles ORDER BY id
      `.execute(t.kysely)
    ).rows;
    const settings = (await sql<Record<string, unknown>>`SELECT * FROM organization_settings`.execute(t.kysely)).rows;
    const readable = (list: Array<{ permissions_json: string }>) =>
      list.map(({ permissions_json, ...rest }) => ({ ...rest, permissions: JSON.parse(permissions_json) as unknown }));

    const sqlite = await createTestApp({ demoData: false });
    try {
      const sqliteRoles = sqlite.db
        .prepare('SELECT slug, name_ar, name_en, description_ar, description_en, permissions_json, is_system FROM roles ORDER BY id')
        .all() as Array<{ permissions_json: string }>;
      const sqliteSettings = sqlite.db.prepare('SELECT * FROM organization_settings').all();
      expect(readable(roles)).toEqual(readable(sqliteRoles));
      expect(settings).toEqual(sqliteSettings);
    } finally {
      sqlite.cleanup();
    }
    expect(roles.map((r) => r.slug)).toEqual(DEFAULT_ROLES.map((r) => r.slug));
    expect(settings).toEqual([DEFAULT_SETTINGS]);
  });

  describe('constraints', () => {
    const product = (sku: string, stock = 5, taxCategory = 'S') =>
      sql`
        INSERT INTO products (sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, cost_price, sell_price,
                              tax_category, stock_qty, created_at, updated_at)
        VALUES (${sku}, 'شاي 🍵', 'Tea', '', '', 'كوب', 'cup', 2.5, 5, ${taxCategory}, ${stock}, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))
      `.execute(t.kysely);
    const invoice = (number: string, values: { method?: string; total?: number } = {}) =>
      sql`
        INSERT INTO invoices (uuid, invoice_number, payment_method, subtotal, vat_total, grand_total, created_at, business_date)
        VALUES (UUID(), ${number}, ${values.method ?? 'cash'}, 0, 0, ${values.total ?? 0}, UTC_TIMESTAMP(3), '2026-11-28')
      `.execute(t.kysely);
    const idOf = async (table: 'products' | 'invoices', column: 'sku' | 'invoice_number', value: string) =>
      (await sql<{ id: number }>`SELECT id FROM ${sql.table(table)} WHERE ${sql.ref(column)} = ${value}`.execute(t.kysely)).rows[0].id;

    it('run in strict mode on both engines: too long is refused, never cut', async () => {
      const { rows } = await sql<{ mode: string }>`SELECT @@SESSION.sql_mode AS mode`.execute(t.kysely);
      expect(rows[0].mode.split(',').sort()).toEqual(expect.arrayContaining(SQL_MODE.split(',')));
      await expect(product('X'.repeat(65))).rejects.toThrow(/Data too long/i);
    });

    it('compare SKUs exactly: ABC and abc are two products, ABC twice is refused', async () => {
      await product('ABC-1');
      await product('abc-1');
      await expect(product('ABC-1')).rejects.toThrow(/Duplicate entry/i);
    });

    it('refuse stock below zero and unknown codes', async () => {
      await expect(product('NEG-1', -1)).rejects.toThrow(/chk_products_stock_qty/);
      await expect(product('TAX-1', 1, 'X')).rejects.toThrow(/chk_products_tax_category/);
      await expect(invoice('INV-BAD-1', { method: 'bitcoin' })).rejects.toThrow(/chk_invoices_payment_method/);
    });

    it('keep amounts exact: 0.1 + 0.2 is stored as 0.30', async () => {
      await invoice('INV-SUM-1', { total: 0.1 + 0.2 });
      const { rows } = await sql<{ total: number }>`SELECT grand_total AS total FROM invoices WHERE invoice_number = 'INV-SUM-1'`.execute(t.kysely);
      expect(rows[0].total).toBe(0.3);
    });

    it('refuse an invoice line for an unknown product, or with no quantity', async () => {
      await product('LINE-1');
      await invoice('INV-LINE-1');
      const productId = await idOf('products', 'sku', 'LINE-1');
      const invoiceId = await idOf('invoices', 'invoice_number', 'INV-LINE-1');
      const line = (pid: number, qty: number) =>
        sql`
          INSERT INTO invoice_items (invoice_id, product_id, sku, name_ar, name_en, unit_ar, qty, unit_price, tax_rate,
                                     line_subtotal, line_vat, line_total, unit_cost)
          VALUES (${invoiceId}, ${pid}, 'LINE-1', 'x', 'x', 'x', ${qty}, 5, 15, 5, 0.75, 5.75, 2.5)
        `.execute(t.kysely);
      await expect(line(999_999, 1)).rejects.toThrow(/fk_invoice_items_product/);
      await expect(line(productId, 0)).rejects.toThrow(/chk_invoice_items_qty/);
      await line(productId, 2);
    });

    it('never delete a product that has stock movements', async () => {
      await product('MOVE-1');
      const productId = await idOf('products', 'sku', 'MOVE-1');
      await sql`
        INSERT INTO stock_movements (product_id, type, qty_delta, balance_after, reference_no, created_at)
        VALUES (${productId}, 'purchase', 5, 5, 'PO-TEST', UTC_TIMESTAMP(3))
      `.execute(t.kysely);
      await expect(sql`DELETE FROM products WHERE id = ${productId}`.execute(t.kysely)).rejects.toThrow(/fk_stock_movements_product/);
    });

    it('deleting a user removes its sessions and clears "voided by" on its vouchers', async () => {
      await sql`
        INSERT INTO users (full_name, email, password_hash, role, role_id, created_at)
        SELECT 'Temp', 'temp@schema.test', 'x', 'cashier', id, UTC_TIMESTAMP(3) FROM roles WHERE slug = 'cashier'
      `.execute(t.kysely);
      const { rows } = await sql<{ id: number }>`SELECT id FROM users WHERE email = 'temp@schema.test'`.execute(t.kysely);
      const userId = rows[0].id;
      await sql`
        INSERT INTO user_sessions (user_id, token_hash, expires_at, created_at)
        VALUES (${userId}, REPEAT('a', 64), UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))
      `.execute(t.kysely);
      await sql`
        INSERT INTO vouchers (voucher_number, voucher_type, party_name, amount, voucher_date, created_at, status, void_reason, voided_at, voided_by)
        VALUES ('RCV-TEST-1', 'receipt', 'x', 10, '2026-11-28', UTC_TIMESTAMP(3), 'void', 'test', UTC_TIMESTAMP(3), ${userId})
      `.execute(t.kysely);

      await sql`DELETE FROM users WHERE id = ${userId}`.execute(t.kysely);
      const sessions = (await sql<{ n: number }>`SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ${userId}`.execute(t.kysely)).rows[0].n;
      const voucher = (await sql<{ by: number | null; status: string }>`SELECT voided_by AS \`by\`, status FROM vouchers WHERE voucher_number = 'RCV-TEST-1'`.execute(t.kysely)).rows[0];
      expect({ sessions: Number(sessions), voucher }).toEqual({ sessions: 0, voucher: { by: null, status: 'void' } });
    });
  });
});

describe.skipIf(!server)('schema migrations undo and redo (R3.2)', () => {
  let t: TestDatabase<Record<string, never>>;

  beforeAll(async () => {
    if (!server) throw new Error('no database server');
    t = await createTestDatabase(server);
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('up, down, up gives the same schema, and down leaves no table behind', async () => {
    await migrateToLatest(t.kysely);
    const first = await snapshot(t.kysely);
    expect(first.tables).toHaveLength(Object.keys(TABLE_COLUMNS).length);

    expect(await migrateDownAll(t.kysely)).toEqual(Object.keys(MIGRATIONS).reverse());
    const empty = await snapshot(t.kysely);
    expect({ tables: empty.tables, foreignKeys: empty.foreignKeys, checks: empty.checks }).toEqual({ tables: [], foreignKeys: [], checks: [] });

    expect(await migrateToLatest(t.kysely)).toEqual(Object.keys(MIGRATIONS));
    expect(await snapshot(t.kysely)).toEqual(first);
  });
});
