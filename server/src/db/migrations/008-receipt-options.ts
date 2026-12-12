import { sql, type Kysely } from 'kysely';

/**
 * What the receipt shows (owner, 2026-12-12, option 3: yes, the public
 * invoice page too) and whether the public invoice link works at all
 * (option 4a). Every switch starts on (1), so nothing changes until the
 * owner turns one off:
 * - print_vat_number, print_cr_number, print_address, print_name_en: the
 *   restaurant's lines on the receipt, the A4 invoice and the public page;
 * - print_cashier: the cashier's name on the receipt (the public page never
 *   shows it);
 * - public_link_enabled: off, no QR is printed and the public page answers
 *   that the link is not available, even for receipts printed before.
 * The invoice keeps its own copy of the restaurant (seller_*, R3.4): these
 * only decide what is shown.
 *
 * Adds columns only (not `destructive`); it checks whether it is done, so a
 * failed start can run it again.
 */

export const RECEIPT_OPTION_COLUMNS = ['print_vat_number', 'print_cr_number', 'print_address', 'print_name_en', 'print_cashier', 'public_link_enabled'] as const;

async function hasCheck(db: Kysely<unknown>, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasColumn(db: Kysely<unknown>, column: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organization_settings' AND COLUMN_NAME = ${column}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (await hasColumn(db, 'print_vat_number')) return;
  // One statement: the switches and their rules (0 or 1, as auto_print_receipt) arrive together or not at all.
  const columns = RECEIPT_OPTION_COLUMNS.map((c) => `ADD COLUMN ${c} TINYINT NOT NULL DEFAULT 1`);
  const checks = RECEIPT_OPTION_COLUMNS.map((c) => `ADD CONSTRAINT chk_settings_${c} CHECK (${c} IN (0, 1))`);
  await sql.raw(`ALTER TABLE organization_settings ${[...columns, ...checks].join(', ')}`).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The rules first: neither engine drops a column a CHECK still names.
  for (const column of RECEIPT_OPTION_COLUMNS) {
    if (await hasCheck(db, `chk_settings_${column}`)) await sql.raw(`ALTER TABLE organization_settings DROP CONSTRAINT chk_settings_${column}`).execute(db);
  }
  const present: string[] = [];
  for (const column of RECEIPT_OPTION_COLUMNS) if (await hasColumn(db, column)) present.push(column);
  if (present.length > 0) {
    await sql.raw(`ALTER TABLE organization_settings ${present.map((c) => `DROP COLUMN ${c}`).join(', ')}`).execute(db);
  }
}
