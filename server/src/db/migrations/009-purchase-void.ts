import { sql, type Kysely } from 'kysely';

/**
 * Voiding a purchase invoice (owner, 2026-12-12, option 2a), as a voucher is
 * voided: never deleted, kept with its reason, who and when.
 * - purchases: status ('active' or 'void'), void_reason, voided_at, voided_by
 *   (a user who voided one can no longer be hard-deleted: RESTRICT, as on
 *   vouchers since R3.4). Every purchase that exists today stays active.
 * - stock_movements: a new type, 'purchase_void', for the quantities a void
 *   takes back out. It is not a write-off: the wastage report counts only
 *   adjustments.
 *
 * Nothing is removed or rewritten, so this is not `destructive`. MySQL runs
 * DDL outside transactions: each step checks whether it is done, so a start
 * that failed half-way can run the migration again from the top.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const MOVEMENT_CHECK = 'chk_stock_movements_type';
const TYPES_BEFORE = "'sale', 'purchase', 'adjustment', 'return'";

async function hasColumn(db: Kysely<unknown>, table: string, column: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${column}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

/** A CHECK constraint's rule as the server stores it, or undefined when there is none. */
async function checkClause(db: Kysely<unknown>, name: string): Promise<string | undefined> {
  const { rows } = await sql<{ clause: string }>`
    SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return rows[0]?.clause;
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

/** Replaces the movement types rule (both engines need the old one dropped first). */
async function setMovementTypes(db: Kysely<unknown>, types: string): Promise<void> {
  if ((await checkClause(db, MOVEMENT_CHECK)) !== undefined) {
    await sql.raw(`ALTER TABLE stock_movements DROP CONSTRAINT ${MOVEMENT_CHECK}`).execute(db);
  }
  await sql.raw(`ALTER TABLE stock_movements ADD CONSTRAINT ${MOVEMENT_CHECK} CHECK (type IN (${types}))`).execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasColumn(db, 'purchases', 'status'))) {
    // One statement: the columns, their rule, the index and the foreign key arrive together or not at all.
    await sql
      .raw(
        `ALTER TABLE purchases
          ADD COLUMN status VARCHAR(10) ${CODE} NOT NULL DEFAULT 'active',
          ADD COLUMN void_reason VARCHAR(300) NOT NULL DEFAULT '',
          ADD COLUMN voided_at DATETIME(3) NULL,
          ADD COLUMN voided_by BIGINT UNSIGNED NULL,
          ADD KEY idx_purchases_voided_by (voided_by),
          ADD CONSTRAINT fk_purchases_voided_by FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE RESTRICT,
          ADD CONSTRAINT chk_purchases_status CHECK (status IN ('active', 'void'))`
      )
      .execute(db);
  }
  // Already done when the stored rule names the new type (each engine writes the rule its own way).
  if (!(await checkClause(db, MOVEMENT_CHECK))?.includes('purchase_void')) {
    await setMovementTypes(db, `${TYPES_BEFORE}, 'purchase_void'`);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The old rule cannot hold while a void's movements exist: down refuses, before changing anything, rather than lose them.
  const { rows } = await sql<{ n: number }>`SELECT COUNT(*) AS n FROM stock_movements WHERE type = 'purchase_void'`.execute(db);
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error('009-purchase-void: purchase voids exist; their stock movements would break the old rule.');
  await setMovementTypes(db, TYPES_BEFORE);
  if (await hasForeignKey(db, 'fk_purchases_voided_by')) {
    await sql.raw('ALTER TABLE purchases DROP FOREIGN KEY fk_purchases_voided_by').execute(db);
  }
  if (await hasIndex(db, 'purchases', 'idx_purchases_voided_by')) {
    await sql.raw('ALTER TABLE purchases DROP INDEX idx_purchases_voided_by').execute(db);
  }
  if ((await checkClause(db, 'chk_purchases_status')) !== undefined) {
    await sql.raw('ALTER TABLE purchases DROP CONSTRAINT chk_purchases_status').execute(db);
  }
  for (const column of ['status', 'void_reason', 'voided_at', 'voided_by']) {
    if (await hasColumn(db, 'purchases', column)) await sql.raw(`ALTER TABLE purchases DROP COLUMN ${column}`).execute(db);
  }
}
