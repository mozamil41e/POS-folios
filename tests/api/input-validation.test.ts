import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { SEED, bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// R1.10 (SEC-19, DB-11), approved by the owner: option (a) for stock below
// zero, VAT 15% or 0% only, VAT numbers checked when given.
let t: TestApp;
let adminToken: string;

const api = {
  post: (url: string, body: Record<string, unknown>) => request(t.app).post(url).set(bearer(adminToken)).send(body),
  put: (url: string, body: Record<string, unknown>) => request(t.app).put(url).set(bearer(adminToken)).send(body),
};

/** Asserts a 400 VALIDATION_FAILED for this field (and reason, when given). */
function expectInvalid(res: request.Response, field: string, reason?: string) {
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, ...(reason ? { reason } : {}) });
}

/** The same as one expectation, for a test that checks nothing else: expect(res).toMatchObject(invalid(...)). */
const invalid = (field: string, reason: string) => ({ status: 400, body: expect.objectContaining({ code: 'VALIDATION_FAILED', field, reason }) });

beforeAll(async () => {
  t = await createTestApp();
  adminToken = await registerFirstAdmin(t.app);
});
afterAll(() => t.cleanup());

describe('products (R1.10)', () => {
  const product = (overrides: Record<string, unknown> = {}) => ({
    sku: `VAL-${Math.random().toString(36).slice(2, 8)}`,
    name_ar: 'صنف تحقق',
    sell_price: 10,
    cost_price: 6,
    tax_rate: 15,
    stock_qty: 3,
    ...overrides,
  });

  it.each([
    ['sell_price', { sell_price: -5 }, 'MUST_BE_POSITIVE'],
    ['sell_price', { sell_price: 0 }, 'MUST_BE_POSITIVE'],
    ['sell_price', { sell_price: 'abc' }, 'INVALID_NUMBER'],
    ['cost_price', { cost_price: -1 }, 'MUST_NOT_BE_NEGATIVE'],
    ['tax_rate', { tax_rate: 7 }, 'INVALID_TAX'],
    ['tax_category', { tax_rate: 15, tax_category: 'Z' }, 'INVALID_TAX'],
    ['tax_category', { tax_rate: 0, tax_category: 'S' }, 'INVALID_TAX'],
    ['stock_qty', { stock_qty: 2.5 }, 'NOT_INTEGER'],
    ['stock_qty', { stock_qty: -1 }, 'MUST_NOT_BE_NEGATIVE'],
    ['min_stock_alert', { min_stock_alert: -3 }, 'MUST_NOT_BE_NEGATIVE'],
    ['expiry_date', { expiry_date: '2026-02-30' }, 'INVALID_DATE'],
    ['sku', { sku: 'x'.repeat(65) }, 'TOO_LONG'],
    ['name_ar', { name_ar: '   ' }, 'REQUIRED'],
  ])('refuses a new product with an invalid %s (%j)', async (field, overrides, reason) => {
    const res = await api.post('/api/products', product(overrides));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', field, reason });
  });

  it('accepts 0% with category Z or E, and derives the category from the rate', async () => {
    expect((await api.post('/api/products', product({ tax_rate: 0, tax_category: 'E' }))).body.product.tax_category).toBe('E');
    expect((await api.post('/api/products', product({ tax_rate: 0 }))).body.product.tax_category).toBe('Z');
    expect((await api.post('/api/products', product({ tax_rate: 15 }))).body.product.tax_category).toBe('S');
  });

  it('validates an update the same way and keeps the product unchanged', async () => {
    const before = (await t.one('SELECT sell_price, tax_rate FROM products WHERE id = ?', [SEED.milk.id]));
    expectInvalid(await api.put(`/api/products/${SEED.milk.id}`, { sell_price: -1 }), 'sell_price', 'MUST_BE_POSITIVE');
    expectInvalid(await api.put(`/api/products/${SEED.milk.id}`, { tax_rate: 5 }), 'tax_rate', 'INVALID_TAX');
    expectInvalid(await api.put(`/api/products/${SEED.milk.id}`, { tax_category: 'X' }), 'tax_category', 'INVALID_TAX');
    expect((await t.one('SELECT sell_price, tax_rate FROM products WHERE id = ?', [SEED.milk.id]))).toEqual(before);
  });

  it('answers 409 SKU_EXISTS (not 500) when an update reuses another SKU', async () => {
    const other = (await t.one('SELECT sku FROM products WHERE id = ?', [SEED.rice.id])) as { sku: string };
    const res = await api.put(`/api/products/${SEED.milk.id}`, { sku: other.sku });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'SKU_EXISTS', field: 'sku' });
  });

  it('updates only the fields sent, and keeps "no expiry" as null', async () => {
    const created = await api.post('/api/products', product({ expiry_date: null }));
    const id = created.body.product.id as number;
    const res = await api.put(`/api/products/${id}`, { sell_price: 12.5 });
    expect(res.status).toBe(200);
    const row = (await t.one('SELECT sell_price, name_ar, tax_rate, expiry_date FROM products WHERE id = ?', [id]));
    expect(row).toEqual({ sell_price: 12.5, name_ar: 'صنف تحقق', tax_rate: 15, expiry_date: null });
  });
});

