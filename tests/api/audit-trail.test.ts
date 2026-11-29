import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { riyadhDate } from '../../shared/dates.ts';
import { ADMIN, bearer, createTestApp, createUserWithRole, registerFirstAdmin, SEED, type TestApp } from '../helpers/app.ts';

// R3.4 (owner, 2026-11-29): who created each document, the audit log of every
// financial or administrative change, the restaurant copied onto each
// invoice, and the delete rule for users who have records (option 1a).
// These go through the routes the current UI uses; audit-routes.test.ts
// walks every v1 write route.
let t: TestApp;
let admin: string;
let adminId: number;
let cashier: { token: string; userId: number };

beforeAll(async () => {
  t = await createTestApp();
  admin = await registerFirstAdmin(t.app);
  adminId = Number((await t.one<{ id: number }>('SELECT id FROM users WHERE email = ?', [ADMIN.email]))?.id);
  cashier = await createUserWithRole(t.app, admin, 'cashier', 'cashier@audit.test');
});
afterAll(() => t.cleanup());

interface LogRow {
  id: number;
  user_id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_ref: string;
  details: string;
  request_id: string;
}

const lastLog = async () => t.one<LogRow>('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 1');
const logCount = async () => Number((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM audit_logs'))?.n);
const details = (row: LogRow | undefined) => JSON.parse(row?.details ?? '{}') as Record<string, unknown>;

const sell = (token: string, body: Record<string, unknown> = {}) =>
  request(t.app)
    .post('/api/invoices')
    .set(bearer(token))
    .send({ items: [{ product_id: SEED.water.id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...body });

describe('who created each document (R3.4)', () => {
  it('names the cashier on the sale and on its stock movement, and logs the sale', async () => {
    const res = await sell(cashier.token);
    expect(res.status).toBe(201);
    const invoice = res.body.invoice as { id: number; invoice_number: string; grand_total: number };
    const row = await t.one<{ created_by: number }>('SELECT created_by FROM invoices WHERE id = ?', [invoice.id]);
    expect(row?.created_by).toBe(cashier.userId);
    const movement = await t.one<{ created_by: number }>('SELECT created_by FROM stock_movements WHERE reference_no = ?', [invoice.invoice_number]);
    expect(movement?.created_by).toBe(cashier.userId);

    const log = await lastLog();
    expect(log).toMatchObject({ user_id: cashier.userId, action: 'invoice.create', entity_type: 'invoice', entity_id: invoice.id, entity_ref: invoice.invoice_number });
    expect(log?.request_id).toBe(res.headers['x-request-id']);
    expect(details(log)).toMatchObject({ grand_total: invoice.grand_total, payment_method: 'cash', lines: 1 });
  });

  it('logs nothing for a sale that fails, and keeps nothing of it', async () => {
    const before = await logCount();
    const res = await sell(cashier.token, { items: [{ product_id: SEED.juiceOutOfStock.id, qty: 1 }] });
    expect(res.status).toBe(400);
    expect(await logCount()).toBe(before);
  });

  it('names who issued a credit note', async () => {
    const sale = (await sell(cashier.token)).body.invoice as { id: number; invoice_number: string };
    const res = await request(t.app).post(`/api/invoices/${sale.id}/credit-note`).set(bearer(admin));
    expect(res.status).toBe(201);
    const note = await t.one<{ id: number; created_by: number; invoice_number: string }>(
      "SELECT id, created_by, invoice_number FROM invoices WHERE related_invoice_number = ? AND invoice_type_code = '381'",
      [sale.invoice_number]
    );
    expect(note?.created_by).toBe(adminId);
    const log = await lastLog();
    expect(log).toMatchObject({ user_id: adminId, action: 'credit_note.create', entity_id: note?.id, entity_ref: note?.invoice_number });
    expect(details(log)).toMatchObject({ related_invoice_number: sale.invoice_number });
  });

  it('names who bought, who paid the supplier, and how much was owed before and after', async () => {
    const res = await request(t.app)
      .post('/api/purchases')
      .set(bearer(admin))
      .send({ supplier_id: SEED.supplierId, payment_status: 'credit', items: [{ product_id: SEED.rice.id, qty: 2, unit_cost: 10, tax_rate: 15 }] });
    expect(res.status).toBe(201);
    const purchase = await t.one<{ id: number; created_by: number; purchase_number: string; grand_total: number }>(
      'SELECT id, created_by, purchase_number, grand_total FROM purchases ORDER BY id DESC LIMIT 1'
    );
    expect(purchase?.created_by).toBe(adminId);
    expect((await lastLog())?.action).toBe('purchase.create');

    expect((await request(t.app).post(`/api/purchases/${purchase?.id}/pay`).set(bearer(admin)).send({ amount: 5 })).status).toBe(200);
    const log = await lastLog();
    expect(log).toMatchObject({ user_id: adminId, action: 'purchase.pay', entity_id: purchase?.id, entity_ref: purchase?.purchase_number });
    expect(details(log)).toMatchObject({ amount: 5, applied: 5, paid_before: 0, paid_after: 5, status_before: 'credit', status_after: 'partial' });
  });

  it('names who wrote a voucher and who voided it', async () => {
    const created = await request(t.app)
      .post('/api/vouchers')
      .set(bearer(admin))
      .send({ voucher_type: 'payment', payment_channel: 'cash', party_name: 'كهرباء', amount: 100 });
    expect(created.status).toBe(201);
    const id = created.body.voucher.id as number;
    expect((await lastLog())?.action).toBe('voucher.create');
    expect((await request(t.app).post(`/api/vouchers/${id}/void`).set(bearer(admin)).send({ reason: 'مكرر' })).status).toBe(200);
    const voucher = await t.one<{ created_by: number; voided_by: number }>('SELECT created_by, voided_by FROM vouchers WHERE id = ?', [id]);
    expect(voucher).toEqual({ created_by: adminId, voided_by: adminId });
    expect(details(await lastLog())).toMatchObject({ reason: 'مكرر', amount: 100 });
  });

  it('names who adjusted the stock, with the balance before and after', async () => {
    const res = await request(t.app)
      .post('/api/inventory/movement')
      .set(bearer(admin))
      .send({ product_id: SEED.milk.id, type: 'adjustment', qty: -2, notes: 'تالف' });
    expect(res.status).toBe(200);
    const log = await lastLog();
    const movement = await t.one<{ created_by: number }>('SELECT created_by FROM stock_movements WHERE id = ?', [log?.entity_id]);
    expect(movement?.created_by).toBe(adminId);
    expect(log?.action).toBe('stock_movement.create');
    const d = details(log);
    expect(d).toMatchObject({ product_id: SEED.milk.id, type: 'adjustment', qty_delta: -2, notes: 'تالف' });
    expect(Number(d.balance_before) - Number(d.balance_after)).toBe(2);
  });
});

describe('changes on record (R3.4)', () => {
  it('logs only the product fields that changed, and nothing when nothing did', async () => {
    const before = await logCount();
    const res = await request(t.app).put(`/api/products/${SEED.coffee.id}`).set(bearer(admin)).send({ sell_price: 31 });
    expect(res.status).toBe(200);
    const log = await lastLog();
    expect(log).toMatchObject({ action: 'product.update', entity_id: SEED.coffee.id });
    expect(details(log)).toEqual({ changes: { sell_price: { from: SEED.coffee.price, to: 31 } } });

    expect((await request(t.app).put(`/api/products/${SEED.coffee.id}`).set(bearer(admin)).send({ sell_price: 31 })).status).toBe(200);
    expect(await logCount()).toBe(before + 1);
  });

  it('logs a settings change with the old and new values', async () => {
    const res = await request(t.app).put('/api/settings').set(bearer(admin)).send({ name_ar: 'مطعم التدقيق' });
    expect(res.status).toBe(200);
    const log = await lastLog();
    expect(log).toMatchObject({ user_id: adminId, action: 'settings.update', entity_type: 'settings', entity_id: null });
    expect((details(log).changes as Record<string, { to: unknown }>).name_ar.to).toBe('مطعم التدقيق');
  });

  it('logs that a password changed, never the password or its hash', async () => {
    const res = await request(t.app)
      .put(`/api/users/${cashier.userId}`)
      .set(bearer(admin))
      .send({ full_name: 'cashier user', email: 'cashier@audit.test', phone: '0500000001', password: 'new-secret-pass-9', role_id: 4, is_active: true });
    expect(res.status).toBe(200);
    const log = await lastLog();
    expect(log).toMatchObject({ action: 'user.update', entity_id: cashier.userId });
    expect(details(log)).toMatchObject({ password_changed: true, changes: { phone: { from: '', to: '0500000001' } } });
    expect(log?.details).not.toMatch(/new-secret-pass-9|password_hash|scrypt/);
    cashier = { ...cashier, token: (await request(t.app).post('/api/auth/login').send({ email: 'cashier@audit.test', password: 'new-secret-pass-9' })).body.token };
  });

  it('logs the permissions a role gained and lost', async () => {
    const created = await request(t.app).post('/api/roles').set(bearer(admin)).send({ name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['inventory.view'] });
    const roleId = created.body.role.id as number;
    expect((await lastLog())?.action).toBe('role.create');
    await request(t.app).put(`/api/roles/${roleId}`).set(bearer(admin)).send({ name_ar: 'مطبخ', name_en: 'Kitchen', permissions: ['reports.view'] });
    expect(details(await lastLog())).toMatchObject({ permissions_added: ['reports.view'], permissions_removed: ['inventory.view'] });
    expect((await request(t.app).delete(`/api/roles/${roleId}`).set(bearer(admin))).status).toBe(200);
    expect(await lastLog()).toMatchObject({ action: 'role.delete', entity_id: roleId, entity_ref: 'مطبخ' });
  });

  it('logs customers, suppliers and categories', async () => {
    const customer = await request(t.app).post('/api/customers').set(bearer(admin)).send({ name_ar: 'شركة', vat_number: '300000000000003' });
    expect(await lastLog()).toMatchObject({ action: 'customer.create', entity_id: customer.body.customerId });
    await request(t.app).put(`/api/customers/${customer.body.customerId}`).set(bearer(admin)).send({ name_ar: 'شركة الأفق' });
    expect(details(await lastLog())).toEqual({ changes: { name_ar: { from: 'شركة', to: 'شركة الأفق' } } });

    const supplier = await request(t.app).post('/api/suppliers').set(bearer(admin)).send({ name_ar: 'مورد' });
    expect(await lastLog()).toMatchObject({ action: 'supplier.create', entity_id: supplier.body.supplierId });

    const category = await request(t.app).post('/api/categories').set(bearer(admin)).send({ name_ar: 'تصنيف التدقيق' });
    const categoryId = category.body.category.id as number;
    expect(await lastLog()).toMatchObject({ action: 'category.create', entity_id: categoryId });
    expect((await request(t.app).delete(`/api/categories/${categoryId}`).set(bearer(admin))).status).toBe(200);
    expect(await lastLog()).toMatchObject({ action: 'category.delete', entity_id: categoryId });
  });

  it('starts with the first administrator setting the system up', async () => {
    const first = await t.one<LogRow>('SELECT * FROM audit_logs ORDER BY id LIMIT 1');
    expect(first).toMatchObject({ user_id: adminId, action: 'system.setup', entity_id: adminId });
    expect(details(first)).toEqual({ full_name: ADMIN.full_name, email: ADMIN.email });
  });
});

describe('the restaurant as it was on each invoice (R3.4)', () => {
  it('keeps the seller of an issued invoice when the settings change, and gives new ones the new seller', async () => {
    await request(t.app).put('/api/settings').set(bearer(admin)).send({ name_ar: 'الاسم القديم', vat_number: '300000000000003' });
    const old = (await sell(cashier.token)).body.invoice as { id: number; uuid: string; seller_name_ar: string };
    expect(old.seller_name_ar).toBe('الاسم القديم');

    await request(t.app).put('/api/settings').set(bearer(admin)).send({ name_ar: 'الاسم الجديد', vat_number: '311111111111113' });
    const v1 = await request(t.app).get(`/api/v1/invoices/${old.id}`).set(bearer(admin));
    expect(v1.body.data).toMatchObject({ seller_name_ar: 'الاسم القديم', seller_vat_number: '300000000000003' });
    const page = await request(t.app).get(`/api/public/invoices/${old.uuid}`);
    expect(page.body.store).toMatchObject({ name_ar: 'الاسم القديم', vat_number: '300000000000003' });

    const fresh = (await sell(cashier.token)).body.invoice as { seller_name_ar: string; seller_vat_number: string };
    expect(fresh).toMatchObject({ seller_name_ar: 'الاسم الجديد', seller_vat_number: '311111111111113' });
  });
});

describe('deleting a user (owner option 1a)', () => {
  it('refuses to delete someone who has records, and keeps the account', async () => {
    const res = await request(t.app).delete(`/api/users/${cashier.userId}`).set(bearer(admin));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('USER_HAS_RECORDS');
    expect(await t.one('SELECT id FROM users WHERE id = ?', [cashier.userId])).toBeDefined();
    const v1 = await request(t.app).delete(`/api/v1/users/${cashier.userId}`).set(bearer(admin));
    expect(v1.status).toBe(409);
    expect(v1.body.error.code).toBe('USER_HAS_RECORDS');
  });

  it('deletes an account that never did anything on record, and logs who deleted it', async () => {
    const idle = await createUserWithRole(t.app, admin, 'cashier', 'idle@audit.test');
    const res = await request(t.app).delete(`/api/users/${idle.userId}`).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(await t.one('SELECT id FROM users WHERE id = ?', [idle.userId])).toBeUndefined();
    expect(await lastLog()).toMatchObject({ user_id: adminId, action: 'user.delete', entity_id: idle.userId });
  });
});

describe('reading the audit log: GET /api/v1/audit-logs (R3.4)', () => {
  it('is for audit.view only', async () => {
    expect((await request(t.app).get('/api/v1/audit-logs').set(bearer(cashier.token))).status).toBe(403);
    expect((await request(t.app).get('/api/v1/audit-logs')).status).toBe(401);
  });

  it('lists the newest first, with the user name and the details as an object', async () => {
    const res = await request(t.app).get('/api/v1/audit-logs').query({ pageSize: 5 }).set(bearer(admin));
    expect(res.status).toBe(200);
    expect(res.body.meta).toMatchObject({ page: 1, pageSize: 5, total: await logCount() });
    const rows = res.body.data as Array<{ id: number; user_name: string; details: unknown }>;
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.id)).toEqual(rows.map((r) => r.id).sort((a, b) => b - a));
    expect(rows[0].user_name).toBe(ADMIN.full_name);
    expect(typeof rows[0].details).toBe('object');
  });

  it('filters by action, user, document and Riyadh dates', async () => {
    const get = (query: Record<string, string | number>) => request(t.app).get('/api/v1/audit-logs').query(query).set(bearer(admin));
    const sales = await get({ action: 'invoice.create' });
    expect(sales.body.data.length).toBeGreaterThan(0);
    expect(sales.body.data.every((r: { action: string; user_id: number }) => r.action === 'invoice.create' && r.user_id === cashier.userId)).toBe(true);

    const byCashier = await get({ user_id: cashier.userId });
    expect(byCashier.body.meta.total).toBe(sales.body.meta.total);

    const one = sales.body.data[0] as { entity_type: string; entity_id: number };
    const history = await get({ entity_type: one.entity_type, entity_id: one.entity_id });
    expect(history.body.data).toHaveLength(1);

    const today = riyadhDate();
    expect((await get({ from: today, to: today })).body.meta.total).toBe(await logCount());
    const tomorrow = riyadhDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
    expect((await get({ from: tomorrow })).body.meta.total).toBe(0);
  });

  it('refuses a filter it does not know', async () => {
    const res = await request(t.app).get('/api/v1/audit-logs').query({ action: 'invoice.delete' }).set(bearer(admin));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'action', reason: 'INVALID_CHOICE' } });
    const date = await request(t.app).get('/api/v1/audit-logs').query({ from: '2026-02-30' }).set(bearer(admin));
    expect(date.body.error.details).toMatchObject({ field: 'from', reason: 'INVALID_DATE' });
  });
});
