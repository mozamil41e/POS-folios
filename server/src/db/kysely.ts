import type { Kysely } from 'kysely';
import { loadConfig, type DatabaseConfig } from '../config/env.ts';
import { createMysqlKysely } from './mysql.ts';
import type { Database } from './schema.ts';

/**
 * The application database (R3.3): Kysely on MySQL / MariaDB through a mysql2
 * pool, from the DB_* variables. Every request takes a connection from the
 * pool; withTransaction() keeps one connection for the whole transaction.
 *
 * Opened on import, as the SQLite file was: main.ts validates the environment
 * first, and the tests set DB_NAME to their own database before importing.
 * In tests (NODE_ENV=test) only a mizan_test_* database is accepted, so an
 * early import can never write into the development database.
 */
export class DatabaseNotConfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabaseNotConfiguredError';
  }
}

function databaseOrThrow(): DatabaseConfig {
  const database = loadConfig(process.env).database;
  if (!database) {
    throw new DatabaseNotConfiguredError(
      'No database: set DB_HOST, DB_NAME, DB_USER and DB_PASSWORD (see .env.example).'
    );
  }
  if (process.env.NODE_ENV === 'test' && !database.name.startsWith('mizan_test_')) {
    throw new DatabaseNotConfiguredError(
      `Tests use their own mizan_test_* database, never "${database.name}": ` +
        'import server modules inside the test, after createTestApp() (tests/helpers/app.ts).'
    );
  }
  return database;
}

/** The server and database the app uses (the backup opens its own connection to it, R8.6). */
export const appDatabase: DatabaseConfig = databaseOrThrow();

export const kysely: Kysely<Database> = createMysqlKysely<Database>(appDatabase);

/** What repositories take: `kysely` itself, or the `trx` of withTransaction(). */
export type Executor = Kysely<Database>;

/** Closes the pool (scripts and tests; the server keeps it open). */
export const closeDatabase = () => kysely.destroy();

export type { Database };