describe('customers and suppliers (R1.10)', () => {
  const customer = (overrides: Record<string, unknown> = {}) => ({
    name_ar: 'عميل تحقق',
    name_en: '',
    vat_number: '',
    cr_number: '',
    address_ar: '',
    phone: '',
    ...overrides,
  });

  it('requires a name and a valid VAT number when one is given', async () => {
    expectInvalid(await api.post('/api/customers', customer({ name_ar: '' })), 'name_ar', 'REQUIRED');
    expectInvalid(await api.post('/api/customers', customer({ vat_number: '12345' })), 'vat_number', 'INVALID_VAT');
    expectInvalid(await api.post('/api/customers', customer({ vat_number: '400000000000003' })), 'vat_number', 'INVALID_VAT');
    expectInvalid(await api.post('/api/customers', customer({ phone: 'call me' })), 'phone', 'INVALID_PHONE');
    expect((await api.post('/api/customers', customer())).status).toBe(201); // no VAT number: a cash customer
    expect((await api.post('/api/customers', customer({ vat_number: '300000000000093' }))).status).toBe(201);
  });

  it('validates customer updates and keeps the record unchanged', async () => {
    expectInvalid(await api.put('/api/customers/1', { vat_number: 'abc' }), 'vat_number', 'INVALID_VAT');
    expectInvalid(await api.put('/api/customers/1', { name_ar: '' }), 'name_ar', 'REQUIRED');
    const row = (await t.one('SELECT name_ar, vat_number FROM customers WHERE id = 1')) as { name_ar: string; vat_number: string };
    expect(row.vat_number).toBe('300000000000013');
    expect(row.name_ar).not.toBe('');
  });

  it('validates suppliers, including the email', async () => {
    const supplier = (overrides: Record<string, unknown> = {}) => ({ name_ar: 'مورد تحقق', email: '', ...overrides });
    expectInvalid(await api.post('/api/suppliers', supplier({ email: 'not-an-email' })), 'email', 'INVALID_EMAIL');
    expectInvalid(await api.post('/api/suppliers', supplier({ vat_number: '3' })), 'vat_number', 'INVALID_VAT');
    expectInvalid(await api.post('/api/suppliers', supplier({ address_ar: 'x'.repeat(301) })), 'address_ar', 'TOO_LONG');
    expect((await api.post('/api/suppliers', supplier({ email: 'orders@supplier.example' }))).status).toBe(201);
    expectInvalid(await api.put(`/api/suppliers/${SEED.supplierId}`, { name_ar: ' ' }), 'name_ar', 'REQUIRED');
  });
});

describe('settings VAT number (R1.10)', () => {
  it('refuses a restaurant VAT number in the wrong format', async () => {
    expectInvalid(await api.put('/api/settings', { vat_number: '123' }), 'vat_number', 'INVALID_VAT');
    expect((await api.put('/api/settings', { vat_number: '300000000000003' })).status).toBe(200);
  });
});

