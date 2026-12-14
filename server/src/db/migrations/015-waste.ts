import { sql, type Kysely } from 'kysely';

/**
 * Waste (owner, 2026-12-14, the restaurant manager's spec, stage C; decision 5a).
 * - stock_movements: a new type, waste (stock thrown away), and waste_reason,
 *   one of the fixed reasons: expired, spoiled, leftover (no longer fit to
 *   sell), broken (or spilt), other (its note says what). A waste movement
 *   always has a reason and no other movement has one.
 *
 * Every movement written before keeps its type and gets no reason: the
 * write-offs recorded as adjustments stay adjustments (decision C3a). Nothing
 * is removed or rewritten (not `destructive`), and each step checks whether
 * it is done, so a start that failed half-way can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const MOVEMENT_CHECK = 'chk_stock_movements_type';
const REASON_CHECK = 'chk_stock_movements_waste_reason';
const TYPES_BEFORE = "'sale', 'purchase', 'adjustment', 'return', 'purchase_void', 'production_out', 'production_in', 'production_void'";
const REASONS = "'expired', 'spoiled', 'leftover', 'broken', 'other'";

async function hasColumn(db: Kysely<unknown>, table: string, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${name}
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

/** Replaces the movement types rule (both engines need the old one dropped first). */
async function setMovementTypes(db: Kysely<unknown>, types: string): Promise<void> {
  if ((await checkClause(db, MOVEMENT_CHECK)) !== undefined) {
    await sql.raw(`ALTER TABLE stock_movements DROP CONSTRAINT ${MOVEMENT_CHECK}`).execute(db);
  }
  await sql.raw(`ALTER TABLE stock_movements ADD CONSTRAINT ${MOVEMENT_CHECK} CHECK (type IN (${types}))`).execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  // Already done when the stored rule names the new type (each engine writes the rule its own way).
  if (!(await checkClause(db, MOVEMENT_CHECK))?.includes('waste')) {
    await setMovementTypes(db, `${TYPES_BEFORE}, 'waste'`);
  }
  if (!(await hasColumn(db, 'stock_movements', 'waste_reason'))) {
    await sql.raw(`ALTER TABLE stock_movements ADD COLUMN waste_reason VARCHAR(20) ${CODE} NULL`).execute(db);
  }
  // IS NOT NULL said outright: a CHECK fails only on FALSE, and waste_reason IN (...) is NULL, not FALSE, for a null reason.
  if ((await checkClause(db, REASON_CHECK)) === undefined) {
    await sql
      .raw(
        `ALTER TABLE stock_movements ADD CONSTRAINT ${REASON_CHECK}
          CHECK ((type = 'waste' AND waste_reason IS NOT NULL AND waste_reason IN (${REASONS})) OR (type <> 'waste' AND waste_reason IS NULL))`
      )
      .execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Waste movements are history: down refuses, before changing anything, rather than lose them.
  const { rows } = await sql<{ n: number }>`SELECT COUNT(*) AS n FROM stock_movements WHERE type = 'waste'`.execute(db);
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error('015-waste: waste movements exist; they would break the old rule.');
  if ((await checkClause(db, REASON_CHECK)) !== undefined) {
    await sql.raw(`ALTER TABLE stock_movements DROP CONSTRAINT ${REASON_CHECK}`).execute(db);
  }
  if (await hasColumn(db, 'stock_movements', 'waste_reason')) await sql.raw('ALTER TABLE stock_movements DROP COLUMN waste_reason').execute(db);
  await setMovementTypes(db, TYPES_BEFORE);
}
