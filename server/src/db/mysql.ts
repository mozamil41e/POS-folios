import { CompiledQuery, Kysely, MysqlDialect } from 'kysely';
import { createPool, type PoolOptions } from 'mysql2';
import type { DatabaseConfig } from '../config/env.ts';

/**
 * MySQL / MariaDB connections (R3.1). Not used by the app yet: the switch from
 * SQLite comes in R3.3.
 *
 * Every connection gets the same settings, chosen to behave the same on the
 * owner's MySQL and on Hostinger's MariaDB:
 * - utf8mb4 with utf8mb4_unicode_ci, which both engines have (MySQL's default
 *   utf8mb4_0900_ai_ci does not exist on MariaDB);
 * - the session time zone is UTC, so CURRENT_TIMESTAMP and NOW() are UTC;
 * - DECIMAL comes back as a number, as amounts are today (DECIMAL(12,2) and
 *   DECIMAL(14,6) fit a double exactly enough to round back to the stored value);
 * - DATETIME comes back as the server's text and is never converted through
 *   this machine's time zone (R3.3 maps it to the ISO strings the API returns).
 * The pool stays small: Hostinger limits connections per database user.
 */
export const POOL_SIZE = 5;

export function poolOptions(database: DatabaseConfig): PoolOptions {
  return {
    host: database.host,
    port: database.port,
    user: database.user,
    password: database.password,
    database: database.name,
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z',
    dateStrings: true,
    decimalNumbers: true,
    supportBigNumbers: true,
    connectionLimit: POOL_SIZE,
    waitForConnections: true,
    enableKeepAlive: true,
  };
}

/** A query builder on its own pool; close it with `destroy()` when done. */
export function createMysqlKysely<DB>(database: DatabaseConfig): Kysely<DB> {
  return new Kysely<DB>({
    dialect: new MysqlDialect({
      pool: createPool(poolOptions(database)),
      onCreateConnection: async (connection) => {
        await connection.executeQuery(CompiledQuery.raw("SET time_zone = '+00:00'"));
      },
    }),
  });
}
