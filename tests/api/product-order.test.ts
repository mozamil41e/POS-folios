import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// The till's order of the products (owner, 2026-12-12, options 1a 2a 3a):
// one order kept on the server for every device, every active product listed
// once, a new product last. (These imports open no database.)

let t: TestApp;
let admin: string;
let cashier: string;

const post = (url: string, body: unknown, token = admin) => request(t.app).post(url).set(bearer(token)).send(body as object);
const put = (url: string, body: unknown, token = admin) => request(t.app).put(url).set(bearer(token)).send(body as object);

const activeIds = async () => (await t.all<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY id')).map((r) => Number(r.id));
/** The order the till shows: by place, ties by id. */
const tillOrder = async () =>
  (await t.all<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY sort_order, id')).map((r) => Number(r.id));
const auditCount = async () => Number((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM audit_logs'))?.n);
const lastAudit = async () => {
  const row = await t.one<{ action: string; details: unknown }>('SELECT action, details FROM audit_logs ORDER BY id DESC LIMIT 1');
  return { action: row?.action, details: (typeof row?.details === 'string' ? JSON.parse(row.details) : row?.details) as Record<string, unknown> };
};

beforeAll(async () => {
  t = await createTestApp();
  admin = await registerFirstAdmin(t.app);
  cashier = (await createUserWithRole(t.app, admin, 'cashier', 'cashier-order@test.local')).token;
});
afterAll(() => t.cleanup());

describe('the till order of the products', () => {
  it('saves the order sent (1 first), answers with the products carrying it, and logs who did it', async () => {
    const ids = (await activeIds()).reverse();
    const res = await post('/api/products/order', { ids });
    expect(res.status).toBe(200);
    expect(await tillOrder()).toEqual(ids);
    const places = new Map((res.body.products as Array<{ id: number; sort_order: number }>).map((p) => [p.id, p.sort_order]));
    expect(ids.map((id) => places.get(id))).toEqual(ids.map((_, i) => i + 1));
    expect(await lastAudit()).toEqual({ action: 'product.reorder', details: { products: ids.length, order: ids } });
  });

  it('puts a new product last', async () => {
    const before = await tillOrder();
    const res = await post('/api/products', { sku: 'ORDER-NEW', name_ar: 'صنف جديد', sell_price: 5, tax_rate: 15, kind: 'dish' });
    expect(res.status).toBe(201);
    expect(await tillOrder()).toEqual([...before, res.body.product.id]);
  });

  it('refuses a list that no longer matches the active products (409) and changes nothing', async () => {
    const ids = await tillOrder();
    const audits = await auditCount();
    const missing = await post('/api/products/order', { ids: ids.slice(1) });
    expect(missing.status).toBe(409);
    expect(missing.body.code).toBe('PRODUCT_ORDER_STALE');
    expect((await post('/api/products/order', { ids: [...ids, 999_999] })).body.code).toBe('PRODUCT_ORDER_STALE');

    // A disabled product is no longer on the till: a list that still has it is stale.
    const disabled = ids[0];
    expect((await post(`/api/products/${disabled}/deactivate`, {})).status).toBe(200);
    const withDisabled = await post('/api/products/order', { ids: [...ids].reverse() });
    expect(withDisabled.status).toBe(409);
    expect(await tillOrder()).toEqual(ids.slice(1));
    expect((await post(`/api/products/${disabled}/activate`, {})).status).toBe(200);
    // Only the disabling and enabling were logged, never a refused order.
    expect(await auditCount()).toBe(audits + 2);
  });

  it('refuses what is not a list of distinct product ids (400)', async () => {
    const ids = await tillOrder();
    for (const body of [{ ids: [ids[0], ids[0]] }, { ids: 'x' }, { ids: [] }, { ids: [1.5] }, { ids: ['1'] }, {}]) {
      const res = await post('/api/products/order', body);
      expect({ body, status: res.status, code: res.body.code }).toEqual({ body, status: 400, code: 'VALIDATION_FAILED' });
    }
  });

  it('is for inventory.manage only: a cashier sells in the order, never sets it', async () => {
    const ids = await tillOrder();
    expect((await post('/api/products/order', { ids: [...ids].reverse() }, cashier)).status).toBe(403);
    expect((await put('/api/v1/products/order', { ids: [...ids].reverse() }, cashier)).status).toBe(403);
    expect(await tillOrder()).toEqual(ids);
  });

  it('API v1: PUT /api/v1/products/order answers with the active products', async () => {
    const ids = (await activeIds()).reverse();
    const res = await put('/api/v1/products/order', { ids });
    expect(res.status).toBe(200);
    const rows = res.body.data as Array<{ id: number; sort_order: number }>;
    expect([...rows].sort((a, b) => a.sort_order - b.sort_order).map((p) => p.id)).toEqual(ids);
    expect(res.body.meta.total).toBe(ids.length);
  });

  it('saves a long list in several statements (500 each)', async () => {
    const stamp = new Date().toISOString().slice(0, 23).replace('T', ' ');
    const piece = (await t.one<{ id: number }>("SELECT id FROM units WHERE code = 'piece'"))?.id;
    const values = Array.from(
      { length: 620 },
      (_, i) => `('BULK-${i}', 'صنف ${i}', 'Item ${i}', 'عام', 'General', 'حبة', 'Pcs', ${piece}, 1, 2, '${stamp}', '${stamp}')`
    );
    await t.run(
      `INSERT INTO products (sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, base_unit_id, cost_price, sell_price, created_at, updated_at) VALUES ${values.join(', ')}`
    );
    const ids = (await activeIds()).reverse();
    expect(ids.length).toBeGreaterThan(620);
    expect((await post('/api/products/order', { ids })).status).toBe(200);
    expect(await tillOrder()).toEqual(ids);
    const places = await t.all<{ sort_order: number }>('SELECT sort_order FROM products WHERE active = 1 ORDER BY sort_order');
    expect(places.map((r) => Number(r.sort_order))).toEqual(ids.map((_, i) => i + 1));
  });
});

const server = testServer();

describe.skipIf(!server)('migration 010 on a database that already has products', () => {
  it('gives each existing product its id as its place, so the till keeps its order', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const before = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name < '010-product-order'));
      await migrateToLatest(db.kysely, { migrations: before });
      for (const id of [3, 8, 21]) {
        await sql`INSERT INTO products (id, sku, name_ar, name_en, category_ar, category_en, unit_ar, unit_en, cost_price, sell_price, created_at, updated_at)
                  VALUES (${id}, ${`OLD-${id}`}, 'صنف', 'Item', 'عام', 'General', 'حبة', 'Pcs', 1, 2, NOW(3), NOW(3))`.execute(db.kysely);
      }
      expect(await migrateToLatest(db.kysely)).toEqual(['010-product-order', '011-units', '012-purchase-units', '013-recipes', '014-production', '015-waste', '016-order-type', '017-shifts', '018-shift-midnight-close']);
      const rows = (await sql<{ id: number; sort_order: number }>`SELECT id, sort_order FROM products ORDER BY id`.execute(db.kysely)).rows;
      expect(rows.map((r) => [Number(r.id), Number(r.sort_order)])).toEqual([
        [3, 3],
        [8, 8],
        [21, 21],
      ]);
    } finally {
      await db.drop();
    }
  });
});