describe('stock movements and the ledger (R1.10, DB-11)', () => {
  it('validates the movement input', async () => {
    const move = (body: Record<string, unknown>) => api.post('/api/inventory/movement', body);
    expectInvalid(await move({ product_id: SEED.rice.id, type: 'gift', qty: 1 }), 'type', 'INVALID_CHOICE');
    expectInvalid(await move({ product_id: SEED.rice.id, type: 'purchase', qty: 0 }), 'qty', 'REQUIRED');
    expectInvalid(await move({ product_id: SEED.rice.id, type: 'purchase', qty: 1.5 }), 'qty', 'NOT_INTEGER');
    expect((await move({ product_id: 999_999, type: 'purchase', qty: 1 })).status).toBe(404);
  });

  it('keeps the sum of movements equal to the stock of every product', async () => {
    // Opening stock, restock, sale, wastage, a refused adjustment, a credit note.
    const created = await api.post('/api/products', { sku: 'LEDGER-1', name_ar: 'صنف الدفتر', sell_price: 20, stock_qty: 10 });
    const id = created.body.product.id as number;
    await api.post('/api/inventory/movement', { product_id: id, type: 'purchase', qty: 5 });
    const sale = await api.post('/api/invoices', {
      items: [{ product_id: id, qty: 4 }],
      invoice_subtype: '0200000',
      payment_method: 'cash',
      cash_amount: 0,
      discount_total: 0,
      customer_id: null,
    });
    expect(sale.status).toBe(201);
    await api.post('/api/inventory/movement', { product_id: id, type: 'adjustment', qty: -2 });
    expect((await api.post('/api/inventory/movement', { product_id: id, type: 'adjustment', qty: -50 })).status).toBe(400);
    expect((await api.post(`/api/invoices/${sale.body.invoice.id}/credit-note`, {})).status).toBe(201);

    const mismatches = (await t.all(`SELECT p.id, p.stock_qty, COALESCE(SUM(m.qty_delta), 0) AS ledger
         FROM products p LEFT JOIN stock_movements m ON m.product_id = p.id
         GROUP BY p.id, p.stock_qty HAVING p.stock_qty != ledger`));
    expect(mismatches).toEqual([]);
    const row = (await t.one('SELECT stock_qty FROM products WHERE id = ?', [id])) as { stock_qty: number };
    expect(row.stock_qty).toBe(10 + 5 - 4 - 2); // D5: the credit note puts nothing back
  });
});

