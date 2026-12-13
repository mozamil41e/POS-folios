import { sql, type Kysely } from 'kysely';

/**
 * Buying in a unit, and the cost each stock movement had (owner, 2026-12-13,
 * stage A).
 * - purchase_items: the unit it was bought in (unit_id, with its names as on
 *   the invoice), the quantity in that unit (unit_qty), the base units in one
 *   (unit_factor: fixed, or the actual quantity received over unit_qty) and
 *   its price as the supplier's invoice shows it (unit_price). `qty` stays
 *   what entered stock, in the product's base unit, and `unit_cost` its cost
 *   per base unit before VAT, so every report and the purchase void read the
 *   lines as before. Lines from before stay as they are: no unit, meaning the
 *   base unit.
 * - stock_movements.unit_cost: the cost per base unit when the movement was
 *   made (decision 1's history), filled from now on. Older movements leave it
 *   empty: their cost was not kept, and is not guessed.
 *
 * Adds columns only (not `destructive`); each step checks whether it is done.
 */

async function hasColumn(db: Kysely<unknown>, table: string, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasForeignKey(db: Kysely<unknown>, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasIndex(db: Kysely<unknown>, table: string, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND INDEX_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasCheck(db: Kysely<unknown>, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasColumn(db, 'purchase_items', 'unit_id'))) {
    // One statement: the columns, their rules, the index and the foreign key arrive together or not at all.
    await sql
      .raw(
        `ALTER TABLE purchase_items
          ADD COLUMN unit_id BIGINT UNSIGNED NULL,
          ADD COLUMN unit_ar VARCHAR(30) NOT NULL DEFAULT '',
          ADD COLUMN unit_en VARCHAR(30) NOT NULL DEFAULT '',
          ADD COLUMN unit_qty DECIMAL(14,3) NULL,
          ADD COLUMN unit_factor DECIMAL(14,6) NULL,
          ADD COLUMN unit_price DECIMAL(12,2) NULL,
          ADD KEY idx_purchase_items_unit (unit_id),
          ADD CONSTRAINT fk_purchase_items_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE RESTRICT,
          ADD CONSTRAINT chk_purchase_items_unit CHECK (
            (unit_qty IS NULL OR unit_qty > 0) AND (unit_factor IS NULL OR unit_factor > 0) AND (unit_price IS NULL OR unit_price >= 0)
          )`
      )
      .execute(db);
  }
  if (!(await hasColumn(db, 'stock_movements', 'unit_cost'))) {
    await sql
      .raw(
        `ALTER TABLE stock_movements
          ADD COLUMN unit_cost DECIMAL(14,6) NULL,
          ADD CONSTRAINT chk_stock_movements_unit_cost CHECK (unit_cost IS NULL OR unit_cost >= 0)`
      )
      .execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  if (await hasCheck(db, 'chk_stock_movements_unit_cost')) {
    await sql.raw('ALTER TABLE stock_movements DROP CONSTRAINT chk_stock_movements_unit_cost').execute(db);
  }
  if (await hasColumn(db, 'stock_movements', 'unit_cost')) await sql.raw('ALTER TABLE stock_movements DROP COLUMN unit_cost').execute(db);
  if (await hasForeignKey(db, 'fk_purchase_items_unit')) {
    await sql.raw('ALTER TABLE purchase_items DROP FOREIGN KEY fk_purchase_items_unit').execute(db);
  }
  if (await hasIndex(db, 'purchase_items', 'idx_purchase_items_unit')) {
    await sql.raw('ALTER TABLE purchase_items DROP INDEX idx_purchase_items_unit').execute(db);
  }
  if (await hasCheck(db, 'chk_purchase_items_unit')) {
    await sql.raw('ALTER TABLE purchase_items DROP CONSTRAINT chk_purchase_items_unit').execute(db);
  }
  for (const name of ['unit_id', 'unit_ar', 'unit_en', 'unit_qty', 'unit_factor', 'unit_price']) {
    if (await hasColumn(db, 'purchase_items', name)) await sql.raw(`ALTER TABLE purchase_items DROP COLUMN ${name}`).execute(db);
  }
}
