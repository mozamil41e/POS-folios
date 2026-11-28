import { ALL_PERMISSION_KEYS } from '../../../shared/permissions.ts';
import type { Logger } from '../logger.ts';
import type { Executor } from './kysely.ts';
import { migrateToLatest, type MigrateOptions } from './migrate.ts';

/**
 * What the server does with the database before it answers requests.
 *
 * R3.5: it applies the pending migrations itself, under this database's own
 * lock (two processes starting together: one migrates, the other waits and
 * finds nothing left). A migration that fails, or a lock not obtained within
 * a minute, throws: main.ts then refuses to start, so the site never runs on
 * a half-built schema. Tables a destructive migration touches are copied
 * first (migrate.ts) and each copy is logged.
 *
 * The administrator role always holds every permission, as src/server/db.ts
 * did on every start: a permission added in a later version reaches it
 * without a migration. (The code grants admins everything anyway; this keeps
 * the stored list, shown on the roles screen, true.)
 *
 * It takes the database from its caller (the server passes the app's pool), so
 * importing this file opens nothing.
 */
export interface PrepareOptions {
  logger?: Logger;
  /** Tests run their own migrations; the app's list by default. */
  migrations?: MigrateOptions['migrations'];
}

/** Returns the names of the migrations it applied (empty when none was pending). */
export async function prepareDatabase(db: Executor, options: PrepareOptions = {}): Promise<string[]> {
  const { logger } = options;
  const applied = await migrateToLatest(db, {
    migrations: options.migrations,
    onBackup: (backup) =>
      logger?.info(
        { migration: backup.migration, table: backup.table, copy: backup.copy, kept: !backup.created },
        backup.created ? 'table copied before a destructive migration' : 'earlier copy kept before a destructive migration'
      ),
  });
  if (applied.length > 0) logger?.info({ applied }, 'database migrated');
  await db
    .updateTable('roles')
    .set({ permissions_json: JSON.stringify(ALL_PERMISSION_KEYS), is_system: 1 })
    .where('slug', '=', 'admin')
    .execute();
  return applied;
}
