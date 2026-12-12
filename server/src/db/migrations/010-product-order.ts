import { sql, type Kysely } from 'kysely';

/**
 * The order of the products on the till (owner, 2026-12-12, options 1a 2a 3a
 * 4a): one order for every device and user, set by dragging the cards in the
 * till's arrange mode. `sort_order` is the same kind of column as the
 * categories' one (INT, 1 first; ties go by id).
 *
 * Every existing product takes its id, so the till keeps the order it shows
 * today (oldest first) until someone arranges it; a new product goes last.
 *
 * Adds a column only (not `destructive`). MySQL runs DDL outside
 * transactions: each step checks whether it is done, so a start that failed
 * half-way can run the migration again from the top.
 */

async function hasColumn(db: Kysely<unknown>): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'sort_order'
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasColumn(db))) {
    await sql.raw('ALTER TABLE products ADD COLUMN sort_order INT NOT NULL DEFAULT 0').execute(db);
  }
  // Only rows still at the default: a second run after a failed start changes nothing else.
  await sql.raw('UPDATE products SET sort_order = id WHERE sort_order = 0').execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  if (await hasColumn(db)) await sql.raw('ALTER TABLE products DROP COLUMN sort_order').execute(db);
}
