import { sql, type Kysely } from 'kysely';
import { Migrator, NO_MIGRATIONS, type Migration, type MigrationResult } from 'kysely/migration';
import { MIGRATIONS, type MizanMigration } from './migrations/index.ts';

/**
 * Runs the schema migrations on MySQL / MariaDB (R3.2; at every start since
 * R3.5, through prepareDatabase() in startup.ts). Kysely records what ran in
 * its kysely_migration table; the lock that keeps two processes from
 * migrating at once is this database's own (server/src/db/mysql.ts).
 *
 * MySQL runs DDL outside transactions: a migration that fails half way keeps
 * what it already changed, and the next start runs it again from the top.
 * Keep each migration small, and follow the recovery steps in the
 * mysql-database skill when one fails in production.
 *
 * A migration that removes or rewrites data is marked `destructive` with the
 * tables it touches (and needs the owner's approval, CLAUDE.md §10). Just
 * before it runs, each of those tables is copied inside the database to
 * backup_<migration number>_<table>; if a copy fails, the migration does not
 * run. A copy left by an earlier failed attempt is kept, not replaced: it
 * holds the data from before that attempt.
 */
export class MigrationFailedError extends Error {
  readonly results: MigrationResult[];
  constructor(cause: unknown, results: MigrationResult[]) {
    const failed = results.find((r) => r.status === 'Error')?.migrationName ?? 'unknown';
    super(`Migration ${failed} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'MigrationFailedError';
    this.results = results;
  }
}

export interface TableBackup {
  migration: string;
  table: string;
  copy: string;
  /** False when the copy already existed from an earlier attempt and was kept. */
  created: boolean;
}

export interface MigrateOptions {
  /** The migrations to run (tests add their own); the app's list by default. */
  migrations?: Record<string, MizanMigration>;
  /** Told about every table copied before a destructive migration (start-up logs it). */
  onBackup?: (backup: TableBackup) => void;
}

const TABLE_NAME = /^[a-z][a-z0-9_]{0,40}$/;
const MIGRATION_NUMBER = /^(\d{3,})-/;

export function backupTableName(migration: string, table: string): string {
  const number = MIGRATION_NUMBER.exec(migration)?.[1];
  if (!number) throw new Error(`Migration "${migration}" must start with its number (e.g. 003-...).`);
  if (!TABLE_NAME.test(table)) throw new Error(`Invalid table name "${table}" in migration ${migration}.`);
  return `backup_${number}_${table}`;
}

/** Copies the tables (data and column types) before a destructive migration. */
export async function backupTables<DB>(db: Kysely<DB>, migration: string, tables: readonly string[]): Promise<TableBackup[]> {
  const backups: TableBackup[] = [];
  for (const table of tables) {
    const copy = backupTableName(migration, table);
    const { rows } = await sql<{ n: number }>`
      SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${copy}
    `.execute(db);
    const exists = Number(rows[0]?.n) > 0;
    // Names checked above, never user input.
    if (!exists) await sql.raw(`CREATE TABLE \`${copy}\` ENGINE=InnoDB AS SELECT * FROM \`${table}\``).execute(db);
    backups.push({ migration, table, copy, created: !exists });
  }
  return backups;
}

function withBackups(migrations: Record<string, MizanMigration>, onBackup?: (b: TableBackup) => void): Record<string, Migration> {
  return Object.fromEntries(
    Object.entries(migrations).map(([name, migration]) => {
      const destructive = migration.destructive;
      if (!destructive) return [name, migration];
      const guarded: Migration = {
        up: async (db) => {
          for (const backup of await backupTables(db, name, destructive.tables)) onBackup?.(backup);
          await migration.up(db);
        },
        down: migration.down,
      };
      return [name, guarded];
    })
  );
}

function migratorFor<DB>(db: Kysely<DB>, options: MigrateOptions = {}): Migrator {
  const migrations = withBackups(options.migrations ?? MIGRATIONS, options.onBackup);
  return new Migrator({ db, provider: { getMigrations: async () => migrations } });
}

function namesOrThrow(outcome: { error?: unknown; results?: MigrationResult[] }): string[] {
  const results = outcome.results ?? [];
  if (outcome.error) {
    // The lock could not be taken: no migration ran, say so plainly.
    if (outcome.error instanceof Error && outcome.error.name === 'MigrationLockTimeoutError') throw outcome.error;
    throw new MigrationFailedError(outcome.error, results);
  }
  return results.map((r) => r.migrationName);
}

/** Applies every pending migration; returns their names (empty when up to date). */
export async function migrateToLatest<DB>(db: Kysely<DB>, options: MigrateOptions = {}): Promise<string[]> {
  return namesOrThrow(await migratorFor(db, options).migrateToLatest());
}

/** Undoes every migration (development and tests only); returns their names. */
export async function migrateDownAll<DB>(db: Kysely<DB>, options: MigrateOptions = {}): Promise<string[]> {
  return namesOrThrow(await migratorFor(db, options).migrateTo(NO_MIGRATIONS));
}

/** Names of the migrations not applied yet. */
export async function pendingMigrations<DB>(db: Kysely<DB>, options: MigrateOptions = {}): Promise<string[]> {
  const all = await migratorFor(db, options).getMigrations();
  return all.filter((m) => !m.executedAt).map((m) => m.name);
}
