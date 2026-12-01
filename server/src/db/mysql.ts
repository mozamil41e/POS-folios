import crypto from 'node:crypto';
import {
  CompiledQuery,
  Kysely,
  MysqlAdapter,
  MysqlDialect,
  sql,
  type DialectAdapter,
  type MysqlDialectConfig,
} from 'kysely';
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

/** This machine: a key fetched from it cannot be swapped on the way without access to the machine itself. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Whether a connection may ask the server for its RSA public key without TLS
 * (mysql2 3.26.0 refuses by default: GHSA-cjpv-q5r5-qmp2, GHSA-mjjr-685p-c29p,
 * GHSA-f527-9548-33jq). MySQL 8 and later need that key for caching_sha2_password
 * on the first sign-in after the server starts. Allowed only outside production
 * and only to this machine: the owner's MySQL, the tests and CI. Production
 * stays strict; Hostinger's MariaDB signs in with mysql_native_password, which
 * never asks for a key (2026-12-01).
 */
export function allowsPublicKeyRetrieval(host: string, nodeEnv: string | undefined): boolean {
  return nodeEnv !== 'production' && LOOPBACK_HOSTS.has(host.trim().toLowerCase());
}

export function poolOptions(database: DatabaseConfig): PoolOptions {
  return {
    allowPublicKeyRetrieval: allowsPublicKeyRetrieval(database.host, process.env.NODE_ENV),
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

/**
 * The migration lock (R3.5). Kysely's own MySQL lock is one fixed GET_LOCK
 * name, and GET_LOCK names are shared by every database on the server: on
 * Hostinger's shared MariaDB another customer's migrations could hold it, and
 * Kysely waits up to an hour without checking it got the lock. Ours carries
 * the database's name, waits MIGRATION_LOCK_WAIT_SECONDS and refuses to go on
 * without it. It is released when the migrations end, or by the server if the
 * process dies (the lock belongs to the connection).
 */
export const MIGRATION_LOCK_WAIT_SECONDS = 60;

export class MigrationLockTimeoutError extends Error {
  constructor(lockName: string, seconds: number) {
    super(`Another process has been migrating this database for more than ${seconds} s (lock ${lockName}).`);
    this.name = 'MigrationLockTimeoutError';
  }
}

/** One lock per database; GET_LOCK names are at most 64 characters. */
export function migrationLockName(databaseName: string): string {
  const name = `mizan_migrations_${databaseName}`;
  if (name.length <= 64) return name;
  return `mizan_migrations_${crypto.createHash('sha256').update(databaseName).digest('hex').slice(0, 40)}`;
}

class MigrationLockAdapter extends MysqlAdapter {
  readonly #lockName: string;
  readonly #waitSeconds: number;

  constructor(lockName: string, waitSeconds: number) {
    super();
    this.#lockName = lockName;
    this.#waitSeconds = waitSeconds;
  }

  override async acquireMigrationLock(db: Kysely<unknown>): Promise<void> {
    const { rows } = await sql<{ locked: number | null }>`SELECT GET_LOCK(${this.#lockName}, ${this.#waitSeconds}) AS locked`.execute(db);
    if (Number(rows[0]?.locked) !== 1) throw new MigrationLockTimeoutError(this.#lockName, this.#waitSeconds);
  }

  override async releaseMigrationLock(db: Kysely<unknown>): Promise<void> {
    await sql`SELECT RELEASE_LOCK(${this.#lockName})`.execute(db);
  }
}

class LockedMigrationsDialect extends MysqlDialect {
  readonly #adapter: DialectAdapter;

  constructor(config: MysqlDialectConfig, adapter: DialectAdapter) {
    super(config);
    this.#adapter = adapter;
  }

  override createAdapter(): DialectAdapter {
    return this.#adapter;
  }
}

export interface MysqlKyselyOptions {
  /** How long migrations wait for this database's lock (tests shorten it). */
  migrationLockWaitSeconds?: number;
}

/** A query builder on its own pool; close it with `destroy()` when done. */
export function createMysqlKysely<DB>(database: DatabaseConfig, options: MysqlKyselyOptions = {}): Kysely<DB> {
  const adapter = new MigrationLockAdapter(
    migrationLockName(database.name),
    options.migrationLockWaitSeconds ?? MIGRATION_LOCK_WAIT_SECONDS
  );
  return new Kysely<DB>({
    dialect: new LockedMigrationsDialect({
      pool: createPool(poolOptions(database)),
      onCreateConnection: async (connection) => {
        await connection.executeQuery(
          CompiledQuery.raw(
            `SET time_zone = '+00:00', sql_mode = '${SQL_MODE}', innodb_lock_wait_timeout = ${LOCK_WAIT_SECONDS}`
          )
        );
      },
    }, adapter),
    plugins: [new TimestampPlugin()],
  });
}
