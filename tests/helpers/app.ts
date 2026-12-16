import request from 'supertest';
import type { Express } from 'express';
import { CompiledQuery, sql, type Kysely } from 'kysely';
import type { Database } from '../../server/src/db/schema.ts';
import { mysqlDateTime } from '../../server/src/db/timestamps.ts';
import { createDatabase, dropTestDatabase, newTestDatabaseName, testServer } from './mysql.ts';

/**
 * The app under test on a MySQL / MariaDB database of its own (R3.3).
 *
 * `db` is the app's own query builder, on the test database. For rows a
 * test sets up or checks directly, `one`, `all` and `run` take plain SQL
 * with ? placeholders (ISO time stamps in the parameters are converted).
 */
export interface TestApp {
  app: Express;
  db: Kysely<Database>;
  databaseName: string;
  one: <T = Record<string, unknown>>(statement: string, params?: readonly unknown[]) => Promise<T | undefined>;
  all: <T = Record<string, unknown>>(statement: string, params?: readonly unknown[]) => Promise<T[]>;
  run: (statement: string, params?: readonly unknown[]) => Promise<{ affectedRows: number; insertId: number }>;
  /** Closes the pool and drops the test database. */
  cleanup: () => Promise<void>;
}

export interface TestAppOptions {
  /** Value of SETUP_TOKEN for this file. Unset by default (local-development behaviour). */
  setupToken?: string;
  /**
   * Value of TRUST_PROXY. Unset by default (no proxy, like local development).
   * Set it to '1' to simulate clients behind Hostinger's proxy with X-Forwarded-For.
   */
  trustProxy?: string;
  /**
   * Load the demo workspace (server/src/db/seeds/demo.ts) into the empty
   * database. Default true: most tests use its fixed catalogue (SEED).
   * Production never has it (R1.7); pass false to test a real first start.
   */
  demoData?: boolean;
}

/** One test database per test file: Vitest loads this module again for every file. */
let fileDatabase: string | undefined;

/**
 * Builds the real app (createApp in server/src/app.ts, the same code the server
 * runs) on a new MySQL / MariaDB database: migrated as production is, plus the
 * demo workspace unless `demoData: false`. Call it once per test file in
 * beforeAll and `await t.cleanup()` in afterAll. A second call in the same
 * file returns the same database (the app's database module is loaded once).
 * The server comes from the DB_* variables; only a server on this machine and
 * only mizan_test_* databases are ever used (tests/helpers/mysql.ts).
 */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const server = testServer();
  if (!server) {
    throw new Error(
      'API tests need a MySQL / MariaDB server: set DB_HOST, DB_NAME, DB_USER and DB_PASSWORD (see .env.example).'
    );
  }
  if (!fileDatabase) {
    fileDatabase = newTestDatabaseName();
    await createDatabase(server, fileDatabase);
  }
  const databaseName = fileDatabase;
  process.env.DB_NAME = databaseName;
  if (options.setupToken) {
    process.env.SETUP_TOKEN = options.setupToken;
  } else {
    delete process.env.SETUP_TOKEN;
  }
  if (options.trustProxy) {
    process.env.TRUST_PROXY = options.trustProxy;
  } else {
    delete process.env.TRUST_PROXY;
  }

  const { kysely, closeDatabase } = await import('../../server/src/db/kysely.ts');
  // A top-level import of a server module opens the pool before DB_NAME is set
  // here (kysely.ts then refuses anything but mizan_test_*, or picks another
  // file's database). Fail loudly instead of sharing data between files.
  const { rows } = await sql<{ name: string | null }>`SELECT DATABASE() AS name`.execute(kysely);
  if (rows[0]?.name !== databaseName) {
    throw new Error(
      `The database was opened on ${rows[0]?.name ?? 'nothing'} before createTestApp() chose ${databaseName}. ` +
        'Import server modules inside the test (await import(...)) after createTestApp().'
    );
  }
  // The server's own start-up step: migrations (R3.5) and the admin role refresh.
  const { prepareDatabase } = await import('../../server/src/db/startup.ts');
  await prepareDatabase(kysely);

  const { createApp } = await import('../../server/src/app.ts');
  const { app } = createApp();
  if (options.demoData !== false) {
    // Skipped automatically when the database already holds business data.
    const { seedDemoData } = await import('../../server/src/db/seeds/demo.ts');
    await seedDemoData(kysely);
  }

  const query = (statement: string, params: readonly unknown[] = []) =>
    kysely.executeQuery(CompiledQuery.raw(statement, params.map(mysqlDateTime)));

  return {
    app,
    db: kysely,
    databaseName,
    one: async <T,>(statement: string, params?: readonly unknown[]) => (await query(statement, params)).rows[0] as T | undefined,
    all: async <T,>(statement: string, params?: readonly unknown[]) => (await query(statement, params)).rows as T[],
    run: async (statement: string, params?: readonly unknown[]) => {
      const result = await query(statement, params);
      return { affectedRows: Number(result.numAffectedRows ?? 0), insertId: Number(result.insertId ?? 0) };
    },
    cleanup: async () => {
      delete process.env.SETUP_TOKEN;
      delete process.env.TRUST_PROXY;
      await closeDatabase();
      await dropTestDatabase(server, databaseName);
      fileDatabase = undefined;
    },
  };
}

