import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import { createConnection } from 'mysql2/promise';
import { loadConfig, type DatabaseConfig } from '../../server/src/config/env.ts';
import { allowsPublicKeyRetrieval, createMysqlKysely } from '../../server/src/db/mysql.ts';

/**
 * Temporary MySQL / MariaDB databases for tests (R3.1).
 *
 * The server comes from the DB_* variables: the owner's local MySQL, or the
 * service container in CI. Two rules protect every other database:
 * - only a server on this machine is accepted, so the tests can never run
 *   against Hostinger's database by mistake;
 * - only databases named mizan_test_<digits/letters> are created or dropped;
 *   DB_NAME itself (the development database) is never touched.
 */
export const TEST_DATABASE_PREFIX = 'mizan_test_';
const TEST_DATABASE_NAME = /^mizan_test_[a-z0-9_]{1,40}$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertSafeTestServer(server: DatabaseConfig): void {
  if (!LOCAL_HOSTS.has(server.host)) {
    throw new Error(
      `Refusing to run database tests against ${server.host}: only a server on this machine (localhost) is allowed.`
    );
  }
}

export function assertTestDatabaseName(name: string): void {
  if (!TEST_DATABASE_NAME.test(name)) {
    throw new Error(`Refusing to touch database "${name}": test databases must match ${TEST_DATABASE_NAME}.`);
  }
}

/** The database server for tests, or undefined when no DB_* variable is set. */
export function testServer(env: NodeJS.ProcessEnv = process.env): DatabaseConfig | undefined {
  const server = loadConfig({ ...env, NODE_ENV: 'test' }).database;
  if (server) assertSafeTestServer(server);
  return server;
}

export interface TestDatabase<DB> {
  name: string;
  kysely: Kysely<DB>;
  /** Closes the pool and drops the database. */
  drop: () => Promise<void>;
}

async function runOnServer(server: DatabaseConfig, statement: string): Promise<void> {
  // No default database: the test database may not exist yet.
  const connection = await createConnection({
    // The same rule as the app's pool (mysql2 3.26.0): the key only from this machine, never in production.
    allowPublicKeyRetrieval: allowsPublicKeyRetrieval(server.host, process.env.NODE_ENV),
    host: server.host,
    port: server.port,
    user: server.user,
    password: server.password,
    charset: 'utf8mb4_unicode_ci',
  });
  try {
    await connection.query(statement);
  } finally {
    await connection.end();
  }
}

export async function dropTestDatabase(server: DatabaseConfig, name: string): Promise<void> {
  assertSafeTestServer(server);
  assertTestDatabaseName(name);
  await runOnServer(server, `DROP DATABASE IF EXISTS \`${name}\``);
}

/** A fresh mizan_test_* name: this process and random letters. */
export function newTestDatabaseName(): string {
  const name = `${TEST_DATABASE_PREFIX}${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
  assertTestDatabaseName(name);
  return name;
}

/** Creates an empty test database (the same checks as for dropping one). */
export async function createDatabase(server: DatabaseConfig, name: string): Promise<void> {
  assertSafeTestServer(server);
  assertTestDatabaseName(name);
  await runOnServer(server, `CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
}

/** A new, empty database of its own, with its own pool (database-only tests). */
export async function createTestDatabase<DB = Record<string, never>>(server: DatabaseConfig): Promise<TestDatabase<DB>> {
  const name = newTestDatabaseName();
  await createDatabase(server, name);
  const kysely = createMysqlKysely<DB>({ ...server, name });
  return {
    name,
    kysely,
    drop: async () => {
      await kysely.destroy();
      await dropTestDatabase(server, name);
    },
  };
}
