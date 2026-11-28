import type { Kysely } from 'kysely';
import { Migrator, NO_MIGRATIONS, type MigrationResult } from 'kysely/migration';
import { MIGRATIONS } from './migrations/index.ts';

/**
 * Runs the schema migrations on MySQL / MariaDB (R3.2). Used by the tests
 * now; R3.5 runs migrateToLatest() at start-up. Kysely records what ran in
 * its kysely_migration table and, on MySQL, holds GET_LOCK while migrating,
 * so two processes never migrate at once.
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

function migratorFor<DB>(db: Kysely<DB>): Migrator {
  return new Migrator({ db, provider: { getMigrations: async () => MIGRATIONS } });
}

function namesOrThrow(outcome: { error?: unknown; results?: MigrationResult[] }): string[] {
  const results = outcome.results ?? [];
  if (outcome.error) throw new MigrationFailedError(outcome.error, results);
  return results.map((r) => r.migrationName);
}

/** Applies every pending migration; returns their names (empty when up to date). */
export async function migrateToLatest<DB>(db: Kysely<DB>): Promise<string[]> {
  return namesOrThrow(await migratorFor(db).migrateToLatest());
}

/** Undoes every migration (development and tests only); returns their names. */
export async function migrateDownAll<DB>(db: Kysely<DB>): Promise<string[]> {
  return namesOrThrow(await migratorFor(db).migrateTo(NO_MIGRATIONS));
}

/** Names of the migrations not applied yet. */
export async function pendingMigrations<DB>(db: Kysely<DB>): Promise<string[]> {
  const all = await migratorFor(db).getMigrations();
  return all.filter((m) => !m.executedAt).map((m) => m.name);
}