/**
 * Makes the database refuse new rows in `table` until the returned function
 * undoes it: the database failing in the middle of a request (R3.3). With
 * `allowed`, only rows outside that SQL condition are refused (a CHECK the
 * existing rows already meet); without it, every insert fails on a new
 * NOT NULL column without a default (strict mode). SQLite tests used
 * triggers; on MySQL those need the SUPER privilege when binary logging is on.
 */
export async function failInserts(t: TestApp, table: string, allowed?: string): Promise<() => Promise<void>> {
  if (allowed) {
    await t.run(`ALTER TABLE ${table} ADD CONSTRAINT test_fail_${table} CHECK (${allowed})`);
    return async () => {
      await t.run(`ALTER TABLE ${table} DROP CONSTRAINT test_fail_${table}`);
    };
  }
  await t.run(`ALTER TABLE ${table} ADD COLUMN test_fail_marker INT NOT NULL`);
  return async () => {
    await t.run(`ALTER TABLE ${table} DROP COLUMN test_fail_marker`);
  };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export const ADMIN = {
  full_name: 'Owner Admin',
  email: 'admin@test.local',
  password: 'admin-pass-123',
};

/** Completes first-run setup: creates the first (admin) account on an empty system. */
/**
 * The first administrator's token. Nothing is sold without an open shift
 * (owner, 2026-12-16), so it also opens one with a float of 0, as the till
 * would before the first sale; `{ shift: false }` leaves the drawer closed
 * (the shift tests themselves).
 */
export async function registerFirstAdmin(app: Express, options: { shift?: boolean } = {}): Promise<string> {
  const res = await request(app).post('/api/auth/register').send(ADMIN);
  if (res.status !== 201) {
    throw new Error(`Admin registration failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const token = res.body.token as string;
  if (options.shift !== false) await openShift(app, token);
  return token;
}

/** Opens the drawer's shift (shifts.operate) with this float; the shift's id. */
export async function openShift(app: Express, token: string, openingFloat = 0): Promise<number> {
  const res = await request(app).post('/api/v1/shifts').set(bearer(token)).send({ opening_float: openingFloat });
  if (res.status !== 201) throw new Error(`Opening a shift failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data.id as number;
}

export async function roleIdBySlug(app: Express, adminToken: string, slug: string): Promise<number> {
  const res = await request(app).get('/api/roles').set(bearer(adminToken));
  const role = (res.body.roles as Array<{ id: number; slug: string }>).find((r) => r.slug === slug);
  if (!role) throw new Error(`Role not found: ${slug}`);
  return role.id;
}

/** Creates a user through the admin API and logs them in. */
export async function createUserWithRole(
  app: Express,
  adminToken: string,
  roleSlug: string,
  email: string,
  password = 'user-pass-123'
): Promise<{ token: string; userId: number }> {
  const roleId = await roleIdBySlug(app, adminToken, roleSlug);
  const created = await request(app)
    .post('/api/users')
    .set(bearer(adminToken))
    .send({ full_name: `${roleSlug} user`, email, phone: '', password, role_id: roleId, is_active: true });
  if (created.status !== 201) {
    throw new Error(`User creation failed: ${created.status} ${JSON.stringify(created.body)}`);
  }
  const login = await request(app).post('/api/auth/login').send({ email, password });
  return { token: login.body.token as string, userId: created.body.userId as number };
}

export async function getBootstrap(app: Express, token: string) {
  const res = await request(app).get('/api/bootstrap').set(bearer(token));
  if (res.status !== 200) throw new Error(`Bootstrap failed: ${res.status}`);
  return res.body;
}

export async function stockOf(app: Express, token: string, productId: number): Promise<number> {
  const body = await getBootstrap(app, token);
  const product = (body.products as Array<{ id: number; stock_qty: number }>).find((p) => p.id === productId);
  if (!product) throw new Error(`Product not found: ${productId}`);
  return product.stock_qty;
}

/**
 * Seeded catalogue used by the tests (see SEED_PRODUCTS in server/src/db/seeds/demo.ts):
 * prices are VAT-exclusive, tax rate 15%.
 */
export const SEED = {
  milk: { id: 1, price: 11.74, stock: 64 },
  rice: { id: 2, price: 42.61, stock: 32 },
  coffee: { id: 5, price: 29.57, stock: 9 },
  water: { id: 6, price: 13.91, stock: 95 },
  juiceOutOfStock: { id: 14, stock: 0 },
  supplierId: 1,
} as const;
