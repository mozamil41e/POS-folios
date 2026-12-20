import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { migrateToLatest } from '../../server/src/db/migrate.ts';
import { MIGRATIONS } from '../../server/src/db/migrations/index.ts';
import { riyadhToday } from '../../shared/dates.ts';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';
import { createTestDatabase, testServer } from '../helpers/mysql.ts';

// Shifts (owner, 2026-12-16, the restaurant manager's request; decisions 1–8
// all (a)). Hand-calculated figures (sell prices include VAT, D5):
//   Shift 1 (an earlier one): float 0; one cash sale of 2 juices = 46, closed with 46 counted.
//   Shift 2: float 200.
//     cash sale   30 shawarma × 50            = 1500   cash 1500
//     split sale  10 shawarma × 50            =  500   cash 350, card 150
//     card sale    4 juices × 23 − 2 discount =   90   card 90
//     credit note of shift 1's sale (46, cash) — counted here, where the money left
//     cash payment voucher today 30           counted
//     cash payment voucher yesterday 500      not in any drawer
//     bank receipt voucher today 1000         not in any drawer
//     cash receipt voucher today 80, voided   not counted
//   expected cash = 200 + 1500 + 350 − 46 − 30            = 1974
//   then a withdrawal of 150 and a deposit of 50:  1974 − 150 + 50 = 1874
//   counted 1860 → difference −14 (a shortage)
//   card expected = 150 + 90 = 240; the terminal's total 250 → card difference +10
//   sales 3 for 2090, returns 1 for 46, discounts 2.

let t: TestApp;
let token: string;
let shawarma: number;
let juice: number;

