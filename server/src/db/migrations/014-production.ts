import { sql, type Kysely } from 'kysely';

/**
 * Production batches (owner, 2026-12-13, the restaurant manager's spec, stage B).
 * - production_batches: PRD-<year>-<00000>, the prepared product made and how
 *   many, what it cost (6 decimals, from what its ingredients cost when
 *   used), the Riyadh day, who made it; voided whole with why, who and when,
 *   never deleted (RESTRICT everywhere, as on purchases).
 * - production_lines: the recipe as it was when the batch was made (each
 *   ingredient's name, unit, quantity and cost), so a later change to the
 *   recipe or a price never touches it.
 * - stock_movements: three new types, production_out (the ingredients a batch
 *   used), production_in (what it made) and production_void (a voided batch
 *   undone). Not write-offs: the wastage report counts adjustments only.
 *
 * Nothing is removed or rewritten (not `destructive`), and each step checks
 * whether it is done, so a start that failed half-way can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const MOVEMENT_CHECK = 'chk_stock_movements_type';
const TYPES_BEFORE = "'sale', 'purchase', 'adjustment', 'return', 'purchase_void'";
const PRODUCTION_TYPES = "'production_out', 'production_in', 'production_void'";

async function hasTable(db: Kysely<unknown>, table: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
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
  if (!(await hasTable(db, 'production_batches'))) {
    await sql
      .raw(
        `CREATE TABLE production_batches (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          batch_number VARCHAR(20) ${CODE} NOT NULL,
          product_id BIGINT UNSIGNED NOT NULL,
          sku VARCHAR(64) ${CODE} NOT NULL,
          name_ar VARCHAR(120) NOT NULL,
          name_en VARCHAR(120) NOT NULL DEFAULT '',
          unit_ar VARCHAR(30) NOT NULL DEFAULT '',
          unit_en VARCHAR(30) NOT NULL DEFAULT '',
          qty DECIMAL(14,3) NOT NULL,
          yield_qty DECIMAL(14,3) NOT NULL,
          unit_cost DECIMAL(14,6) NOT NULL DEFAULT 0,
          total_cost DECIMAL(14,6) NOT NULL DEFAULT 0,
          notes VARCHAR(300) NOT NULL DEFAULT '',
          business_date DATE NOT NULL,
          created_at DATETIME(3) NOT NULL,
          created_by BIGINT UNSIGNED NOT NULL,
          status VARCHAR(10) ${CODE} NOT NULL DEFAULT 'active',
          void_reason VARCHAR(300) NOT NULL DEFAULT '',
          voided_at DATETIME(3) NULL,
          voided_by BIGINT UNSIGNED NULL,
          PRIMARY KEY (id),
          UNIQUE KEY uq_production_batches_number (batch_number),
          KEY idx_production_batches_day (business_date),
          KEY idx_production_batches_product_day (product_id, business_date),
          KEY idx_production_batches_created_by (created_by),
          KEY idx_production_batches_voided_by (voided_by),
          CONSTRAINT fk_production_batches_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE RESTRICT,
          CONSTRAINT fk_production_batches_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
          CONSTRAINT fk_production_batches_voided_by FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE RESTRICT,
          CONSTRAINT chk_production_batches_qty CHECK (qty > 0 AND yield_qty > 0),
          CONSTRAINT chk_production_batches_status CHECK (status IN ('active', 'void'))
        ) ${TABLE}`
      )
      .execute(db);
  }
  if (!(await hasTable(db, 'production_lines'))) {
    await sql
      .raw(
        `CREATE TABLE production_lines (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          batch_id BIGINT UNSIGNED NOT NULL,
          component_id BIGINT UNSIGNED NOT NULL,
          sku VARCHAR(64) ${CODE} NOT NULL,
          name_ar VARCHAR(120) NOT NULL,
          name_en VARCHAR(120) NOT NULL DEFAULT '',
          unit_ar VARCHAR(30) NOT NULL DEFAULT '',
          unit_en VARCHAR(30) NOT NULL DEFAULT '',
          qty DECIMAL(14,3) NOT NULL,
          unit_cost DECIMAL(14,6) NOT NULL DEFAULT 0,
          line_cost DECIMAL(14,6) NOT NULL DEFAULT 0,
          PRIMARY KEY (id),
          KEY idx_production_lines_batch (batch_id),
          KEY idx_production_lines_component (component_id),
          CONSTRAINT fk_production_lines_batch FOREIGN KEY (batch_id) REFERENCES production_batches (id) ON DELETE RESTRICT,
          CONSTRAINT fk_production_lines_component FOREIGN KEY (component_id) REFERENCES products (id) ON DELETE RESTRICT,
          CONSTRAINT chk_production_lines_qty CHECK (qty > 0)
        ) ${TABLE}`
      )
      .execute(db);
  }
  // Already done when the stored rule names the new types (each engine writes the rule its own way).
  if (!(await checkClause(db, MOVEMENT_CHECK))?.includes('production_void')) {
    await setMovementTypes(db, `${TYPES_BEFORE}, ${PRODUCTION_TYPES}`);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // A batch is a document and its movements are history: down refuses, before changing anything, rather than lose them.
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM stock_movements WHERE type IN ('production_out', 'production_in', 'production_void')
  `.execute(db);
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error('014-production: production movements exist; they would break the old rule.');
  if (await hasTable(db, 'production_batches')) {
    const { rows: batches } = await sql<{ n: number }>`SELECT COUNT(*) AS n FROM production_batches`.execute(db);
    if (Number(batches[0]?.n ?? 0) > 0) throw new Error('014-production: production batches exist.');
  }
  await setMovementTypes(db, TYPES_BEFORE);
  if (await hasTable(db, 'production_lines')) await sql.raw('DROP TABLE production_lines').execute(db);
  if (await hasTable(db, 'production_batches')) await sql.raw('DROP TABLE production_batches').execute(db);
}
