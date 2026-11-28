import { CompiledQuery, Kysely, MysqlDialect } from 'kysely';
import { createPool, type PoolOptions } from 'mysql2';
import type { DatabaseConfig } from '../config/env.ts';
import { isoFromMysql, TimestampPlugin } from './timestamps.ts';

/**
 * MySQL / MariaDB connections (R3.1; the app's database since R3.3).
 *
 * Every connection gets the same settings, chosen to behave the same on the
 * owner's MySQL and on Hostinger's MariaDB:
 * - utf8mb4 with utf8mb4_unicode_ci, which both engines have (MySQL's default
 *   utf8mb4_0900_ai_ci does not exist on MariaDB);
 * - the session time zone is UTC, so CURRENT_TIMESTAMP and NOW() are UTC;
 * - DECIMAL comes back as a number, as amounts are today (DECIMAL(12,2) and
 *   DECIMAL(14,6) fit a double exactly enough to round back to the stored value);
 * - DATETIME comes back as the ISO string the code and the API always used,
 *   DATE as YYYY-MM-DD, never converted through this machine's time zone; the
 *   TimestampPlugin does the opposite on the way in (timestamps.ts);
 * - the same strict SQL mode on both engines (R3.2), whatever the server's
 *   default: a value that does not fit is refused instead of being cut, and
 *   CHECK and NOT NULL always hold;
 * - a lock is waited for 10 seconds at most (well inside Hostinger's 120 s per
 *   request), then the request fails as SERVER_BUSY and can be retried.
 * The pool stays small: Hostinger limits connections per database user.
 */
export const POOL_SIZE = 5;
export const LOCK_WAIT_SECONDS = 10;

export const SQL_MODE = [
  'STRICT_ALL_TABLES',
  'ONLY_FULL_GROUP_BY',
  'NO_ZERO_IN_DATE',
  'NO_ZERO_DATE',
  'ERROR_FOR_DIVISION_BY_ZERO',
  'NO_ENGINE_SUBSTITUTION',
].join(',');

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
    typeCast: (field, next) => {
      if (field.type === 'DATETIME' || field.type === 'TIMESTAMP') {
        const text = field.string();
        return text === null ? null : isoFromMysql(text);
      }
      return next();
    },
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
        await connection.executeQuery(
          CompiledQuery.raw(
            `SET time_zone = '+00:00', sql_mode = '${SQL_MODE}', innodb_lock_wait_timeout = ${LOCK_WAIT_SECONDS}`
          )
        );
      },
    }),
    plugins: [new TimestampPlugin()],
  });
}
