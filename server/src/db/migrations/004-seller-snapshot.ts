import { sql, type Kysely } from 'kysely';

/**
 * The seller on every invoice (R3.4, found in R2.4b-8): the restaurant's
 * name, VAT and CR numbers and address as they were when the invoice or
 * credit note was issued. Until now the receipt and the public invoice page
 * read today's settings, so changing them rewrote every invoice already
 * issued.
 *
 * The columns have no default: an insert that forgets the seller is refused
 * by MySQL's strict mode instead of saving an invoice without one. The
 * invoices that exist get today's settings (owner's option 3a), which is
 * exactly what they showed until now.
 *
 * Nothing is removed or rewritten, so this is not `destructive`; each step
 * checks whether it is already done, so it can run again after a failed start.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';

/** Invoice column, the settings column it copies, and its type (the settings column's). */
export const SELLER_COLUMNS = [
  ['seller_name_ar', 'name_ar', 'VARCHAR(120)'],
  ['seller_name_en', 'name_en', 'VARCHAR(120)'],
  ['seller_vat_number', 'vat_number', 'VARCHAR(20)'],
  ['seller_cr_number', 'cr_number', 'VARCHAR(30)'],
  ['seller_street_ar', 'street_ar', 'VARCHAR(120)'],
  ['seller_building_no', 'building_no', 'VARCHAR(20)'],
  ['seller_city_ar', 'city_ar', 'VARCHAR(60)'],
  ['seller_postal_code', 'postal_code', 'VARCHAR(20)'],
  ['seller_country_code', 'country_code', `VARCHAR(2) ${CODE}`],
] as const;

async function hasColumn(db: Kysely<unknown>, column: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'invoices' AND COLUMN_NAME = ${column}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasColumn(db, 'seller_name_ar'))) {
    // Existing rows get '' (MySQL's implicit value) and are filled just below.
    await sql
      .raw(`ALTER TABLE invoices ${SELLER_COLUMNS.map(([column, , type]) => `ADD COLUMN ${column} ${type} NOT NULL`).join(', ')}`)
      .execute(db);
  }
  // Only rows still without a seller, so running it again changes nothing.
  await sql
    .raw(
      `UPDATE invoices i JOIN organization_settings s ON s.id = 1
       SET ${SELLER_COLUMNS.map(([column, setting]) => `i.${column} = s.${setting}`).join(', ')}
       WHERE i.seller_name_ar = '' AND i.seller_name_en = '' AND i.seller_country_code = ''`
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  const present: string[] = [];
  for (const [column] of SELLER_COLUMNS) if (await hasColumn(db, column)) present.push(column);
  if (present.length > 0) {
    await sql.raw(`ALTER TABLE invoices ${present.map((c) => `DROP COLUMN ${c}`).join(', ')}`).execute(db);
  }
}
