import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// Dine-in or takeaway (owner, 2026-12-15, options 2a 3a 4a; migration 016).
// The till and the sale form ask for it on every sale, with no default; the
// server keeps it on the invoice, its credit note, a held cart, the ledger and
// its export, and still takes a sale without it (null), so a till page opened
// before the deploy keeps selling.

let t: TestApp;
let admin: string;
let tea: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  admin = await registerFirstAdmin(t.app);
  const res = await request(t.app)
    .post('/api/products')
    .set(bearer(admin))
    .send({ sku: 'TEA', name_ar: 'شاي', sell_price: 11.5, tax_rate: 15, stock_qty: 100 });
  tea = res.body.product.id as number;
});
afterAll(() => t.cleanup());

const SALE = { items: [{ product_id: 0, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 };
const sell = (body: Record<string, unknown> = {}) =>
  request(t.app)
    .post('/api/invoices')
    .set(bearer(admin))
    .send({ ...SALE, items: [{ product_id: tea, qty: 1 }], ...body });
const stored = async (id: number) =>
  (await t.one<{ order_type: string | null }>('SELECT order_type FROM invoices WHERE id = ?', [id]))?.order_type;
const invoiceCount = async () => (await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM invoices'))?.n;

describe('a sale keeps its order type', () => {
  it('stores dine-in or takeaway and answers it with the invoice', async () => {
    for (const type of ['dine_in', 'takeaway'] as const) {
      const res = await sell({ order_type: type });
      expect(res.status).toBe(201);
      expect(res.body.invoice.order_type).toBe(type);
      expect(await stored(res.body.invoice.id)).toBe(type);
    }
  });

  it('takes a sale without one as not stated (a till page opened before the deploy)', async () => {
    for (const missing of [{}, { order_type: null }]) {
      const res = await sell(missing);
      expect(res.status).toBe(201);
      expect(res.body.invoice.order_type).toBeNull();
      expect(await stored(res.body.invoice.id)).toBeNull();
    }
  });

  it('refuses any other value, an empty one too (as for the payment method), and saves nothing', async () => {
    const before = await invoiceCount();
    for (const wrong of ['delivery', 'DINE_IN', '', 5, true]) {
      const res = await sell({ order_type: wrong });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field: 'order_type', reason: 'INVALID_CHOICE' });
    }
    expect(await invoiceCount()).toBe(before);
  });

  it('writes it in the audit trail of the sale', async () => {
    const res = await sell({ order_type: 'dine_in' });
    const audit = await t.one<{ details: string }>(
      "SELECT details FROM audit_logs WHERE action = 'invoice.create' AND entity_id = ? ORDER BY id DESC LIMIT 1",
      [String(res.body.invoice.id)]
    );
    expect(JSON.parse(audit?.details ?? '{}')).toMatchObject({ order_type: 'dine_in' });
  });

  it('copies it to the credit note of the sale', async () => {
    const sale = (await sell({ order_type: 'takeaway' })).body.invoice;
    const note = await request(t.app).post(`/api/invoices/${sale.id}/credit-note`).set(bearer(admin));
    expect(note.status).toBe(201);
    expect(note.body.invoice).toMatchObject({ invoice_type_code: '381', order_type: 'takeaway' });
    expect(await stored(note.body.invoice.id)).toBe('takeaway');
  });

  it('is in the ledger, an invoice read alone and the export, null for a document without one', async () => {
    const dineIn = (await sell({ order_type: 'dine_in' })).body.invoice;
    const none = (await sell()).body.invoice;
    const page = await request(t.app).get('/api/v1/invoices?page=1&pageSize=50').set(bearer(admin));
    expect(page.status).toBe(200);
    const listed = new Map((page.body.data as Array<{ id: number; order_type: string | null }>).map((inv) => [inv.id, inv.order_type]));
    expect(listed.get(dineIn.id)).toBe('dine_in');
    expect(listed.get(none.id)).toBeNull();

    const alone = await request(t.app).get(`/api/v1/invoices/${dineIn.id}`).set(bearer(admin));
    expect(alone.body.data.order_type).toBe('dine_in');

    const file = await request(t.app).get('/api/v1/invoices/export').set(bearer(admin));
    expect(file.status).toBe(200);
    const rows = new Map((file.body.data.rows as Array<{ id: number; order_type: string | null }>).map((row) => [row.id, row.order_type]));
    expect(rows.get(dineIn.id)).toBe('dine_in');
    expect(rows.get(none.id)).toBeNull();
  });

  it('is taken by the v1 checkout too', async () => {
    const res = await request(t.app)
      .post('/api/v1/invoices')
      .set(bearer(admin))
      .set('Idempotency-Key', 'order-type-v1-0001')
      .send({ ...SALE, items: [{ product_id: tea, qty: 1 }], payment_method: 'card', order_type: 'takeaway' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ payment_method: 'card', order_type: 'takeaway' });

    const wrong = await request(t.app)
      .post('/api/v1/invoices')
      .set(bearer(admin))
      .set('Idempotency-Key', 'order-type-v1-0002')
      .send({ ...SALE, items: [{ product_id: tea, qty: 1 }], order_type: 'delivery' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'order_type', reason: 'INVALID_CHOICE' } });
  });
});

