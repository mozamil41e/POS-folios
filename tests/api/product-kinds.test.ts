import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Product kinds (owner, 2026-12-01): a dish is sold without stock, a raw
// material is bought and counted but never sold, a stocked product works as
// every product did before.
let t: TestApp;
let token: string;
let supplierId: number;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  supplierId = (await api('post', '/api/suppliers', { name_ar: 'مورد اللحوم' })).body.supplierId;
});
afterAll(() => t.cleanup());

function api(method: 'post' | 'put', path: string, body: Record<string, unknown>) {
  return request(t.app)[method](path).set(bearer(token)).send(body);
}
let skuCounter = 0;
const newProduct = (body: Record<string, unknown>) =>
  api('post', '/api/products', { sku: `K-${++skuCounter}`, name_ar: `صنف ${skuCounter}`, sell_price: 20, tax_rate: 15, ...body });
const productId = async (body: Record<string, unknown>) => {
  const res = await newProduct(body);
  expect(res.status).toBe(201);
  return res.body.product.id as number;
};
const row = async (id: number) =>
  (await t.one('SELECT kind, stock_qty, min_stock_alert, sell_price FROM products WHERE id = ?', [id])) as { kind: string; stock_qty: number; min_stock_alert: number; sell_price: number };
const movements = async (id: number) => ((await t.one('SELECT COUNT(*) AS n FROM stock_movements WHERE product_id = ?', [id])) as { n: number }).n;
const count = async (table: string) => ((await t.one(`SELECT COUNT(*) AS n FROM ${table}`)) as { n: number }).n;
const sell = (items: Array<{ product_id: number; qty: number }>) =>
  api('post', '/api/invoices', { items, payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
const buy = (productIdToBuy: number, qty: number) =>
  api('post', '/api/purchases', { supplier_id: supplierId, payment_status: 'paid', items: [{ product_id: productIdToBuy, qty, unit_cost: 10, tax_rate: 15 }] });

describe('the kind of a product', () => {
  it('is stocked when not sent, as every product was before', async () => {
    const res = await newProduct({ stock_qty: 4 });
    expect(res.status).toBe(201);
    expect(res.body.product).toMatchObject({ kind: 'stocked', stock_qty: 4, min_stock_alert: 10 });
  });

  it('takes dish and raw, and refuses anything else', async () => {
    expect((await newProduct({ kind: 'dish' })).body.product.kind).toBe('dish');
    expect((await newProduct({ kind: 'raw' })).body.product.kind).toBe('raw');
    const bad = await newProduct({ kind: 'meal' });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'VALIDATION_FAILED', field: 'kind', reason: 'INVALID_CHOICE' });
  });

  it('gives a dish no opening stock and nothing to warn about', async () => {
    const refused = await newProduct({ kind: 'dish', stock_qty: 5 });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: 'VALIDATION_FAILED', field: 'stock_qty', reason: 'NOT_STOCKED' });
    const id = await productId({ kind: 'dish' });
    expect(await row(id)).toMatchObject({ stock_qty: 0, min_stock_alert: 0 });
    expect(await movements(id)).toBe(0);
  });

  it('lets a raw material have no sell price, but not what is sold', async () => {
    const raw = await newProduct({ kind: 'raw', sell_price: 0 });
    expect(raw.status).toBe(201);
    expect(raw.body.product.sell_price).toBe(0);
    for (const kind of ['stocked', 'dish']) {
      const res = await newProduct({ kind, sell_price: 0 });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ field: 'sell_price', reason: 'MUST_BE_POSITIVE' });
    }
  });

  it('keeps its kind on an update that does not send it, and logs a change of kind', async () => {
    const id = await productId({ kind: 'dish' });
    expect((await api('put', `/api/products/${id}`, { sell_price: 25 })).status).toBe(200);
    expect((await row(id)).kind).toBe('dish');
    expect((await api('put', `/api/products/${id}`, { kind: 'stocked' })).status).toBe(200);
    expect((await row(id)).kind).toBe('stocked');
    const audit = (await t.one("SELECT details FROM audit_logs WHERE action = 'product.update' AND entity_id = ? ORDER BY id DESC LIMIT 1", [id])) as { details: unknown };
    const details = typeof audit.details === 'string' ? JSON.parse(audit.details) : audit.details;
    expect(details.changes.kind).toEqual({ from: 'dish', to: 'stocked' });
  });

  it('reaches the screens with the workspace', async () => {
    const id = await productId({ kind: 'raw', sell_price: 0 });
    const res = await request(t.app).get('/api/bootstrap').set(bearer(token));
    expect(res.body.products.find((p: { id: number }) => p.id === id).kind).toBe('raw');
  });
});

