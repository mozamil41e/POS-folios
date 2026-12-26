import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { ADMIN, bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// A shift goes on past midnight and everything in it counts on the day it was
// opened (owner, 2026-12-23), so the day's reports add up to the shift. The
// clock is set (Riyadh is UTC+3); sell prices include VAT.
//   23 December, 16:00: shift opened with a float of 100.
//     23:30  cash sale    20 × 50 = 1000
//   24 December, after midnight, the same shift:
//     00:30  cash sale     4 × 50 =  200
//     00:40  card sale     1 × 50 =   50
//     00:45  credit note of the card sale: 50 by card
//     00:50  cash payment voucher dated the 24th: 30 ┐ both in the drawer,
//     00:55  cash payment voucher dated the 23rd: 20 ┘ both dated the 23rd
//     00:56  cash payment voucher dated the 22nd: 500  in no drawer, dated the 22nd
//     00:57  bank payment voucher dated the 24th: 70   in no drawer, dated the 24th
//     01:00  close: 100 + 1200 − 30 − 20 = 1250 counted → no difference
//   24 December, 16:00: a new shift; one cash sale of 50 counts on the 24th.
//   The 23rd: sales 1250, returns 50, after returns 1200. The 24th: 50.
//   That shift is forgotten: it still sells at 11:59 on the 25th (a sale of 50,
//   the 24th's), and from 12:00 it must be closed first (option a).

const DAY = '2026-12-23';
const NEXT = '2026-12-24';
/** A Riyadh date and time as the clock's moment. */
const riyadh = (day: string, time: string) => new Date(`${day}T${time}:00+03:00`);
const at = (day: string, time: string) => vi.setSystemTime(riyadh(day, time));

let t: TestApp;
let token: string;
let dish: number;
let shift: number;
const made: Record<string, number> = {};

const api = (method: 'post' | 'get' | 'put', path: string, body?: Record<string, unknown>) => {
  const req = request(t.app)[method](path).set(bearer(token));
  return body ? req.send(body) : req;
};
const must = async (pending: PromiseLike<request.Response>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
/** A session ends 12 hours after its last use: the cashier signs in again. */
const signIn = async () => {
  token = (await must(request(t.app).post('/api/auth/login').send({ email: ADMIN.email, password: ADMIN.password }), 200)).body.token;
};
const sell = async (qty: number, payment_method: 'cash' | 'card' = 'cash'): Promise<number> =>
  (await must(api('post', '/api/invoices', { items: [{ product_id: dish, qty }], payment_method, invoice_subtype: '0200000', discount_total: 0 }), 201)).body.invoice.id;
const pay = async (amount: number, voucher_date: string, payment_channel = 'cash'): Promise<number> =>
  (await must(api('post', '/api/v1/vouchers', { party_name: 'مصروف', amount, voucher_type: 'payment', payment_channel, voucher_date }), 201)).body.data.id;
const invoice = (id: number) => t.one('SELECT business_date, shift_id FROM invoices WHERE id = ?', [id]);
const voucher = (id: number) => t.one('SELECT voucher_date, shift_id FROM vouchers WHERE id = ?', [id]);
const summary = async (day: string) => (await must(api('get', `/api/v1/reports/sales-summary?from=${day}&to=${day}`), 200)).body.data;

beforeAll(async () => {
  // Only the clock: timers stay real, as the database driver needs them.
  vi.useFakeTimers({ toFake: ['Date'] });
  at(DAY, '15:00');
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app, { shift: false });
  dish = (await must(api('post', '/api/products', { sku: 'DISH', name_ar: 'طبق', kind: 'dish', sell_price: 50, cost_price: 20, tax_rate: 15 }), 201)).body.product.id;
  at(DAY, '16:00');
  shift = (await must(api('post', '/api/v1/shifts', { opening_float: 100 }), 201)).body.data.id;
  at(DAY, '23:30');
  made.before = await sell(20);
});
afterAll(async () => {
  vi.useRealTimers();
  await t.cleanup();
});

describe('after midnight, in the shift opened the day before', () => {
  it("counts sales and returns on the shift's day, and keeps the real time of issue", async () => {
    at(NEXT, '00:30');
    made.after = await sell(4);
    at(NEXT, '00:40');
    made.card = await sell(1, 'card');
    at(NEXT, '00:45');
    made.credit = (await must(api('post', `/api/v1/invoices/${made.card}/credit-note`), 201)).body.data.id;

    for (const id of [made.before, made.after, made.card, made.credit]) {
      expect(await invoice(id)).toEqual({ business_date: DAY, shift_id: shift });
    }
    const read = await must(api('get', `/api/v1/invoices/${made.after}`), 200);
    expect(read.body.data.created_at).toBe(riyadh(NEXT, '00:30').toISOString());
  });

  it("puts a cash voucher of either day in the drawer on the shift's day; an older or a bank one stays as typed", async () => {
    at(NEXT, '00:50');
    expect(await voucher(await pay(30, NEXT))).toEqual({ voucher_date: DAY, shift_id: shift });
    at(NEXT, '00:55');
    expect(await voucher(await pay(20, DAY))).toEqual({ voucher_date: DAY, shift_id: shift });
    expect(await voucher(await pay(500, '2026-12-22'))).toEqual({ voucher_date: '2026-12-22', shift_id: null });
    expect(await voucher(await pay(70, NEXT, 'bank'))).toEqual({ voucher_date: NEXT, shift_id: null });
  });

  it('closes with nothing missing', async () => {
    at(NEXT, '01:00');
    const closed = await must(api('post', `/api/v1/shifts/${shift}/close`, { counted_cash: 1250, card_terminal_total: 0 }), 200);
    expect(closed.body.data).toMatchObject({ business_date: DAY, cash_difference: 0, card_difference: 0 });
    expect(closed.body.data.figures).toMatchObject({ sales_count: 3, returns_count: 1, sales_total: 1250, returns_total: 50, cash_sales: 1200, cash_payments: 50, expected_cash: 1250 });
  });
});

describe('the next shift', () => {
  it('counts on its own day', async () => {
    at(NEXT, '16:00');
    await signIn();
    const next = (await must(api('post', '/api/v1/shifts', { opening_float: 100 }), 201)).body.data;
    expect(next.business_date).toBe(NEXT);
    expect(await invoice(await sell(1))).toEqual({ business_date: NEXT, shift_id: next.id });
  });
});

describe("the day's reports", () => {
  it('add up to the shift that was opened on it', async () => {
    const first = await summary(DAY);
    const second = await summary(NEXT);
    const kept = await t.one('SELECT sales_total, returns_total FROM shifts WHERE id = ?', [shift]);
    expect(kept).toEqual({ sales_total: 1250, returns_total: 50 });
    expect(first).toMatchObject({ sales: { count: 3, total: 1250 }, returns: { count: 1, total: 50 } });
    expect(second).toMatchObject({ sales: { count: 1, total: 50 }, returns: { count: 0, total: 0 } });
  });

  it('list the documents after midnight in the ledger of the shift day', async () => {
    const ledger = await must(api('get', `/api/v1/invoices?from=${DAY}&to=${DAY}`), 200);
    expect(ledger.body.data.map((i: { id: number }) => i.id)).toEqual([made.credit, made.card, made.after, made.before]);
  });
});

describe('a shift forgotten until noon', () => {
  it('sells until 11:59 on its own day', async () => {
    at('2026-12-25', '03:00');
    expect((await must(api('get', '/api/v1/shifts/current'), 200)).body.data.expired).toBe(false);
    at('2026-12-25', '11:59');
    made.late = await sell(1);
    expect(await invoice(made.late)).toMatchObject({ business_date: NEXT });
  });

  it('refuses sales and credit notes from 12:00, and leaves a cash voucher out of it', async () => {
    at('2026-12-25', '12:00');
    const open = (await must(api('get', '/api/v1/shifts/current'), 200)).body.data;
    expect(open.expired).toBe(true);
    const refused = await api('post', '/api/invoices', { items: [{ product_id: dish, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SHIFT_EXPIRED');
    const credit = await api('post', `/api/v1/invoices/${made.late}/credit-note`);
    expect(credit.status).toBe(409);
    expect(credit.body.error).toMatchObject({ code: 'SHIFT_EXPIRED', details: { shift_number: open.shift_number } });
    expect(await voucher(await pay(10, '2026-12-25'))).toEqual({ voucher_date: '2026-12-25', shift_id: null });
  });

  it('is closed with what was in it, and a new shift sells on the new day', async () => {
    const open = (await must(api('get', '/api/v1/shifts/current'), 200)).body.data;
    const closed = await must(api('post', `/api/v1/shifts/${open.id}/close`, { counted_cash: 200 }), 200);
    expect(closed.body.data).toMatchObject({ business_date: NEXT, cash_difference: 0, expired: false });
    await must(api('post', '/api/v1/shifts', { opening_float: 0 }), 201);
    expect(await invoice(await sell(1))).toMatchObject({ business_date: '2026-12-25' });
  });
});

describe('with the midnight close on', () => {
  it('still stops the sale after midnight, and leaves a cash voucher out of the ended shift as typed', async () => {
    await must(api('put', '/api/settings', { name_ar: 'مطعم الرحمة', vat_number: '300000000000003', shift_midnight_close: 1 }), 200);
    at('2026-12-26', '00:05');
    await signIn();
    const refused = await api('post', '/api/invoices', { items: [{ product_id: dish, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SHIFT_EXPIRED');
    expect(await voucher(await pay(10, '2026-12-26'))).toEqual({ voucher_date: '2026-12-26', shift_id: null });
  });
});