describe('a held cart keeps its order type', () => {
  const hold = (body: Record<string, unknown>) => request(t.app).post('/api/carts/hold').set(bearer(admin)).send(body);

  it('holds it, lists it, and holds none as none', async () => {
    const res = await hold({ label: 'طاولة 3', items: [{ product_id: tea, qty: 2 }], order_type: 'dine_in' });
    expect(res.status).toBe(201);
    expect(res.body.heldCarts[0]).toMatchObject({ label: 'طاولة 3', order_type: 'dine_in' });
    const without = await hold({ label: 'بلا نوع', items: [{ product_id: tea, qty: 1 }] });
    expect(without.body.heldCarts[0]).toMatchObject({ label: 'بلا نوع', order_type: null });

    const v1 = await request(t.app).get('/api/v1/held-carts').set(bearer(admin));
    const byLabel = new Map((v1.body.data as Array<{ label: string; order_type: string | null }>).map((cart) => [cart.label, cart.order_type]));
    expect(byLabel.get('طاولة 3')).toBe('dine_in');
    expect(byLabel.get('بلا نوع')).toBeNull();
  });

  it('refuses any other value', async () => {
    const res = await hold({ items: [], order_type: 'delivery' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field: 'order_type', reason: 'INVALID_CHOICE' });
  });
});

describe('the database refuses any other order type', () => {
  it('on an invoice and on a held cart', async () => {
    const sale = (await sell({ order_type: 'takeaway' })).body.invoice;
    await expect(t.run("UPDATE invoices SET order_type = 'delivery' WHERE id = ?", [sale.id])).rejects.toThrow(/chk_invoices_order_type/);
    await expect(t.run("UPDATE held_carts SET order_type = 'delivery'")).rejects.toThrow(/chk_held_carts_order_type/);
    expect(await stored(sale.id)).toBe('takeaway');
  });
});

const server = testServer();

// Nothing recorded before changes: every invoice and held cart keeps its
// figures and takes null ("not stated").
describe.skipIf(!server)('migration 016 on a database that already has sales', () => {
  it('keeps every invoice and held cart as it was, with no order type, and runs again without change', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const through015 = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name <= '015-waste'));
      await migrateToLatest(db.kysely, { migrations: through015 });
      await sql`INSERT INTO invoices (uuid, invoice_number, invoice_type_code, invoice_subtype, payment_method, cash_amount, card_amount,
                  customer_name, customer_vat, subtotal, discount_total, vat_total, grand_total, business_date, created_at,
                  seller_name_ar, seller_name_en, seller_vat_number, seller_cr_number, seller_street_ar, seller_building_no,
                  seller_city_ar, seller_postal_code, seller_country_code)
                VALUES ('00000000-0000-4000-8000-000000000001', 'INV-2026-00001', '388', '0200000', 'cash', 23, 0,
                  '', '', 20, 0, 3, 23, '2026-12-14', NOW(3),
                  'مطعم', 'Restaurant', '', '', '', '', '', '', 'SA')`.execute(db.kysely);
      await sql`INSERT INTO held_carts (label, items_json, discount, customer_id, invoice_subtype, created_at)
                VALUES ('طاولة', '[]', 0, NULL, '0200000', NOW(3))`.execute(db.kysely);
      const read = async () => ({
        invoices: (await sql`SELECT id, invoice_number, payment_method, cash_amount, grand_total FROM invoices ORDER BY id`.execute(db.kysely)).rows,
        carts: (await sql`SELECT id, label, items_json, discount FROM held_carts ORDER BY id`.execute(db.kysely)).rows,
      });
      const kept = await read();

      expect(await migrateToLatest(db.kysely)).toEqual(['016-order-type', '017-shifts', '018-shift-midnight-close']);
      expect(await read()).toEqual(kept);
      const types = (await sql<{ i: string | null; h: string | null }>`
        SELECT (SELECT order_type FROM invoices LIMIT 1) AS i, (SELECT order_type FROM held_carts LIMIT 1) AS h
      `.execute(db.kysely)).rows[0];
      expect(types).toEqual({ i: null, h: null });

      expect(await migrateToLatest(db.kysely)).toEqual([]);
    } finally {
      await db.drop();
    }
  });
});
