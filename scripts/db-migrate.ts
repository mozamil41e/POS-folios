// Applies the pending schema migrations to the MySQL / MariaDB database of the
// DB_* variables (R3.3):
//
//   npm run db:migrate
//
// Safe to run again: applied migrations are skipped, and Kysely holds
// GET_LOCK so two runs never migrate at once. From R3.5 the server also runs
// them itself at start-up.
const { closeDatabase, kysely } = await import('../server/src/db/kysely.ts');
const { migrateToLatest } = await import('../server/src/db/migrate.ts');

try {
  const applied = await migrateToLatest(kysely);
  console.log(applied.length > 0 ? `db:migrate: applied ${applied.join(', ')}.` : 'db:migrate: the schema is up to date.');
} catch (err) {
  console.error(`db:migrate: ${err instanceof Error ? err.message : String(err)}`);
  await closeDatabase();
  process.exit(1);
}
await closeDatabase();
