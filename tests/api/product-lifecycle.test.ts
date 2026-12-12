import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Owner, 2026-12-06 (option 2a): a product is disabled, enabled again, or deleted
// for good when nothing points at it.
describe('disabling, enabling and deleting a product', () => {
  let t: TestApp;
  let adminToken: string;
  const as = (method: 'post' | 'delete' | 'get', path: string, token = adminToken) => request(t.app)[method](path).set(bearer(token));
  const create = async (body: Record<string, unknown>) =>
    (await request(t.app).post('/api/products').set(bearer(adminToken)).send({ sell_price: 5, tax_rate: 15, ...body })).body.product.id as number;
  const actions = async (id: number) =>
    ((await t.all('SELECT action FROM audit_logs WHERE entity_id = ? AND action LIKE ? ORDER BY id', [id, 'product.%'])) as Array<{ action: string }>).map((r) => r.action);

  beforeAll(async () => {
    t = await createTestApp({ demoData: false });
    adminToken = await registerFirstAdmin(t.app);
  });
  afterAll(() => t.cleanup());

  it('deletes a product with no records for good, and frees its SKU', async () => {
    const id = await create({ sku: 'DEL-1', name_ar: 'للحذف' });
    const res = await as('delete', `/api/products/${id}`);
    expect(res.status).toBe(200);
    expect(res.body.products.some((p: { id: number }) => p.id === id)).toBe(false);
    expect(await t.one('SELECT id FROM products WHERE id = ?', [id])).toBeUndefined();
    expect(await actions(id)).toEqual(['product.create', 'product.delete']);
    expect(await create({ sku: 'DEL-1', name_ar: 'من جديد' })).toBeGreaterThan(id);
  });

  it('refuses to delete a product with an opening stock, a sale or a purchase, and changes nothing', async () => {
    const stocked = await create({ sku: 'DEL-2', name_ar: 'برصيد', stock_qty: 3 });
    const dish = await create({ sku: 'DEL-3', name_ar: 'طبق', kind: 'dish' });
    const sale = await request(t.app)
      .post('/api/invoices')
      .set(bearer(adminToken))
      .send({ items: [{ product_id: dish, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000' });
    expect(sale.status).toBe(201);
    for (const id of [stocked, dish]) {
      const res = await as('delete', `/api/v1/products/${id}`);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PRODUCT_HAS_RECORDS');
      expect(await t.one('SELECT active FROM products WHERE id = ?', [id])).toEqual({ active: 1 });
      expect(await actions(id)).toEqual(['product.create']);
    }
  });

  it('disables a product: off the lists and the till, listed with active=0, then enabled again as it was', async () => {
    const id = await create({ sku: 'OFF-1', name_ar: 'موسمي', stock_qty: 4 });
    const off = await as('post', `/api/v1/products/${id}/deactivate`);
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ id, active: 0, stock_qty: 4 });
    expect((await as('get', '/api/v1/products')).body.data.some((p: { id: number }) => p.id === id)).toBe(false);
    expect((await as('get', `/api/v1/products/${id}`)).status).toBe(404);
    const inactive = await as('get', '/api/v1/products?active=0');
    expect(inactive.body.data.map((p: { id: number }) => p.id)).toContain(id);
    expect(inactive.body.meta.total).toBe(1);
    const sale = await request(t.app)
      .post('/api/invoices')
      .set(bearer(adminToken))
      .send({ items: [{ product_id: id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000' });
    expect(sale.body.code).toBe('PRODUCT_NOT_FOUND');
    // Once more changes nothing and logs nothing.
    expect((await as('post', `/api/v1/products/${id}/deactivate`)).status).toBe(200);

    const on = await as('post', `/api/products/${id}/activate`);
    expect(on.status).toBe(200);
    expect(on.body.products.find((p: { id: number }) => p.id === id)).toMatchObject({ active: 1, stock_qty: 4 });
    expect(await actions(id)).toEqual(['product.create', 'product.deactivate', 'product.activate']);
  });

  it('finds or makes the category again by name when it was deleted while the product was disabled', async () => {
    const category = (await request(t.app).post('/api/v1/categories').set(bearer(adminToken)).send({ name_ar: 'حلويات موسمية' })).body.data.id as number;
    const id = await create({ sku: 'OFF-2', name_ar: 'كنافة', category_id: category });
    await as('post', `/api/products/${id}/deactivate`);
    expect((await as('delete', `/api/v1/categories/${category}`)).status).toBe(204);
    const on = await as('post', `/api/v1/products/${id}/activate`);
    expect(on.body.data).toMatchObject({ active: 1, category_ar: 'حلويات موسمية' });
    expect(on.body.data.category_id).not.toBe(category);
    expect(on.body.data.category_id).toBeGreaterThan(0);
  });

  it('answers 404 for an unknown product, and needs inventory.manage', async () => {
    expect((await as('post', '/api/v1/products/999999/deactivate')).status).toBe(404);
    const id = await create({ sku: 'OFF-3', name_ar: 'محمي' });
    const { token: cashier } = await createUserWithRole(t.app, adminToken, 'cashier', 'cashier-off@test.local');
    expect((await as('post', `/api/v1/products/${id}/deactivate`, cashier)).status).toBe(403);
    expect((await as('delete', `/api/v1/products/${id}`, cashier)).status).toBe(403);
  });
});
