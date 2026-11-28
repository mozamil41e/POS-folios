import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, type DatabaseConfig } from '../../server/src/config/env.ts';
import { createLogger } from '../../server/src/logger.ts';
import {
  assertSafeTestServer,
  assertTestDatabaseName,
  createTestDatabase,
  testServer,
  type TestDatabase,
} from '../helpers/mysql.ts';

// R3.1: the MySQL / MariaDB connection, ready before the app moves to it (R3.3).
// The settings tests need no database. The connection tests need a server
// (DB_* variables): always present in CI, optional on a developer's machine.

const BASE = { NODE_ENV: 'test' };
const DB = { DB_HOST: 'localhost', DB_NAME: 'mizan_dev', DB_USER: 'mizan', DB_PASSWORD: 'p@ss:/word with space ' };

function problemsOf(env: Record<string, string>): string[] {
  try {
    loadConfig({ ...BASE, ...env });
    return [];
  } catch (error) {
    return error instanceof ConfigError ? error.problems : [`not a ConfigError: ${String(error)}`];
  }
}

describe('database settings (R3.1)', () => {
  it('are optional: none set means no database yet', () => {
    expect(loadConfig(BASE).database).toBeUndefined();
  });

  it('read all five, with port 3306 by default and the password exactly as given', () => {
    expect(loadConfig({ ...BASE, ...DB }).database).toEqual({
      host: 'localhost',
      port: 3306,
      name: 'mizan_dev',
      user: 'mizan',
      password: 'p@ss:/word with space ',
    });
    expect(loadConfig({ ...BASE, ...DB, DB_PORT: '3307' }).database?.port).toBe(3307);
    // A local account without a password.
    expect(loadConfig({ ...BASE, DB_HOST: 'localhost', DB_NAME: 'mizan_dev', DB_USER: 'root' }).database?.password).toBe('');
  });

  it('are required in production since the switch to MySQL (R3.3)', () => {
    expect(problemsOf({ NODE_ENV: 'production', SETUP_TOKEN: 'a-long-enough-setup-token' })).toEqual([
      'DB_HOST: required in production (the database created in Hostinger hPanel).',
      'DB_NAME: required in production (the database created in Hostinger hPanel).',
      'DB_USER: required in production (the database created in Hostinger hPanel).',
    ]);
    expect(loadConfig({ NODE_ENV: 'production', SETUP_TOKEN: 'a-long-enough-setup-token', ...DB }).database?.name).toBe('mizan_dev');
  });

  it('refuse a partial or invalid connection, naming the variable and never the password', () => {
    expect(problemsOf({ DB_HOST: 'localhost', DB_PASSWORD: 'secret-value' })).toEqual([
      'DB_NAME: required when any DB_* variable is set.',
      'DB_USER: required when any DB_* variable is set.',
    ]);
    const badPort = problemsOf({ ...DB, DB_PORT: 'abc' });
    expect(badPort).toHaveLength(1);
    expect(badPort[0]).toMatch(/^DB_PORT: /);
    expect(problemsOf({ ...DB, DB_NAME: 'mizan-dev`; DROP DATABASE x' })[0]).toMatch(/^DB_NAME: letters, digits and _ only/);
    expect(JSON.stringify([badPort, problemsOf({ DB_PASSWORD: 'secret-value' })])).not.toContain('secret-value');
  });

  it('keep the password out of the logs', () => {
    const lines: string[] = [];
    const logger = createLogger('info', { write: (line: string) => void lines.push(line) });
    const database = loadConfig({ ...BASE, ...DB }).database;
    logger.info({ database }, 'database');
    logger.info({ config: { database } }, 'nested');
    logger.info({ DB_PASSWORD: DB.DB_PASSWORD }, 'raw variable');
    const output = lines.join('');
    expect(output).not.toContain('p@ss');
    expect(output.match(/\[redacted\]/g)).toHaveLength(3);
  });
});

describe('test databases (R3.1)', () => {
  const remote: DatabaseConfig = { host: 'srv123.hstgr.io', port: 3306, name: 'u1_mizan', user: 'u1', password: '' };

  it('only ever touch names that start with mizan_test_', () => {
    expect(() => assertTestDatabaseName('mizan_dev')).toThrow(/Refusing to touch database "mizan_dev"/);
    expect(() => assertTestDatabaseName('mizan_test_1`; DROP DATABASE mizan_dev; --')).toThrow(/Refusing to touch/);
    expect(() => assertTestDatabaseName('mizan_test_')).toThrow(/Refusing to touch/);
    expect(() => assertTestDatabaseName('mizan_test_123_ab12cd34')).not.toThrow();
  });

  it('only run against a server on this machine', () => {
    expect(() => assertSafeTestServer(remote)).toThrow(/Refusing to run database tests against srv123\.hstgr\.io/);
    for (const host of ['localhost', '127.0.0.1', '::1']) {
      expect(() => assertSafeTestServer({ ...remote, host })).not.toThrow();
    }
    expect(() => testServer({ DB_HOST: 'srv123.hstgr.io', DB_NAME: 'u1_mizan', DB_USER: 'u1' })).toThrow(/Refusing/);
  });
});

const server = testServer();

it.runIf(process.env.CI === 'true')('CI provides a database server', () => {
  expect(server).toBeDefined();
});

describe.skipIf(!server)('the MySQL / MariaDB connection (R3.1)', () => {
  let t: TestDatabase<Record<string, never>>;

  beforeAll(async () => {
    if (!server) throw new Error('no database server');
    t = await createTestDatabase(server);
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('talks to the server in UTC', async () => {
    const { rows } = await sql<{ version: string; tz: string; drift: number }>`
      SELECT VERSION() AS version, @@session.time_zone AS tz, TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()) AS drift
    `.execute(t.kysely);
    expect(rows[0].version).toMatch(/^\d+\.\d+/);
    expect(rows[0].tz).toBe('+00:00');
    expect(rows[0].drift).toBe(0);
  });

  it('returns DECIMAL as a number and DATETIME as the ISO string the API always used (R3.3)', async () => {
    const { rows } = await sql<{ amount: number; cost: number; at: string }>`
      SELECT CAST(12.34 AS DECIMAL(12,2)) AS amount,
             CAST(0.123456 AS DECIMAL(14,6)) AS cost,
             CAST('2026-11-28 12:34:56.789' AS DATETIME(3)) AS at
    `.execute(t.kysely);
    expect(rows[0]).toEqual({ amount: 12.34, cost: 0.123456, at: '2026-11-28T12:34:56.789Z' });
  });

  it('stores Arabic text and four-byte emoji as they are', async () => {
    const text = 'مطعم الميزان 🍵 – شاي بالنعناع';
    await sql`
      CREATE TABLE notes (id INT AUTO_INCREMENT PRIMARY KEY, body VARCHAR(100) NOT NULL)
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `.execute(t.kysely);
    await sql`INSERT INTO notes (body) VALUES (${text})`.execute(t.kysely);
    const { rows } = await sql<{ body: string }>`SELECT body FROM notes`.execute(t.kysely);
    expect(rows).toEqual([{ body: text }]);
  });

  it('creates and drops a test database of its own', async () => {
    if (!server) throw new Error('no database server');
    const other = await createTestDatabase(server);
    const exists = async () =>
      (await sql<{ name: string }>`SELECT SCHEMA_NAME AS name FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ${other.name}`.execute(t.kysely))
        .rows.length;
    expect(await exists()).toBe(1);
    await other.drop();
    expect(await exists()).toBe(0);
  });
});