// The owner's formats (2026-12-06, options 1a, 2a, 3a; shared/validation.ts):
// Arabic letters in an Arabic name (an English word inside allowed), none in an
// English one; phones of 9 to 10 digits; a CR number of 10; a full email; a SKU
// without spaces or Arabic. A value kept as stored is never judged again.
describe("the owner's formats (2026-12-06)", () => {
  const product = (overrides: Record<string, unknown> = {}) => ({
    sku: `FMT-${Math.random().toString(36).slice(2, 8)}`,
    name_ar: 'برجر BBQ',
    sell_price: 10,
    stock_qty: 0,
    ...overrides,
  });

  it.each([
    ['name_ar', { name_ar: 'Burger' }, 'ARABIC_REQUIRED'],
    ['name_en', { name_en: 'برجر' }, 'ARABIC_NOT_ALLOWED'],
    ['unit_ar', { unit_ar: 'Pcs' }, 'ARABIC_REQUIRED'],
    ['unit_en', { unit_en: 'حبة' }, 'ARABIC_NOT_ALLOWED'],
    ['sku', { sku: 'SKU 1' }, 'INVALID_SKU'],
    ['sku', { sku: 'رمز1' }, 'INVALID_SKU'],
  ])('refuses a product whose %s does not suit (%j)', async (field, overrides, reason) => {
    expect(await api.post('/api/products', product(overrides))).toMatchObject(invalid(field, reason));
  });

  it('accepts an English word inside an Arabic name, and English with digits and signs', async () => {
    const res = await api.post('/api/products', product({ name_ar: 'بيبسي 330ml', name_en: 'Pepsi 330ml (can)', sku: 'PEP-330/1' }));
    expect(res.status).toBe(201);
  });

  it('keeps a product saved before the rules editable: only a changed name must suit', async () => {
    const created = await api.post('/api/products', product());
    const id = created.body.product.id as number;
    await t.run("UPDATE products SET name_ar = 'Burger', name_en = 'برجر', sku = 'OLD SKU 1' WHERE id = ?", [id]);
    const kept = await api.put(`/api/products/${id}`, { name_ar: 'Burger', name_en: 'برجر', sku: 'OLD SKU 1', sell_price: 12 });
    expect(kept.status).toBe(200);
    expectInvalid(await api.put(`/api/products/${id}`, { name_en: 'برجر لحم' }), 'name_en', 'ARABIC_NOT_ALLOWED');
  });

  it('applies the same rules to a category named by a product (older clients, CSV)', async () => {
    expect(await api.post('/api/products', product({ category_ar: 'Drinks' }))).toMatchObject(invalid('category_ar', 'ARABIC_REQUIRED'));
    expect(await api.post('/api/products', product({ category_ar: 'مشروبات', category_en: 'مشروبات' }))).toMatchObject(
      invalid('category_en', 'ARABIC_NOT_ALLOWED')
    );
  });

  it.each([
    ['name_ar', { name_ar: 'Al Ufuq Co' }, 'ARABIC_REQUIRED'],
    ['name_en', { name_en: 'شركة الأفق' }, 'ARABIC_NOT_ALLOWED'],
    ['phone', { phone: '+966500000000' }, 'INVALID_PHONE'],
    ['phone', { phone: '0500 000 000' }, 'INVALID_PHONE'],
    ['phone', { phone: '05000000' }, 'INVALID_PHONE'],
    ['cr_number', { cr_number: '10101' }, 'INVALID_CR'],
    ['cr_number', { cr_number: 'CR-1010101' }, 'INVALID_CR'],
  ])('refuses a customer whose %s does not suit (%j)', async (field, overrides, reason) => {
    expect(await api.post('/api/customers', { name_ar: 'شركة الأفق', ...overrides })).toMatchObject(invalid(field, reason));
  });

  it.each(['a@b', 'name@example', 'name@@example.com', 'name..x@example.com', '.name@example.com', 'اسم@example.com', 'name @example.com'])(
    'refuses the supplier email %j',
    async (email) => {
      expect(await api.post('/api/suppliers', { name_ar: 'مورد', email })).toMatchObject(invalid('email', 'INVALID_EMAIL'));
    }
  );

  it('accepts a full customer and supplier, with Arabic digits stored as Latin ones', async () => {
    const customer = await api.post('/api/customers', { name_ar: 'شركة ABC', name_en: 'ABC Co.', phone: '920012345', cr_number: '١٠١٠١٠١٠١٠' });
    expect(customer.status).toBe(201);
    const stored = (await t.one('SELECT phone, cr_number FROM customers WHERE id = ?', [customer.body.customerId])) as Record<string, string>;
    expect(stored).toEqual({ phone: '920012345', cr_number: '1010101010' });
    expect((await api.post('/api/suppliers', { name_ar: 'مورد', email: 'Orders.Main+po@supplier-one.com.sa' })).status).toBe(201);
  });

  it('keeps a customer saved before the rules editable, as the form sends it back', async () => {
    const created = await api.post('/api/customers', { name_ar: 'عميل قديم' });
    const id = created.body.customerId as number;
    await t.run("UPDATE customers SET phone = '+966 50 000 0000', cr_number = 'CR-1', name_en = 'عميل' WHERE id = ?", [id]);
    const kept = await api.put(`/api/customers/${id}`, { name_ar: 'عميل قديم', name_en: 'عميل', phone: '+966 50 000 0000', cr_number: 'CR-1', address_ar: 'جدة' });
    expect(kept.status).toBe(200);
    expectInvalid(await api.put(`/api/customers/${id}`, { phone: '+966 50 000 0001' }), 'phone', 'INVALID_PHONE');
  });

  it('applies the rules to roles and categories, before the English names fall back to the Arabic ones', async () => {
    expectInvalid(await api.post('/api/roles', { name_ar: 'Kitchen', permissions: [] }), 'name_ar', 'ARABIC_REQUIRED');
    expectInvalid(await api.post('/api/roles', { name_ar: 'مطبخ', name_en: 'مطبخ', permissions: [] }), 'name_en', 'ARABIC_NOT_ALLOWED');
    expectInvalid(await api.post('/api/roles', { name_ar: 'مطبخ', description_en: 'تحضير', permissions: [] }), 'description_en', 'ARABIC_NOT_ALLOWED');
    const role = await api.post('/api/roles', { name_ar: 'مطبخ', description_ar: 'تحضير الطلبات', permissions: [] });
    expect(role.status).toBe(201);
    expectInvalid(await api.post('/api/categories', { name_ar: 'Grills' }), 'name_ar', 'ARABIC_REQUIRED');
    expectInvalid(await api.post('/api/categories', { name_ar: 'مشويات', name_en: 'مشويات' }), 'name_en', 'ARABIC_NOT_ALLOWED');
    const category = await api.post('/api/categories', { name_ar: 'مقبلات' });
    expect(category.body.category.name_en).toBe('مقبلات'); // the fallback, as before
  });
});