const api = (method: 'post' | 'get' | 'patch', path: string, body?: Record<string, unknown>, as = token) => {
  const req = request(t.app)[method](path).set(bearer(as));
  return body ? req.send(body) : req;
};
const must = async (pending: PromiseLike<request.Response>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const sale = (items: Array<{ product_id: number; qty: number }>, extra: Record<string, unknown> = {}, as = token) =>
  api('post', '/api/invoices', { items, payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }, as);
const voucher = (body: Record<string, unknown>) => api('post', '/api/v1/vouchers', body);

const yesterday = () => {
  const day = new Date(`${riyadhToday()}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
};

const FIGURES = {
  sales_count: 3,
  returns_count: 1,
  sales_total: 2090,
  returns_total: 46,
  discount_total: 2,
  cash_sales: 1850,
  cash_returns: 46,
  card_sales: 240,
  card_returns: 0,
  cash_receipts: 0,
  cash_payments: 30,
  withdrawals: 150,
  deposits: 50,
  expected_cash: 1874,
  card_expected: 240,
};

let firstShift: number;
let secondShift: number;
let oldSale: number;
let paymentToday: number;
let cashier: { token: string; userId: number };
let manager: { token: string; userId: number };

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app, { shift: false });
  shawarma = (await must(api('post', '/api/products', { sku: 'SHAW', name_ar: 'شاورما', kind: 'dish', sell_price: 50, cost_price: 20, tax_rate: 15 }), 201)).body.product.id;
  juice = (await must(api('post', '/api/products', { sku: 'JUICE', name_ar: 'عصير', kind: 'dish', sell_price: 23, cost_price: 8, tax_rate: 15 }), 201)).body.product.id;
  cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier@example.com');
  manager = await createUserWithRole(t.app, token, 'manager', 'manager@example.com');
});
afterAll(() => t.cleanup());

describe('before any shift is open', () => {
  it('refuses a sale and a credit note with SHIFT_REQUIRED, and there is no current shift', async () => {
    const refused = await sale([{ product_id: shawarma, qty: 1 }]);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SHIFT_REQUIRED');
    const v1 = await request(t.app)
      .post('/api/v1/invoices')
      .set(bearer(token))
      .set('Idempotency-Key', 'shift-required-0001')
      .send({ items: [{ product_id: shawarma, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000' });
    expect(v1.status).toBe(409);
    expect(v1.body.error.code).toBe('SHIFT_REQUIRED');
    expect((await must(api('get', '/api/v1/shifts/current'), 200)).body.data).toBeNull();
    expect(await t.one('SELECT COUNT(*) AS n FROM invoices')).toEqual({ n: 0 });
    // Nothing was taken: the number is not used up either.
    expect(await t.all("SELECT doc_type FROM document_sequences WHERE doc_type = 'INV'")).toEqual([]);
  });

  it('still saves a cash voucher, in no drawer, and still holds a cart', async () => {
    const saved = await must(voucher({ party_name: 'قبل الورديات', amount: 5, voucher_type: 'payment' }), 201);
    expect(await t.one('SELECT shift_id FROM vouchers WHERE id = ?', [saved.body.data.id])).toEqual({ shift_id: null });
    await must(api('post', '/api/v1/held-carts', { items: [{ product_id: shawarma, qty: 1 }] }), 201);
  });

  it('refuses an opening without a float, or with one below 0', async () => {
    const none = await api('post', '/api/v1/shifts', {});
    expect(none.status).toBe(400);
    expect(none.body.error.details).toMatchObject({ field: 'opening_float', reason: 'REQUIRED' });
    const negative = await api('post', '/api/v1/shifts', { opening_float: -1 });
    expect(negative.body.error.details).toMatchObject({ field: 'opening_float', reason: 'MUST_NOT_BE_NEGATIVE' });
    const text = await api('post', '/api/v1/shifts', { opening_float: 'مئتان' });
    expect(text.body.error.details).toMatchObject({ field: 'opening_float', reason: 'INVALID_NUMBER' });
  });
});

describe('an earlier shift', () => {
  it('is opened with its number, sells, and closes with nothing missing', async () => {
    const opened = await must(api('post', '/api/v1/shifts', { opening_float: 0 }), 201);
    firstShift = opened.body.data.id;
    const year = riyadhToday().slice(0, 4);
    expect(opened.body.data).toMatchObject({ shift_number: `SHF-${year}-00001`, status: 'open', opening_float: 0, business_date: riyadhToday(), opened_by: 1 });

    oldSale = (await must(sale([{ product_id: juice, qty: 2 }]), 201)).body.invoice.id;
    const closed = await must(api('post', `/api/v1/shifts/${firstShift}/close`, { counted_cash: 46 }), 200);
    expect(closed.body.data).toMatchObject({ status: 'closed', counted_cash: 46, cash_difference: 0, card_terminal_total: null, card_difference: null });
    expect(closed.body.data.figures).toMatchObject({ sales_count: 1, cash_sales: 46, expected_cash: 46 });
  });
});

describe('the shift of the example', () => {
  it('opens with its float; a second opening is refused while it is open', async () => {
    const opened = await must(api('post', '/api/v1/shifts', { opening_float: 200 }), 201);
    secondShift = opened.body.data.id;
    expect(opened.body.data.shift_number.endsWith('-00002')).toBe(true);
    const again = await api('post', '/api/v1/shifts', { opening_float: 50 }, cashier.token);
    expect(again.status).toBe(409);
    expect(again.body.error).toMatchObject({ code: 'SHIFT_ALREADY_OPEN', details: { shift_number: opened.body.data.shift_number } });
  });

  it('takes every sale, the credit note of the earlier sale and today\'s cash vouchers, and nothing else', async () => {
    const cash = await must(sale([{ product_id: shawarma, qty: 30 }]), 201);
    const split = await must(sale([{ product_id: shawarma, qty: 10 }], { payment_method: 'split', cash_amount: 350 }), 201);
    const card = await must(sale([{ product_id: juice, qty: 4 }], { payment_method: 'card', discount_total: 2 }), 201);
    const credit = await must(api('post', `/api/invoices/${oldSale}/credit-note`), 201);
    paymentToday = (await must(voucher({ party_name: 'غاز', amount: 30, voucher_type: 'payment', payment_channel: 'cash' }), 201)).body.data.id;
    const older = await must(voucher({ party_name: 'صيانة', amount: 500, voucher_type: 'payment', payment_channel: 'cash', voucher_date: yesterday() }), 201);
    const bank = await must(voucher({ party_name: 'تحويل', amount: 1000, voucher_type: 'receipt', payment_channel: 'bank' }), 201);
    const voided = await must(voucher({ party_name: 'إيراد', amount: 80, voucher_type: 'receipt', payment_channel: 'cash' }), 201);
    await must(api('post', `/api/v1/vouchers/${voided.body.data.id}/void`, { reason: 'أُدخل خطأ' }), 200);

    const shiftOf = async (table: string, id: number) => (await t.one<{ shift_id: number | null }>(`SELECT shift_id FROM ${table} WHERE id = ?`, [id]))?.shift_id;
    expect(await shiftOf('invoices', oldSale)).toBe(firstShift);
    for (const id of [cash.body.invoice.id, split.body.invoice.id, card.body.invoice.id, credit.body.invoice.id]) expect(await shiftOf('invoices', id)).toBe(secondShift);
    expect(await shiftOf('vouchers', paymentToday)).toBe(secondShift);
    expect(await shiftOf('vouchers', voided.body.data.id)).toBe(secondShift);
    expect(await shiftOf('vouchers', older.body.data.id)).toBeNull();
    expect(await shiftOf('vouchers', bank.body.data.id)).toBeNull();
  });

  it('shows the expected cash so far to the manager only: the cashier counts blind', async () => {
    const forManager = (await must(api('get', '/api/v1/shifts/current', undefined, manager.token), 200)).body.data;
    expect(forManager.figures).toMatchObject({ cash_sales: 1850, cash_returns: 46, cash_payments: 30, expected_cash: 1974, card_expected: 240 });
    const forCashier = (await must(api('get', '/api/v1/shifts/current', undefined, cashier.token), 200)).body.data;
    expect(forCashier).toMatchObject({ id: secondShift, opening_float: 200, opened_by_name: expect.any(String), figures: null });
    expect(forCashier.counted_cash).toBeNull();
  });

  it('records a withdrawal and a deposit on the open shift, for shifts.manage only', async () => {
    expect((await api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'withdrawal', amount: 150, reason: 'بنك' }, cashier.token)).status).toBe(403);
    const refused = await api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'withdrawal', amount: 0.001, reason: 'بنك' }, manager.token);
    expect(refused.body.error.details).toMatchObject({ field: 'amount', reason: 'MUST_BE_POSITIVE' });
    const noReason = await api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'deposit', amount: 50, reason: '  ' }, manager.token);
    expect(noReason.body.error.details).toMatchObject({ field: 'reason', reason: 'REQUIRED' });
    const badKind = await api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'expense', amount: 50, reason: 'x' }, manager.token);
    expect(badKind.status).toBe(400);

    await must(api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'withdrawal', amount: 150, reason: 'إيداع في البنك' }, manager.token), 201);
    const after = await must(api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'deposit', amount: 50, reason: 'فكّة إضافية' }, manager.token), 201);
    expect(after.body.data.movements).toMatchObject([
      { kind: 'withdrawal', amount: 150, reason: 'إيداع في البنك', created_by: manager.userId, created_by_name: 'manager user' },
      { kind: 'deposit', amount: 50, reason: 'فكّة إضافية', created_by: manager.userId },
    ]);
    expect(after.body.data.figures).toMatchObject({ withdrawals: 150, deposits: 50, expected_cash: 1874 });
    // Not a voucher: no expense anywhere.
    expect(await t.one("SELECT COUNT(*) AS n FROM vouchers WHERE party_name IN ('إيداع في البنك', 'فكّة إضافية')")).toEqual({ n: 0 });
  });

  it('refuses a close without the count, and keeps the shift open', async () => {
    const none = await api('post', `/api/v1/shifts/${secondShift}/close`, { card_terminal_total: 250 }, cashier.token);
    expect(none.status).toBe(400);
    expect(none.body.error.details).toMatchObject({ field: 'counted_cash', reason: 'REQUIRED' });
    expect(await t.one('SELECT status FROM shifts WHERE id = ?', [secondShift])).toEqual({ status: 'open' });
  });

  it('closes with the count and the terminal total: the report has the expected amounts and both differences', async () => {
    const closed = await must(api('post', `/api/v1/shifts/${secondShift}/close`, { counted_cash: '1860', card_terminal_total: 250 }, cashier.token), 200);
    expect(closed.body.data).toMatchObject({
      status: 'closed',
      counted_cash: 1860,
      cash_difference: -14,
      card_terminal_total: 250,
      card_difference: 10,
      closed_by: cashier.userId,
      closed_by_name: 'cashier user',
      figures: FIGURES,
    });
    expect(await t.one('SELECT open_slot FROM shifts WHERE id = ?', [secondShift])).toEqual({ open_slot: null });
    const log = await t.one<{ details: string; user_id: number }>("SELECT details, user_id FROM audit_logs WHERE action = 'shift.close' AND entity_id = ?", [secondShift]);
    expect(log?.user_id).toBe(cashier.userId);
    expect(JSON.parse(log?.details ?? '{}')).toEqual({
      expected_cash: 1874,
      counted_cash: 1860,
      cash_difference: -14,
      card_expected: 240,
      card_terminal_total: 250,
      card_difference: 10,
    });
  });

  it('keeps the closed figures when a voucher of the shift is voided afterwards', async () => {
    await must(api('post', `/api/v1/vouchers/${paymentToday}/void`, { reason: 'مكرر' }), 200);
    const details = (await must(api('get', `/api/v1/shifts/${secondShift}`, undefined, manager.token), 200)).body.data;
    expect(details.figures).toEqual(FIGURES);
    expect(details.cash_difference).toBe(-14);
  });

  it('refuses sales, credit notes, a second close and a withdrawal once it is closed', async () => {
    expect((await sale([{ product_id: shawarma, qty: 1 }])).body.code).toBe('SHIFT_REQUIRED');
    const anotherSale = await must(api('get', '/api/v1/invoices?type=388'), 200);
    const credit = await api('post', `/api/invoices/${anotherSale.body.data[0].id}/credit-note`);
    expect(credit.body.code).toBe('SHIFT_REQUIRED');
    const again = await api('post', `/api/v1/shifts/${secondShift}/close`, { counted_cash: 0 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('SHIFT_CLOSED');
    const late = await api('post', `/api/v1/shifts/${secondShift}/cash-movements`, { kind: 'deposit', amount: 5, reason: 'x' }, manager.token);
    expect(late.body.error.code).toBe('SHIFT_CLOSED');
    expect((await api('post', '/api/v1/shifts/999/close', { counted_cash: 0 })).body.error.code).toBe('SHIFT_NOT_FOUND');
    expect((await api('post', '/api/v1/shifts/abc/close', { counted_cash: 0 })).body.error.code).toBe('INVALID_ID');
  });

  it("takes the manager's note, and logs it only when it changes; the figures never move", async () => {
    const noted = await must(api('patch', `/api/v1/shifts/${secondShift}`, { notes: 'العجز من بيعة شبكة سُجّلت نقداً' }, manager.token), 200);
    expect(noted.body.data).toMatchObject({ notes: 'العجز من بيعة شبكة سُجّلت نقداً', figures: FIGURES, cash_difference: -14 });
    await must(api('patch', `/api/v1/shifts/${secondShift}`, { notes: 'العجز من بيعة شبكة سُجّلت نقداً' }, manager.token), 200);
    await must(api('patch', `/api/v1/shifts/${secondShift}`, { counted_cash: 1874 }, manager.token), 200);
    expect(await t.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'shift.update'")).toEqual({ n: 1 });
    expect(await t.one('SELECT counted_cash FROM shifts WHERE id = ?', [secondShift])).toEqual({ counted_cash: 1860 });
    expect((await api('patch', `/api/v1/shifts/${secondShift}`, { notes: 'x'.repeat(301) }, manager.token)).body.error.details).toMatchObject({ reason: 'TOO_LONG' });
  });
});

describe('reading shifts', () => {
  it('lists them newest first for shifts.manage, with the period filter', async () => {
    const list = await must(api('get', '/api/v1/shifts', undefined, manager.token), 200);
    expect(list.body.meta).toMatchObject({ total: 2 });
    expect(list.body.data.map((s: { id: number }) => s.id)).toEqual([secondShift, firstShift]);
    expect(list.body.data[0]).toMatchObject({ opened_by_name: expect.any(String), closed_by_name: 'cashier user', cash_difference: -14 });
    const none = await must(api('get', '/api/v1/shifts?to=2020-01-01', undefined, manager.token), 200);
    expect(none.body).toMatchObject({ data: [], meta: { total: 0 } });
    const today = await must(api('get', `/api/v1/shifts?from=${riyadhToday()}&to=${riyadhToday()}`, undefined, manager.token), 200);
    expect(today.body.meta.total).toBe(2);
    expect((await api('get', '/api/v1/shifts?from=2026-02-30', undefined, manager.token)).body.error.details).toMatchObject({ field: 'from', reason: 'INVALID_DATE' });
  });

  it('shows the open shift in the list with its figures as they stand', async () => {
    await must(api('post', '/api/v1/shifts', { opening_float: 75 }, cashier.token), 201);
    await must(sale([{ product_id: juice, qty: 1 }], {}, cashier.token), 201);
    const list = await must(api('get', '/api/v1/shifts', undefined, manager.token), 200);
    expect(list.body.data[0]).toMatchObject({ status: 'open', opened_by: cashier.userId, counted_cash: null, figures: { sales_count: 1, cash_sales: 23, expected_cash: 98 } });
  });

  it('keeps the list and the details from the cashier, and opening and closing from a role that does not sell', async () => {
    expect((await api('get', '/api/v1/shifts', undefined, cashier.token)).status).toBe(403);
    expect((await api('get', `/api/v1/shifts/${secondShift}`, undefined, cashier.token)).status).toBe(403);
    expect((await api('patch', `/api/v1/shifts/${secondShift}`, { notes: 'x' }, cashier.token)).status).toBe(403);
    const accountant = await createUserWithRole(t.app, token, 'accountant', 'accountant@example.com');
    expect((await api('get', '/api/v1/shifts/current', undefined, accountant.token)).status).toBe(403);
    expect((await api('post', '/api/v1/shifts', { opening_float: 0 }, accountant.token)).status).toBe(403);
  });

  it('never deletes who opened or closed a shift: such a user is deactivated instead', async () => {
    const res = await request(t.app).delete(`/api/users/${cashier.userId}`).set(bearer(token));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('USER_HAS_RECORDS');
  });
});

const server = testServer();

// Migration 017 gives the shift permissions to the roles there are: whoever
// sells today opens and closes the shift the morning after the deploy.
describe.skipIf(!server)('migration 017 on a database that already has roles and documents', () => {
  it('gives shifts.operate to every role that sells and shifts.manage to the branch manager, and leaves documents without a shift', async () => {
    if (!server) throw new Error('no database server');
    const db = await createTestDatabase(server);
    try {
      const before = Object.fromEntries(Object.entries(MIGRATIONS).filter(([name]) => name <= '016-order-type'));
      await migrateToLatest(db.kysely, { migrations: before });
      await sql`INSERT INTO roles (slug, name_ar, name_en, description_ar, description_en, permissions_json, is_system, created_at)
                VALUES ('waiter', 'نادل', 'Waiter', '', '', '["pos.access","pos.hold"]', 0, NOW(3)),
                       ('kitchen', 'مطبخ', 'Kitchen', '', '', '["production.manage"]', 0, NOW(3))`.execute(db.kysely);
      await sql`INSERT INTO vouchers (voucher_number, voucher_type, payment_channel, party_name, amount, voucher_date, created_at)
                VALUES ('PAY-2026-00001', 'payment', 'cash', 'قديم', 10, '2026-12-01', NOW(3))`.execute(db.kysely);

      expect(await migrateToLatest(db.kysely)).toEqual(['017-shifts', '018-shift-midnight-close']);
      const roles = (await sql<{ slug: string; permissions_json: string }>`SELECT slug, permissions_json FROM roles`.execute(db.kysely)).rows;
      const permissionsOf = (slug: string) => JSON.parse(roles.find((r) => r.slug === slug)?.permissions_json ?? '[]') as string[];
      expect(permissionsOf('waiter')).toEqual(['pos.access', 'pos.hold', 'shifts.operate']);
      expect(permissionsOf('kitchen')).toEqual(['production.manage']);
      expect(permissionsOf('cashier')).toContain('shifts.operate');
      expect(permissionsOf('manager')).toEqual(expect.arrayContaining(['shifts.operate', 'shifts.manage']));
      expect(permissionsOf('accountant')).not.toContain('shifts.operate');
      expect((await sql`SELECT shift_id FROM vouchers`.execute(db.kysely)).rows).toEqual([{ shift_id: null }]);

      // The database itself refuses a second open shift.
      await sql`INSERT INTO users (full_name, email, password_hash, role, role_id, is_active, created_at)
                VALUES ('u', 'u@example.com', 'x', 'admin', (SELECT id FROM roles WHERE slug = 'admin'), 1, NOW(3))`.execute(db.kysely);
      const open = (n: string) =>
        sql`INSERT INTO shifts (shift_number, business_date, opened_at, opened_by, opening_float)
            VALUES (${n}, '2026-12-16', NOW(3), (SELECT id FROM users LIMIT 1), 0)`.execute(db.kysely);
      await open('SHF-2026-00001');
      await expect(open('SHF-2026-00002')).rejects.toThrow(/uq_shifts_open_slot/);
      await sql`UPDATE shifts SET status = 'closed' WHERE shift_number = 'SHF-2026-00001'`.execute(db.kysely);
      await open('SHF-2026-00002');

      expect(await migrateToLatest(db.kysely)).toEqual([]);
    } finally {
      await db.drop();
    }
  });
});
