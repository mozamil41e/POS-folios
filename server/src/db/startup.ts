import { ALL_PERMISSION_KEYS } from '../../../shared/permissions.ts';
import { kysely, type Executor } from './kysely.ts';
import { pendingMigrations } from './migrate.ts';

/**
 * What the server does with the database before it answers requests (R3.3).
 * R3.5 adds running the migrations here, under GET_LOCK; until then
 * `npm run db:migrate` creates the schema and a missing one stops the start
 * with a clear message.
 *
 * The administrator role always holds every permission, as src/server/db.ts
 * did on every start: a permission added in a later version reaches it
 * without a migration. (The code grants admins everything anyway; this keeps
 * the stored list, shown on the roles screen, true.)
 */
export class SchemaNotReadyError extends Error {
  readonly pending: string[];
  constructor(pending: string[]) {
    super(`The database schema is not up to date (pending: ${pending.join(', ')}). Run: npm run db:migrate`);
    this.name = 'SchemaNotReadyError';
    this.pending = pending;
  }
}

export async function prepareDatabase(db: Executor = kysely): Promise<void> {
  const pending = await pendingMigrations(db);
  if (pending.length > 0) throw new SchemaNotReadyError(pending);
  await db
    .updateTable('roles')
    .set({ permissions_json: JSON.stringify(ALL_PERMISSION_KEYS), is_system: 1 })
    .where('slug', '=', 'admin')
    .execute();
}
