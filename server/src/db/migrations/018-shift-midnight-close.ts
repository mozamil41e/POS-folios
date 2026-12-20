import { sql, type Kysely } from 'kysely';

/**
 * The shift closed at midnight (owner, 2026-12-20, at the restaurant
 * manager's request): `organization_settings.shift_midnight_close`, a switch
 * in the settings. On (1), a shift opened on an earlier Riyadh day takes no
 * sale or credit note after midnight until the cashier counts it, closes it
 * and opens a new one, so every shift stays inside one business day. Off (0,
 * the default), shifts work as before.
 *
 * Adds one column only (not `destructive`); it checks whether it is done, so a
 * failed start can run it again.
 */

const COLUMN = 'shift_midnight_close';
const CHECK = 'chk_settings_shift_midnight_close';

async function count(db: Kysely<unknown>, query: ReturnType<typeof sql<{ n: number }>>): Promise<number> {
  const { rows } = await query.execute(db);
  return Number(rows[0]?.n ?? 0);
}

const hasColumn = (db: Kysely<unknown>) =>
  count(
    db,
    sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'organization_settings' AND COLUMN_NAME = ${COLUMN}`
  ).then((n) => n > 0);

const hasCheck = (db: Kysely<unknown>) =>
  count(db, sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${CHECK}`).then(
    (n) => n > 0
  );

export async function up(db: Kysely<unknown>): Promise<void> {
  if (await hasColumn(db)) return;
  // One statement: the column and its rule (0 or 1) arrive together or not at all.
  await sql.raw(`ALTER TABLE organization_settings ADD COLUMN ${COLUMN} TINYINT NOT NULL DEFAULT 0, ADD CONSTRAINT ${CHECK} CHECK (${COLUMN} IN (0, 1))`).execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The rule first: neither engine drops a column a CHECK still names.
  if (await hasCheck(db)) await sql.raw(`ALTER TABLE organization_settings DROP CONSTRAINT ${CHECK}`).execute(db);
  if (await hasColumn(db)) await sql.raw(`ALTER TABLE organization_settings DROP COLUMN ${COLUMN}`).execute(db);
}
