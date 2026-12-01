import { sql, type Kysely } from 'kysely';

/**
 * What a product is (owner, 2026-12-01): `stocked` is sold and holds stock
 * (canned drinks, water), `dish` is sold and holds none (made to order; R5
 * will take its recipe's ingredients off stock), `raw` is bought and counted,
 * never sold (meat, rice, bread). Every existing product becomes `stocked`,
 * which is what it was until now.
 *
 * Adds a column only (not `destructive`); it checks whether it is done, so a
 * failed start can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';

async function hasColumn(db: Kysely<unknown>): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'kind'
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasCheck(db: Kysely<unknown>): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = 'chk_products_kind'
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (await hasColumn(db)) return;
  // One statement: the column and its rule arrive together or not at all.
  await sql
    .raw(
      `ALTER TABLE products
        ADD COLUMN kind VARCHAR(10) ${CODE} NOT NULL DEFAULT 'stocked',
        ADD CONSTRAINT chk_products_kind CHECK (kind IN ('stocked', 'dish', 'raw'))`
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The rule first: neither engine drops a column a CHECK still names.
  if (await hasCheck(db)) await sql.raw('ALTER TABLE products DROP CONSTRAINT chk_products_kind').execute(db);
  if (await hasColumn(db)) await sql.raw('ALTER TABLE products DROP COLUMN kind').execute(db);
}
