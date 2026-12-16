import { sql, type Kysely } from 'kysely';

/**
 * Shifts (owner, 2026-12-16, at the restaurant manager's request; decisions
 * 1–8 all (a)). One drawer, one till: at most one shift is open at a time.
 * - shifts: SHF-<year>-<00000>, who opened it and with what float in the
 *   drawer; at the close the cash counted (typed before the expected amount is
 *   shown), the card terminal's total if typed, and a copy of every figure the
 *   shift report prints, so a voucher voided later never changes a closed
 *   shift. `open_slot` is 1 while open and NULL once closed: its unique key
 *   lets the database itself refuse a second open shift.
 * - shift_cash_movements: cash taken out of the drawer (to the bank) or put in
 *   (more change) during a shift; not a voucher, so never an expense.
 * - invoices.shift_id, vouchers.shift_id: the shift a document was made in.
 *   Every document from before keeps null (no shift): nothing is rewritten.
 * - roles: every role that may sell (pos.access) may now open and close the
 *   shift (shifts.operate), so whoever sells today still can; the branch
 *   manager's role (slug manager) also gets shifts.manage. Start-up gives the
 *   administrator every permission anyway.
 *
 * Not `destructive`: tables and nullable columns are added, and two keys are
 * added to role lists. Each step checks whether it is done, so a start that
 * failed half-way can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const DOCUMENTS = [
  { table: 'invoices', index: 'idx_invoices_shift', fk: 'fk_invoices_shift' },
  { table: 'vouchers', index: 'idx_vouchers_shift', fk: 'fk_vouchers_shift' },
] as const;
const OPERATE = 'shifts.operate';
const MANAGE = 'shifts.manage';

async function count(db: Kysely<unknown>, query: ReturnType<typeof sql<{ n: number }>>): Promise<number> {
  const { rows } = await query.execute(db);
  return Number(rows[0]?.n ?? 0);
}

const hasTable = (db: Kysely<unknown>, table: string) =>
  count(db, sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}`).then(
    (n) => n > 0
  );

const hasColumn = (db: Kysely<unknown>, table: string, column: string) =>
  count(
    db,
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${column}`
  ).then((n) => n > 0);

const hasIndex = (db: Kysely<unknown>, table: string, index: string) =>
  count(
    db,
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND INDEX_NAME = ${index}`
  ).then((n) => n > 0);

const hasForeignKey = (db: Kysely<unknown>, name: string) =>
  count(
    db,
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}`
  ).then((n) => n > 0);

/** Adds or takes away permission keys in every role's list, through `change`. */
async function changeRoles(db: Kysely<unknown>, change: (slug: string, permissions: string[]) => string[]): Promise<void> {
  const { rows } = await sql<{ id: number; slug: string; permissions_json: string }>`SELECT id, slug, permissions_json FROM roles`.execute(db);
  for (const role of rows) {
    let before: unknown;
    try {
      before = JSON.parse(role.permissions_json);
    } catch {
      continue; // a list that is not JSON is left as it is (none is, by the code's own writes)
    }
    if (!Array.isArray(before)) continue;
    const list = before.filter((p): p is string => typeof p === 'string');
    const after = change(role.slug, list);
    if (after.length !== list.length || after.some((p, i) => p !== list[i])) {
      await sql`UPDATE roles SET permissions_json = ${JSON.stringify(after)} WHERE id = ${role.id}`.execute(db);
    }
  }
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasTable(db, 'shifts'))) {
    await sql
      .raw(
        `CREATE TABLE shifts (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          shift_number VARCHAR(20) ${CODE} NOT NULL,
          status VARCHAR(10) ${CODE} NOT NULL DEFAULT 'open',
          open_slot TINYINT AS (IF(status = 'open', 1, NULL)) STORED,
          business_date DATE NOT NULL,
          opened_at DATETIME(3) NOT NULL,
          opened_by BIGINT UNSIGNED NOT NULL,
          opening_float DECIMAL(12,2) NOT NULL DEFAULT 0,
          closed_at DATETIME(3) NULL,
          closed_by BIGINT UNSIGNED NULL,
          counted_cash DECIMAL(12,2) NULL,
          expected_cash DECIMAL(12,2) NULL,
          cash_difference DECIMAL(12,2) NULL,
          card_terminal_total DECIMAL(12,2) NULL,
          card_expected DECIMAL(12,2) NULL,
          card_difference DECIMAL(12,2) NULL,
          sales_count INT UNSIGNED NOT NULL DEFAULT 0,
          returns_count INT UNSIGNED NOT NULL DEFAULT 0,
          sales_total DECIMAL(12,2) NOT NULL DEFAULT 0,
          returns_total DECIMAL(12,2) NOT NULL DEFAULT 0,
          discount_total DECIMAL(12,2) NOT NULL DEFAULT 0,
          cash_sales DECIMAL(12,2) NOT NULL DEFAULT 0,
          cash_returns DECIMAL(12,2) NOT NULL DEFAULT 0,
          card_sales DECIMAL(12,2) NOT NULL DEFAULT 0,
          card_returns DECIMAL(12,2) NOT NULL DEFAULT 0,
          cash_receipts DECIMAL(12,2) NOT NULL DEFAULT 0,
          cash_payments DECIMAL(12,2) NOT NULL DEFAULT 0,
          withdrawals DECIMAL(12,2) NOT NULL DEFAULT 0,
          deposits DECIMAL(12,2) NOT NULL DEFAULT 0,
          notes VARCHAR(300) NOT NULL DEFAULT '',
          PRIMARY KEY (id),
          UNIQUE KEY uq_shifts_number (shift_number),
          UNIQUE KEY uq_shifts_open_slot (open_slot),
          KEY idx_shifts_day (business_date),
          KEY idx_shifts_opened_by (opened_by),
          KEY idx_shifts_closed_by (closed_by),
          CONSTRAINT fk_shifts_opened_by FOREIGN KEY (opened_by) REFERENCES users (id) ON DELETE RESTRICT,
          CONSTRAINT fk_shifts_closed_by FOREIGN KEY (closed_by) REFERENCES users (id) ON DELETE RESTRICT,
          CONSTRAINT chk_shifts_status CHECK (status IN ('open', 'closed')),
          CONSTRAINT chk_shifts_amounts CHECK (opening_float >= 0 AND (counted_cash IS NULL OR counted_cash >= 0)
            AND (card_terminal_total IS NULL OR card_terminal_total >= 0))
        ) ${TABLE}`
      )
      .execute(db);
  }
  if (!(await hasTable(db, 'shift_cash_movements'))) {
    await sql
      .raw(
        `CREATE TABLE shift_cash_movements (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          shift_id BIGINT UNSIGNED NOT NULL,
          kind VARCHAR(10) ${CODE} NOT NULL,
          amount DECIMAL(12,2) NOT NULL,
          reason VARCHAR(300) NOT NULL,
          created_at DATETIME(3) NOT NULL,
          created_by BIGINT UNSIGNED NOT NULL,
          PRIMARY KEY (id),
          KEY idx_shift_cash_movements_shift (shift_id),
          KEY idx_shift_cash_movements_created_by (created_by),
          CONSTRAINT fk_shift_cash_movements_shift FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT,
          CONSTRAINT fk_shift_cash_movements_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE RESTRICT,
          CONSTRAINT chk_shift_cash_movements_kind CHECK (kind IN ('withdrawal', 'deposit')),
          CONSTRAINT chk_shift_cash_movements_amount CHECK (amount > 0)
        ) ${TABLE}`
      )
      .execute(db);
  }
  for (const { table, index, fk } of DOCUMENTS) {
    // One statement, so the table is rebuilt once; a run stopped half way is finished step by step below.
    if (!(await hasColumn(db, table, 'shift_id'))) {
      await sql
        .raw(
          `ALTER TABLE ${table}
            ADD COLUMN shift_id BIGINT UNSIGNED NULL,
            ADD KEY ${index} (shift_id),
            ADD CONSTRAINT ${fk} FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT`
        )
        .execute(db);
      continue;
    }
    if (!(await hasIndex(db, table, index))) await sql.raw(`ALTER TABLE ${table} ADD KEY ${index} (shift_id)`).execute(db);
    if (!(await hasForeignKey(db, fk))) {
      await sql.raw(`ALTER TABLE ${table} ADD CONSTRAINT ${fk} FOREIGN KEY (shift_id) REFERENCES shifts (id) ON DELETE RESTRICT`).execute(db);
    }
  }
  await changeRoles(db, (slug, permissions) => {
    const next = [...permissions];
    if (permissions.includes('pos.access') && !next.includes(OPERATE)) next.push(OPERATE);
    if (slug === 'manager' && !next.includes(MANAGE)) next.push(MANAGE);
    return next;
  });
}

/** For tests (up → down → up): takes the shifts away, and what was recorded with them. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await changeRoles(db, (_slug, permissions) => permissions.filter((p) => p !== OPERATE && p !== MANAGE));
  for (const { table, index, fk } of DOCUMENTS) {
    if (await hasForeignKey(db, fk)) await sql.raw(`ALTER TABLE ${table} DROP FOREIGN KEY ${fk}`).execute(db);
    if (await hasIndex(db, table, index)) await sql.raw(`ALTER TABLE ${table} DROP INDEX ${index}`).execute(db);
    if (await hasColumn(db, table, 'shift_id')) await sql.raw(`ALTER TABLE ${table} DROP COLUMN shift_id`).execute(db);
  }
  if (await hasTable(db, 'shift_cash_movements')) await sql.raw('DROP TABLE shift_cash_movements').execute(db);
  if (await hasTable(db, 'shifts')) await sql.raw('DROP TABLE shifts').execute(db);
}
