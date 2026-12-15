import { sql, type Kysely } from 'kysely';

/**
 * Dine-in or takeaway (owner, 2026-12-15, options 2a 3a).
 * - invoices.order_type: dine_in or takeaway, printed on the receipt and shown
 *   in the ledger. The till asks for one on every sale, with no default; the
 *   server still takes a sale without it (null), so a till page opened before
 *   the deploy keeps selling. A credit note copies its sale's.
 * - held_carts.order_type: kept with a held cart, so the order goes on as it
 *   was chosen.
 *
 * Every document written before keeps null ("not stated"): nothing is removed
 * or rewritten (not `destructive`), and each step checks whether it is done,
 * so a start that failed half-way can run it again. The code before this one
 * works with the columns in place (it never names them, and they take null),
 * so going back to it needs no down; down, for tests, drops what was recorded.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TYPES = "'dine_in', 'takeaway'";
const TABLES = [
  { table: 'invoices', check: 'chk_invoices_order_type', after: 'card_amount' },
  { table: 'held_carts', check: 'chk_held_carts_order_type', after: 'invoice_subtype' },
] as const;

async function hasColumn(db: Kysely<unknown>, table: string, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${name}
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
  for (const { table, check, after } of TABLES) {
    if (!(await hasColumn(db, table, 'order_type'))) {
      await sql.raw(`ALTER TABLE ${table} ADD COLUMN order_type VARCHAR(10) ${CODE} NULL AFTER ${after}`).execute(db);
    }
    // A CHECK fails only on FALSE: a null order type (not stated) passes.
    if (!(await hasCheck(db, check))) {
      await sql.raw(`ALTER TABLE ${table} ADD CONSTRAINT ${check} CHECK (order_type IN (${TYPES}))`).execute(db);
    }
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const { table, check } of TABLES) {
    if (await hasCheck(db, check)) await sql.raw(`ALTER TABLE ${table} DROP CONSTRAINT ${check}`).execute(db);
    if (await hasColumn(db, table, 'order_type')) await sql.raw(`ALTER TABLE ${table} DROP COLUMN order_type`).execute(db);
  }
}