describe('selling', () => {
  it('sells a dish with no stock, writing no movement', async () => {
    const dish = await productId({ kind: 'dish', sell_price: 23, cost_price: 9 });
    const res = await sell([{ product_id: dish, qty: 3 }]);
    expect(res.status).toBe(201);
    expect(res.body.invoice).toMatchObject({ grand_total: 69 });
    expect(await row(dish)).toMatchObject({ stock_qty: 0 });
    expect(await movements(dish)).toBe(0);
    const line = (await t.one('SELECT qty, unit_price, unit_cost FROM invoice_items WHERE product_id = ?', [dish])) as Record<string, number>;
    expect(line).toMatchObject({ qty: 3, unit_price: 23, unit_cost: 9 });
  });

  it('still takes a stocked product off stock in the same sale', async () => {
    const dish = await productId({ kind: 'dish' });
    const water = await productId({ kind: 'stocked', stock_qty: 10, sell_price: 2 });
    const res = await sell([
      { product_id: dish, qty: 1 },
      { product_id: water, qty: 4 },
    ]);
    expect(res.status).toBe(201);
    expect((await row(water)).stock_qty).toBe(6);
    expect((await row(dish)).stock_qty).toBe(0);
  });

  it('still refuses a stocked product that is short', async () => {
    const water = await productId({ stock_qty: 1, sell_price: 2 });
    const res = await sell([{ product_id: water, qty: 2 }]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: 1 });
  });

  it('never sells a raw material, and saves nothing', async () => {
    const meat = await productId({ kind: 'raw', sell_price: 0 });
    expect((await buy(meat, 15)).status).toBe(201);
    const before = await count('invoices');
    const res = await sell([{ product_id: meat, qty: 1 }]);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'PRODUCT_NOT_SELLABLE', line: 1, field: 'product_id', product_id: meat });
    expect(await count('invoices')).toBe(before);
    expect((await row(meat)).stock_qty).toBe(15);
  });
});

describe('buying and counting', () => {
  it('buys a raw material into stock, with its VAT', async () => {
    const rice = await productId({ kind: 'raw', sell_price: 0 });
    const res = await buy(rice, 25);
    expect(res.status).toBe(201);
    expect((await row(rice)).stock_qty).toBe(25);
    const purchase = (await t.one('SELECT subtotal, vat_total, grand_total FROM purchases ORDER BY id DESC LIMIT 1')) as Record<string, number>;
    expect(purchase).toEqual({ subtotal: 250, vat_total: 37.5, grand_total: 287.5 });
  });

  it('never buys a dish, naming the line', async () => {
    const dish = await productId({ kind: 'dish' });
    const before = await count('purchases');
    const res = await buy(dish, 2);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'PRODUCT_NOT_STOCKED', line: 1, field: 'product_id' });
    expect(await count('purchases')).toBe(before);
  });

  it('never moves the stock of a dish, by hand or through API v1', async () => {
    const dish = await productId({ kind: 'dish' });
    const res = await api('post', '/api/inventory/movement', { product_id: dish, type: 'adjustment', qty: 5, notes: '' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'PRODUCT_NOT_STOCKED', field: 'product_id' });
    const v1 = await api('post', '/api/v1/stock-movements', { product_id: dish, type: 'adjustment', qty: 5 });
    expect(v1.status).toBe(400);
    expect(v1.body.error.code).toBe('PRODUCT_NOT_STOCKED');
    expect(await movements(dish)).toBe(0);
  });

  it('counts a raw material by hand (a stocktake adjustment)', async () => {
    const bread = await productId({ kind: 'raw', sell_price: 0, stock_qty: 40 });
    const res = await api('post', '/api/inventory/movement', { product_id: bread, type: 'adjustment', qty: -12, notes: 'جرد' });
    expect(res.status).toBe(200);
    expect((await row(bread)).stock_qty).toBe(28);
  });
});

describe('the CSV import', () => {
  const importCsv = (csv: string, dryRun = false) => api('post', '/api/products/import', { csv, dryRun });

  it('reads the kind column in Arabic or as a code; empty is stocked', async () => {
    const csv = [
      'الباركود,الاسم بالعربية,النوع,سعر البيع,الرصيد الافتتاحي',
      'CSV-D1,شاورما,طبق,15,',
      'CSV-R1,لحم,مادة خام,0,30',
      'CSV-R2,رز,raw,0,',
      'CSV-S1,مياه,مخزني,1,48',
      'CSV-S2,عصير,,3,12',
    ].join('\n');
    const res = await importCsv(csv);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ imported: 5, rowProblems: [] });
    const kinds = (await t.all("SELECT sku, kind, stock_qty FROM products WHERE sku LIKE 'CSV-%' ORDER BY sku")) as Array<{ sku: string; kind: string; stock_qty: number }>;
    expect(kinds).toEqual([
      { sku: 'CSV-D1', kind: 'dish', stock_qty: 0 },
      { sku: 'CSV-R1', kind: 'raw', stock_qty: 30 },
      { sku: 'CSV-R2', kind: 'raw', stock_qty: 0 },
      { sku: 'CSV-S1', kind: 'stocked', stock_qty: 48 },
      { sku: 'CSV-S2', kind: 'stocked', stock_qty: 12 },
    ]);
  });

  it('shows an unknown kind and a dish with stock as problems of their rows', async () => {
    const csv = ['الباركود,الاسم بالعربية,النوع,سعر البيع,الرصيد الافتتاحي', 'CSV-X1,شيء,وجبة,5,', 'CSV-X2,كبسة,طبق,30,7'].join('\n');
    const res = await importCsv(csv, true);
    expect(res.body.rowProblems).toEqual([
      expect.objectContaining({ row: 2, column: 'النوع', field: 'kind', reason: 'INVALID_CHOICE' }),
      expect.objectContaining({ row: 3, column: 'الرصيد الافتتاحي', field: 'stock_qty', reason: 'NOT_STOCKED' }),
    ]);
  });
});
