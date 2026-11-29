import { sql, type Kysely } from 'kysely';

/**
 * The restaurant's logo (owner, 2026-11-30): printed above the name on the
 * receipt, the A4 invoice and the public invoice page. Kept in the database,
 * because Hostinger replaces the app's folder on every deploy: a file on disk
 * would be lost. The image itself never travels with the settings (they come
 * with every sale); GET /api/public/logo serves it, cached by its time stamp.
 *
 * Adds columns only (not `destructive`); each step checks whether it is done,
 * so a failed start can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';

export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

async function hasColumn(db: Kysely<unknown>, column: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organization_settings' AND COLUMN_NAME = ${column}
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
  if (await hasColumn(db, 'logo')) return;
  const types = LOGO_TYPES.map((t) => `'${t}'`).join(', ');
  // One statement: the three columns and their rule arrive together or not at all.
  await sql
    .raw(
      `ALTER TABLE organization_settings
        ADD COLUMN logo MEDIUMBLOB NULL,
        ADD COLUMN logo_type VARCHAR(20) ${CODE} NULL,
        ADD COLUMN logo_updated_at DATETIME(3) NULL,
        ADD CONSTRAINT chk_settings_logo_type CHECK (logo_type IS NULL OR logo_type IN (${types}))`
    )
    .execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The rule first: neither engine drops a column a CHECK still names.
  if (await hasCheck(db, 'chk_settings_logo_type')) {
    await sql.raw('ALTER TABLE organization_settings DROP CONSTRAINT chk_settings_logo_type').execute(db);
  }
  const present: string[] = [];
  for (const column of ['logo', 'logo_type', 'logo_updated_at']) if (await hasColumn(db, column)) present.push(column);
  if (present.length > 0) {
    await sql.raw(`ALTER TABLE organization_settings ${present.map((c) => `DROP COLUMN ${c}`).join(', ')}`).execute(db);
  }
}
