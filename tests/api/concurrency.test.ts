import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { riyadhToday } from '../../shared/dates.ts';
import { ADMIN, bearer, createTestApp, createUserWithRole, openShift, roleIdBySlug, type TestApp } from '../helpers/app.ts';

// R3.3: on MySQL / MariaDB every request has its own connection, so two
// requests really can meet inside the same rows. Each case below sends them
// at the same moment and checks the outcome is the one a single request
// would give: row locks (FOR UPDATE), atomic numbering, keys claimed first.
// Plus what each document now records: the Riyadh business date and the cost
// at the moment of sale (never shown), and the 10,000,000 limit (owner, a).
let t: TestApp;
let token: string;

const api = (method: 'get' | 'post' | 'put', url: string, body?: object, as = token) => {
  const req = request(t.app)[method](url).set(bearer(as));
  return body ? req.send(body) : req;
};
const saleBody = (productId: number, qty = 1) => ({
  items: [{ product_id: productId, qty }],
  invoice_subtype: '0200000',
  payment_method: 'cash',
  cash_amount: 0,
  discount_total: 0,
  customer_id: null,
});
let skuCounter = 0;
async function newProduct(stock: number, values: Record<string, unknown> = {}): Promise<number> {
  const res = await api('post', '/api/products', { sku: `CC-${++skuCounter}`, name_ar: 'صنف تزامن', sell_price: 5, cost_price: 2.5, stock_qty: stock, ...values });
  if (res.status !== 201) throw new Error(`product: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.product.id as number;
}
const statuses = (responses: request.Response[]) => responses.map((r) => r.status).sort((a, b) => a - b);

beforeAll(async () => {
  t = await createTestApp();
});
afterAll(() => t.cleanup());

describe('two requests at the same moment (R3.3)', () => {
  it('first-run setup creates one administrator only', async () => {
    const setups = await Promise.all([0, 1, 2].map(() => request(t.app).post('/api/auth/register').send(ADMIN)));
    expect(statuses(setups)).toEqual([201, 403, 403]);
    expect(setups.filter((r) => r.status === 403).every((r) => r.body.code === 'REGISTRATION_CLOSED')).toBe(true);
    expect(((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM users')) ?? { n: 0 }).n).toBe(1);
    token = setups.find((r) => r.status === 201)?.body.token as string;
    // Nothing is sold without an open shift (owner, 2026-12-16).
    await openShift(t.app, token);
  });

  it('sell the last unit once', async () => {
    const id = await newProduct(1);
    const sales = await Promise.all([0, 1, 2].map(() => api('post', '/api/invoices', saleBody(id))));
    expect(statuses(sales)).toEqual([201, 400, 400]);
    expect(sales.filter((r) => r.status === 400).every((r) => r.body.code === 'INSUFFICIENT_STOCK')).toBe(true);
    expect(await t.one('SELECT stock_qty FROM products WHERE id = ?', [id])).toEqual({ stock_qty: 0 });
    expect(await t.all("SELECT balance_after FROM stock_movements WHERE product_id = ? AND type = 'sale'", [id])).toEqual([
      { balance_after: 0 },
    ]);
  });

  it('lose no stock change when adjustments of one product meet (no document number to queue them)', async () => {
    const id = await newProduct(10);
    const moves = await Promise.all(
      [0, 1, 2, 3, 4].map(() => api('post', '/api/v1/stock-movements', { product_id: id, type: 'adjustment', qty: -2, reference_no: 'جرد' }))
    );
    expect(moves.every((r) => r.status === 201)).toBe(true);
    expect(await t.one('SELECT stock_qty FROM products WHERE id = ?', [id])).toEqual({ stock_qty: 0 });
    // Every movement saw the balance the previous one left: 8, 6, 4, 2, 0.
    const balances = (await t.all<{ balance_after: number }>(
      "SELECT balance_after FROM stock_movements WHERE product_id = ? AND type = 'adjustment' ORDER BY balance_after DESC",
      [id]
    )).map((r) => r.balance_after);
    expect(balances).toEqual([8, 6, 4, 2, 0]);
  });

  it('never give two documents the same number', async () => {
    const receipts = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        api('post', '/api/vouchers', { voucher_type: 'receipt', payment_channel: 'cash', party_name: `P${i}`, amount: 1, voucher_date: riyadhToday() })
      )
    );
    expect(receipts.every((r) => r.status === 201)).toBe(true);
    const numbers = receipts.map((r) => r.body.voucher.voucher_number as string);
    expect(new Set(numbers).size).toBe(8);
    const values = numbers.map((n) => Number(n.slice(-5))).sort((a, b) => a - b);
    expect(values[7] - values[0]).toBe(7); // consecutive: no number lost or repeated
  });

  it('issue one credit note per invoice', async () => {
    const sale = await api('post', '/api/invoices', saleBody(await newProduct(5)));
    const notes = await Promise.all([0, 1, 2].map(() => api('post', `/api/invoices/${sale.body.invoice.id}/credit-note`)));
    expect(statuses(notes)).toEqual([201, 400, 400]);
    expect(notes.filter((r) => r.status === 400).every((r) => r.body.code === 'ALREADY_RETURNED')).toBe(true);
    const related = await t.all('SELECT id FROM invoices WHERE related_invoice_number = ?', [sale.body.invoice.invoice_number]);
    expect(related).toHaveLength(1);
  });

  it('void a voucher once', async () => {
    const voucher = await api('post', '/api/vouchers', { voucher_type: 'payment', payment_channel: 'cash', party_name: 'X', amount: 3, voucher_date: riyadhToday() });
    const voids = await Promise.all([0, 1].map(() => api('post', `/api/vouchers/${voucher.body.voucher.id}/void`, { reason: 'خطأ في الإدخال' })));
    expect(statuses(voids)).toEqual([200, 409]);
    expect(voids.find((r) => r.status === 409)?.body.code).toBe('ALREADY_VOID');
  });

  it('count both of two payments made together', async () => {
    const purchase = await api('post', '/api/purchases', {
      supplier_id: 1,
      payment_status: 'credit',
      items: [{ product_id: 1, qty: 10, unit_cost: 10, tax_rate: 0 }],
    });
    expect(purchase.status).toBe(201);
    const id = purchase.body.purchase.id as number;
    const payments = await Promise.all([0, 1].map(() => api('post', `/api/purchases/${id}/pay`, { amount: 30 })));
    expect(payments.every((r) => r.status === 200)).toBe(true);
    expect(await t.one('SELECT paid_amount, payment_status FROM purchases WHERE id = ?', [id])).toEqual({
      paid_amount: 60,
      payment_status: 'partial',
    });
  });

  it('save one sale for two identical requests with the same Idempotency-Key', async () => {
    const id = await newProduct(10);
    const before = ((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM invoices')) ?? { n: 0 }).n;
    const sales = await Promise.all(
      [0, 1].map(() => api('post', '/api/invoices', saleBody(id, 2)).set('Idempotency-Key', 'concurrent-sale-0001'))
    );
    expect(sales.map((r) => r.status)).toEqual([201, 201]);
    expect(sales[0].body.invoice.id).toBe(sales[1].body.invoice.id);
    expect(sales.filter((r) => r.headers['idempotent-replayed'] === 'true')).toHaveLength(1);
    expect(((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM invoices')) ?? { n: 0 }).n).toBe(before + 1);
    expect(await t.one('SELECT stock_qty FROM products WHERE id = ?', [id])).toEqual({ stock_qty: 8 });
  });

  it('never leave the system without a user administrator', async () => {
    const second = await createUserWithRole(t.app, token, 'admin', 'second-admin@test.local', 'admin-pass-456');
    const firstId = ((await t.one<{ id: number }>('SELECT id FROM users WHERE email = ?', [ADMIN.email])) ?? { id: 0 }).id;
    const cashier = await roleIdBySlug(t.app, token, 'cashier');
    const demote = (userId: number, email: string, as: string) =>
      api('put', `/api/users/${userId}`, { full_name: 'Admin', email, phone: '', role_id: cashier, is_active: true }, as);
    // Each administrator demotes the other at the same moment.
    const results = await Promise.all([
      demote(second.userId, 'second-admin@test.local', token),
      demote(firstId, ADMIN.email, second.token),
    ]);
    const outcome = statuses(results);
    // One of them wins; the other is refused, or no longer allowed to manage users.
    expect(outcome[0]).toBe(200);
    expect([400, 401, 403]).toContain(outcome[1]);
    const admins = await t.all<{ id: number }>("SELECT id FROM users WHERE role = 'admin' AND is_active = 1");
    expect(admins).toHaveLength(1);
    // Either can win the race: the next tests go on as the one still in charge.
    if (admins[0]?.id === second.userId) token = second.token;
  });

  it('create a category once when two requests name it together', async () => {
    await Promise.all([0, 1].map(() => api('post', '/api/categories', { name_ar: 'فئة متزامنة' })));
    expect(await t.all("SELECT id FROM categories WHERE name_ar = 'فئة متزامنة'")).toHaveLength(1);
  });

  it('count every failed sign-in sent together', async () => {
    const email = 'nobody-here@test.local';
    await Promise.all([0, 1, 2, 3].map(() => request(t.app).post('/api/auth/login').send({ email, password: 'wrong-pass-1' })));
    expect(await t.one('SELECT failed_count FROM login_attempts WHERE email = ?', [email])).toEqual({ failed_count: 4 });
  });
});

describe('amounts (R3.3, owner option a: 10,000,000 per line and per document)', () => {
  it('refuse a sale line above the limit, naming the line', async () => {
    const id = await newProduct(20, { sell_price: 1_000_000 });
    const res = await api('post', '/api/invoices', saleBody(id, 11)); // 11,000,000, VAT included (D5)
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'AMOUNT_TOO_LARGE', line: 1, max: 10_000_000 });
    expect(await t.one('SELECT stock_qty FROM products WHERE id = ?', [id])).toEqual({ stock_qty: 20 });
  });

  it('refuse a sale whose lines fit but whose total does not', async () => {
    const id = await newProduct(20, { sell_price: 1_000_000 });
    // 6,000,000 and 5,000,000 each fit; together 11,000,000 (VAT included) does not.
    const res = await api('post', '/api/invoices', { ...saleBody(id, 6), items: [{ product_id: id, qty: 6 }, { product_id: id, qty: 5 }] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'AMOUNT_TOO_LARGE', field: 'items' });
  });

  it('refuse a purchase line above the limit', async () => {
    const res = await api('post', '/api/purchases', {
      supplier_id: 1,
      items: [{ product_id: 1, qty: 11, unit_cost: 1_000_000, tax_rate: 0 }],
    });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'AMOUNT_TOO_LARGE', line: 1 });
  });
});

describe('what a document records (R3.3)', () => {
  it('a sale keeps its Riyadh business date and the cost at that moment, which no response shows', async () => {
    const id = await newProduct(5, { cost_price: 2.5 });
    const sale = await api('post', '/api/invoices', saleBody(id));
    expect(sale.status).toBe(201);
    const invoiceId = sale.body.invoice.id as number;
    expect(await t.one('SELECT business_date FROM invoices WHERE id = ?', [invoiceId])).toEqual({ business_date: riyadhToday() });

    // A later cost change does not touch what the sale recorded.
    const product = await api('get', `/api/v1/products/${id}`);
    await api('put', `/api/products/${id}`, { ...product.body.data, cost_price: 9 });
    expect(await t.one('SELECT unit_cost FROM invoice_items WHERE invoice_id = ?', [invoiceId])).toEqual({ unit_cost: 2.5 });

    const v1 = await api('get', `/api/v1/invoices/${invoiceId}`);
    expect(JSON.stringify([sale.body, v1.body])).not.toMatch(/unit_cost|business_date/);
  });

  it('a credit note is dated the day it is issued and keeps the original costs', async () => {
    const id = await newProduct(5, { cost_price: 3 });
    const sale = await api('post', '/api/invoices', saleBody(id, 2));
    const invoiceId = sale.body.invoice.id as number;
    await t.run('UPDATE invoices SET business_date = ? WHERE id = ?', ['2026-01-15', invoiceId]);
    const note = await api('post', `/api/invoices/${invoiceId}/credit-note`);
    expect(note.status).toBe(201);
    const noteRow = await t.one<{ id: number; business_date: string }>(
      "SELECT id, business_date FROM invoices WHERE invoice_type_code = '381' AND related_invoice_number = ?",
      [sale.body.invoice.invoice_number]
    );
    expect(noteRow?.business_date).toBe(riyadhToday());
    expect(await t.all('SELECT unit_cost FROM invoice_items WHERE invoice_id = ?', [noteRow?.id])).toEqual([{ unit_cost: 3 }]);
  });

  it('a purchase keeps the Riyadh date it was received', async () => {
    const res = await api('post', '/api/purchases', { supplier_id: 1, items: [{ product_id: 1, qty: 1, unit_cost: 5, tax_rate: 15 }] });
    expect(await t.one('SELECT business_date FROM purchases WHERE id = ?', [res.body.purchase.id])).toEqual({ business_date: riyadhToday() });
  });
});

describe('sign-in with an email no account can have (R3.3)', () => {
  it('answers as for an unknown email and records nothing', async () => {
    const email = `${'a'.repeat(300)}@test.local`;
    const res = await request(t.app).post('/api/auth/login').send({ email, password: 'whatever-1' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
    expect(await t.all('SELECT email FROM login_attempts WHERE email = ?', [email])).toEqual([]);
  });
});

// Shifts (owner, 2026-12-16): one drawer, one open shift; a sale and the close
// lock the same row, so a sale is either in the shift's count or refused.
describe('shifts at the same moment', () => {
  it('a sale sent while the shift closes is counted in it or refused, never lost', async () => {
    const id = await newProduct(50);
    const open = await t.one<{ id: number }>('SELECT id FROM shifts WHERE status = ?', ['open']);
    const shiftId = Number(open?.id);
    const before = await t.one<{ n: number }>("SELECT COUNT(*) AS n FROM invoices WHERE shift_id = ? AND invoice_type_code = '388'", [shiftId]);
    const [closed, ...sales] = await Promise.all([
      api('post', `/api/v1/shifts/${shiftId}/close`, { counted_cash: 0 }),
      ...[0, 1, 2, 3].map(() => api('post', '/api/invoices', saleBody(id))),
    ]);
    expect(closed.status).toBe(200);
    const outcomes = sales.map((r) => (r.status === 201 ? 'saved' : `${r.status} ${r.body.code}`));
    expect(outcomes.filter((o) => o !== 'saved' && o !== '409 SHIFT_REQUIRED')).toEqual([]);
    const saved = sales.filter((r) => r.status === 201).map((r) => r.body.invoice.id as number);
    // Every saved sale is in the closed shift, and its count holds every one of them.
    for (const invoiceId of saved) expect(await t.one('SELECT shift_id FROM invoices WHERE id = ?', [invoiceId])).toEqual({ shift_id: shiftId });
    expect(closed.body.data.figures.sales_count).toBe(Number(before?.n) + saved.length);
    // And no sale of it was saved anywhere else.
    expect(await t.one('SELECT COUNT(*) AS n FROM invoice_items WHERE product_id = ?', [id])).toEqual({ n: saved.length });
  });

  it('opens one shift when two openings are sent together', async () => {
    const opens = await Promise.all([0, 1, 2].map(() => api('post', '/api/v1/shifts', { opening_float: 10 })));
    expect(statuses(opens)).toEqual([201, 409, 409]);
    expect(opens.filter((r) => r.status === 409).every((r) => r.body.error.code === 'SHIFT_ALREADY_OPEN')).toBe(true);
    expect(await t.one("SELECT COUNT(*) AS n FROM shifts WHERE status = 'open'")).toEqual({ n: 1 });
  });
});
