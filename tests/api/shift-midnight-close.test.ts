import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { riyadhToday } from '../../shared/dates.ts';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The shift closed at midnight (owner, 2026-12-20, at the restaurant manager's
// request): a switch in the settings, off by default. On, a shift opened on an
// earlier Riyadh day takes no sale, credit note or cash voucher until it is
// counted and closed and a new one opened. The shift "from yesterday" is the
// open shift with its business_date moved one day back.
//   Yesterday's shift: float 100, one cash sale of 2 juices = 46 (before the switch).
//   After midnight, with the switch on: a withdrawal of 20, then the close:
//   expected cash = 100 + 46 − 20 = 126; counted 126 → no difference.
// The clock stays at 01:00 in Riyadh: with the switch off a shift goes on only
// until 12 noon (owner, 2026-12-23, shift-past-midnight.test.ts).

let t: TestApp;
let token: string;
let juice: number;
let oldShift: number;
let oldSale: number;

const api = (method: 'post' | 'get' | 'put', path: string, body?: Record<string, unknown>) => {
  const req = request(t.app)[method](path).set(bearer(token));
  return body ? req.send(body) : req;
};
const must = async (pending: PromiseLike<request.Response>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const sale = () => api('post', '/api/invoices', { items: [{ product_id: juice, qty: 2 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
const current = async () => (await must(api('get', '/api/v1/shifts/current'), 200)).body.data;
const count = async (table: string) => Number((await t.one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))?.n);
const setSwitch = (on: 0 | 1) => must(api('put', '/api/settings', { shift_midnight_close: on }), 200);

const yesterday = () => {
  const day = new Date(`${riyadhToday()}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-24T01:00:00+03:00'));
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app, { shift: false });
  // A save of the settings needs the restaurant's name and VAT number.
  await must(api('put', '/api/settings', { name_ar: 'مطعم الرحمة', vat_number: '300000000000003' }), 200);
  juice = (await must(api('post', '/api/products', { sku: 'JUICE', name_ar: 'عصير', kind: 'dish', sell_price: 23, cost_price: 8, tax_rate: 15 }), 201)).body.product.id;
  oldShift = (await must(api('post', '/api/v1/shifts', { opening_float: 100 }), 201)).body.data.id;
  oldSale = (await must(sale(), 201)).body.invoice.id;
  // Midnight has passed: the shift now belongs to yesterday.
  await t.run('UPDATE shifts SET business_date = ? WHERE id = ?', [yesterday(), oldShift]);
});
afterAll(async () => {
  vi.useRealTimers();
  await t.cleanup();
});

describe('with the switch off (the default)', () => {
  it('is off in a new database and in the settings answer', async () => {
    expect(await t.one('SELECT shift_midnight_close FROM organization_settings WHERE id = 1')).toEqual({ shift_midnight_close: 0 });
    const saved = await setSwitch(0);
    expect(saved.body.settings.shift_midnight_close).toBe(0);
  });

  it("keeps selling on yesterday's shift, as before, and it is not expired", async () => {
    const sold = await must(sale(), 201);
    expect(await t.one('SELECT shift_id FROM invoices WHERE id = ?', [sold.body.invoice.id])).toEqual({ shift_id: oldShift });
    expect(await current()).toMatchObject({ id: oldShift, expired: false });
    // Taken back at once, so the example's figures stay as written above.
    await must(api('post', `/api/invoices/${sold.body.invoice.id}/credit-note`), 201);
  });
});

describe('with the switch on', () => {
  it('is turned on by the settings, refuses anything but 0 or 1, and is logged', async () => {
    expect((await api('put', '/api/settings', { shift_midnight_close: 2 })).status).toBe(400);
    const saved = await setSwitch(1);
    expect(saved.body.settings.shift_midnight_close).toBe(1);
    const logged = await t.one<{ details: string }>("SELECT details FROM audit_logs WHERE action = 'settings.update' ORDER BY id DESC LIMIT 1");
    expect(JSON.parse(String(logged?.details))).toMatchObject({ changes: { shift_midnight_close: { from: 0, to: 1 } } });
  });

  it('shows the open shift as expired', async () => {
    expect(await current()).toMatchObject({ id: oldShift, expired: true });
  });

  it('refuses a sale and a credit note with SHIFT_EXPIRED naming the shift, and saves nothing', async () => {
    const invoices = await count('invoices');
    const refused = await sale();
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('SHIFT_EXPIRED');
    const v1 = await api('post', '/api/v1/invoices', { items: [{ product_id: juice, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 }).set(
      'Idempotency-Key',
      '6f1c2a9e-7b4d-4c1e-9a2b-1f0e9d8c7b6a'
    );
    expect(v1.status).toBe(409);
    expect(v1.body.error).toMatchObject({ code: 'SHIFT_EXPIRED', details: { shift_number: (await current()).shift_number } });
    const credit = await api('post', `/api/invoices/${oldSale}/credit-note`);
    expect(credit.status).toBe(409);
    expect(credit.body.code).toBe('SHIFT_EXPIRED');
    expect(await count('invoices')).toBe(invoices);
  });

  it("saves a cash voucher dated today in no drawer: it is not yesterday's money", async () => {
    const saved = await must(api('post', '/api/v1/vouchers', { party_name: 'غاز', amount: 30, voucher_type: 'payment', payment_channel: 'cash' }), 201);
    expect(await t.one('SELECT shift_id FROM vouchers WHERE id = ?', [saved.body.data.id])).toEqual({ shift_id: null });
  });

  it('still takes a withdrawal, refuses a second shift, and closes with every figure from before midnight', async () => {
    await must(api('post', `/api/v1/shifts/${oldShift}/cash-movements`, { kind: 'withdrawal', amount: 20, reason: 'إيداع في البنك' }), 201);
    const again = await api('post', '/api/v1/shifts', { opening_float: 50 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('SHIFT_ALREADY_OPEN');

    const closed = await must(api('post', `/api/v1/shifts/${oldShift}/close`, { counted_cash: 126 }), 200);
    expect(closed.body.data).toMatchObject({ status: 'closed', business_date: yesterday(), cash_difference: 0, expired: false });
    expect(closed.body.data.figures).toMatchObject({ sales_count: 2, returns_count: 1, cash_sales: 92, cash_returns: 46, withdrawals: 20, cash_payments: 0, expected_cash: 126 });
  });

  it("opens today's shift, which sells", async () => {
    const opened = await must(api('post', '/api/v1/shifts', { opening_float: 126 }), 201);
    expect(opened.body.data).toMatchObject({ business_date: riyadhToday(), expired: false });
    const sold = await must(sale(), 201);
    expect(await t.one('SELECT shift_id FROM invoices WHERE id = ?', [sold.body.invoice.id])).toEqual({ shift_id: opened.body.data.id });
  });

  it('lets yesterday\'s shift sell again once the switch is turned off', async () => {
    const shift = (await current()).id;
    await t.run('UPDATE shifts SET business_date = ? WHERE id = ?', [yesterday(), shift]);
    expect(await current()).toMatchObject({ id: shift, expired: true });
    await setSwitch(0);
    expect(await current()).toMatchObject({ id: shift, expired: false });
    await must(sale(), 201);
  });
});
