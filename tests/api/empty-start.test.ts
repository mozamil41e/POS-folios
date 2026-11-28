import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer, type TestDatabase } from '../helpers/mysql.ts';

// R1.7 (H4), approved option (a): production always starts empty. Demo data
// exists only through `npm run seed:dev` in development. On MySQL / MariaDB
// since R3.3: the migrations create the roles and settings, nothing else.
const BUSINESS_TABLES = [
  'products',
  'stock_movements',
  'customers',
  'suppliers',
  'purchases',
  'purchase_items',
  'invoices',
  'invoice_items',
  'vouchers',
  'held_carts',
];

let t: TestApp;
const countOf = async (table: string) => ((await t.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)) ?? { n: -1 }).n;
const counts = async () => Promise.all(BUSINESS_TABLES.map(async (table) => ({ table, rows: await countOf(table) })));
const empty = BUSINESS_TABLES.map((table) => ({ table, rows: 0 }));

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
});
afterAll(() => t.cleanup());

describe('first start without demo data (R1.7)', () => {
  it('creates no business records at all', async () => {
    expect(await counts()).toEqual(empty);
  });

  it('still creates what the system needs: the default roles and a neutral settings row', async () => {
    expect(await countOf('roles')).toBe(4);
    const settings = await t.one('SELECT name_ar, name_en, vat_number, cr_number FROM organization_settings WHERE id = 1');
    expect(settings).toEqual({ name_ar: 'اسم المطعم', name_en: 'Restaurant name', vat_number: '', cr_number: '' });
  });

  it('gives the first administrator an empty workspace', async () => {
    const token = await registerFirstAdmin(t.app);
    const body = await getBootstrap(t.app, token);
    for (const key of ['products', 'customers', 'suppliers', 'purchases', 'invoices', 'movements', 'vouchers', 'heldCarts']) {
      expect({ key, value: body[key] }).toEqual({ key, value: [] });
    }
    expect(body.roles).toHaveLength(4);
    expect(body.users).toHaveLength(1);
  });

  it('never brings demo data back on a restart, even after a table was emptied', async () => {
    // H4: deleting every voucher used to restore the demo vouchers on restart.
    const token = (await request(t.app).post('/api/auth/login').send({ email: 'admin@test.local', password: 'admin-pass-123' })).body
      .token as string;
    const created = await request(t.app)
      .post('/api/vouchers')
      .set(bearer(token))
      .send({ voucher_type: 'receipt', payment_channel: 'cash', party_name: 'Opening float', amount: 100, voucher_date: '2026-11-24' });
    expect(created.status).toBe(201);
    await t.run('DELETE FROM vouchers');

    // Two restarts: the start-up step of the server, twice.
    const { prepareDatabase } = await import('../../server/src/db/startup.ts');
    await prepareDatabase(t.db);
    await prepareDatabase(t.db);
    expect(await counts()).toEqual(empty);
  });

  it('first numbers start at 00001', async () => {
    const token = (await request(t.app).post('/api/auth/login').send({ email: 'admin@test.local', password: 'admin-pass-123' })).body
      .token as string;
    const res = await request(t.app)
      .post('/api/vouchers')
      .set(bearer(token))
      .send({ voucher_type: 'payment', payment_channel: 'cash', party_name: 'Supplier', amount: 10, voucher_date: '2026-11-24' });
    expect(res.body.voucher.voucher_number).toMatch(/^PAY-\d{4}-00001$/);
  });
});

describe('seedDemoData guards (R1.7)', () => {
  it('refuses to run in production', async () => {
    const { seedDemoData } = await import('../../server/src/db/seeds/demo.ts');
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(seedDemoData(t.db)).rejects.toThrow('DEMO_DATA_IN_PRODUCTION');
    } finally {
      process.env.NODE_ENV = previous;
    }
    expect(await countOf('products')).toBe(0);
  });

  it('adds nothing to a database that already has business data', async () => {
    const { seedDemoData } = await import('../../server/src/db/seeds/demo.ts');
    await t.run(
      `INSERT INTO customers (name_ar, name_en, vat_number, cr_number, address_ar, phone, created_at)
       VALUES ('عميل حقيقي', 'Real customer', '', '', '', '', ?)`,
      [new Date().toISOString()]
    );
    expect(await seedDemoData(t.db)).toBe(false);
    expect(await countOf('products')).toBe(0);
    expect(await countOf('customers')).toBe(1);
  });
});

describe('npm run seed:dev (R1.7)', () => {
  const tsxCli = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
  // A second, migrated database of its own: the script's target.
  let target: TestDatabase<Record<string, never>>;

  beforeAll(async () => {
    const server = testServer();
    if (!server) throw new Error('no database server');
    target = await createTestDatabase(server);
    const { migrateToLatest } = await import('../../server/src/db/migrate.ts');
    await migrateToLatest(target.kysely);
  });
  afterAll(async () => {
    await target?.drop();
  });

  const run = (nodeEnv: string) =>
    spawnSync(process.execPath, [tsxCli, 'scripts/seed-dev.ts'], {
      env: { ...process.env, DB_NAME: target.name, NODE_ENV: nodeEnv },
      encoding: 'utf8',
    });
  const products = async () => Number((await sql<{ n: number }>`SELECT COUNT(*) AS n FROM products`.execute(target.kysely)).rows[0]?.n);

  it('refuses with NODE_ENV=production and adds nothing', async () => {
    const res = run('production');
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('NODE_ENV=production');
    expect(await products()).toBe(0);
  });

  it('loads the demo workspace into an empty development database, once', async () => {
    const first = run('development');
    expect({ status: first.status, stderr: first.stderr }).toMatchObject({ status: 0 });
    expect(await products()).toBe(14);

    const second = run('development');
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('already has business data');
    expect(await products()).toBe(14);
  });
});
