import { sql, type Kysely } from 'kysely';

/**
 * The audit trail (R3.4, owner 2026-11-29): who created every document, and a
 * log of every financial or administrative change.
 *
 * - `created_by` on invoices (sales and credit notes), purchases, vouchers and
 *   stock movements. NULL means "before the audit trail" (owner's option 3a):
 *   the rows that exist today were made by someone the database never
 *   recorded, and naming anyone would be a guess. Every new row has it
 *   (the Kysely types make it required on insert).
 * - `audit_logs`: one row per change, written in the same transaction as the
 *   change. The application only ever adds rows to it.
 * - A user who created, voided or changed anything can no longer be
 *   hard-deleted (owner's option 1a): these foreign keys RESTRICT, including
 *   "voided by" on vouchers, which used to be cleared (SET NULL).
 *
 * Nothing is removed or rewritten, so this is not `destructive`. MySQL runs
 * DDL outside transactions: each step checks whether it is already done, so a
 * start that failed half-way can run the migration again from the top.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

/** The tables whose rows name their creator. Fixed names from this file, never input. */
export const CREATED_BY_TABLES = ['invoices', 'purchases', 'vouchers', 'stock_movements'] as const;

async function hasColumn(db: Kysely<unknown>, table: string, column: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${column}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

/** The ON DELETE rule of a foreign key, or undefined when there is none. */
async function deleteRuleOf(db: Kysely<unknown>, constraint: string): Promise<string | undefined> {
  const { rows } = await sql<{ rule: string }>`
    SELECT DELETE_RULE AS \`rule\` FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${constraint}
  `.execute(db);
  return rows[0]?.rule;
}

const AUDIT_LOGS = `CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    created_at DATETIME(3) NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    action VARCHAR(40) ${CODE} NOT NULL,
    entity_type VARCHAR(20) ${CODE} NOT NULL,
    entity_id BIGINT UNSIGNED NULL,
    entity_ref VARCHAR(200) NOT NULL DEFAULT '',
    details MEDIUMTEXT NOT NULL,
    request_id VARCHAR(64) ${CODE} NOT NULL DEFAULT '',
    PRIMARY KEY (id),
    KEY idx_audit_logs_created (created_at),
    KEY idx_audit_logs_user (user_id, created_at),
    KEY idx_audit_logs_entity (entity_type, entity_id),
    KEY idx_audit_logs_action (action, created_at),
    CONSTRAINT fk_audit_logs_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT,
    CONSTRAINT chk_audit_logs_details CHECK (JSON_VALID(details))
  ) ${TABLE}`;

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const table of CREATED_BY_TABLES) {
    if (await hasColumn(db, table, 'created_by')) continue;
    // One statement: the column, its index and its key arrive together or not at all.
    await sql
      .raw(
        `ALTER TABLE ${table}
          ADD COLUMN created_by BIGINT UNSIGNED NULL,
          ADD KEY idx_${table}_created_by (created_by),
          ADD CONSTRAINT fk_${table}_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT`
      )
      .execute(db);
  }

  // "Voided by" now keeps its user too. Dropped and added in two statements:
  // MySQL does not accept both for the same key name in one ALTER.
  if ((await deleteRuleOf(db, 'fk_vouchers_voided_by')) === 'SET NULL') {
    await sql.raw('ALTER TABLE vouchers DROP FOREIGN KEY fk_vouchers_voided_by').execute(db);
  }
  if ((await deleteRuleOf(db, 'fk_vouchers_voided_by')) === undefined) {
    await sql
      .raw(
        'ALTER TABLE vouchers ADD CONSTRAINT fk_vouchers_voided_by FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE RESTRICT'
      )
      .execute(db);
  }

  await sql.raw(AUDIT_LOGS).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await sql.raw('DROP TABLE IF EXISTS audit_logs').execute(db);

  if ((await deleteRuleOf(db, 'fk_vouchers_voided_by')) === 'RESTRICT') {
    await sql.raw('ALTER TABLE vouchers DROP FOREIGN KEY fk_vouchers_voided_by').execute(db);
  }
  if ((await deleteRuleOf(db, 'fk_vouchers_voided_by')) === undefined) {
    await sql
      .raw(
        'ALTER TABLE vouchers ADD CONSTRAINT fk_vouchers_voided_by FOREIGN KEY (voided_by) REFERENCES users (id) ON DELETE SET NULL'
      )
      .execute(db);
  }

  for (const table of [...CREATED_BY_TABLES].reverse()) {
    if ((await deleteRuleOf(db, `fk_${table}_created_by`)) !== undefined) {
      await sql.raw(`ALTER TABLE ${table} DROP FOREIGN KEY fk_${table}_created_by`).execute(db);
    }
    // Dropping the column drops its index with it.
    if (await hasColumn(db, table, 'created_by')) {
      await sql.raw(`ALTER TABLE ${table} DROP COLUMN created_by`).execute(db);
    }
  }
}
