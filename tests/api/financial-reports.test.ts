import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// The reports screen's financial statements, computed by the server with the
// rules they always had (R6.1e, 2026-12-05). Hand-calculated.
//
// Prices include VAT. Shawarma (dish) 23.00 = 20.00 + 3.00, cost 9. Juice 11.50 = 10.00 + 1.50, cost 4, opening stock 100.
//   D0 (before the period): 1 shawarma, cash; a 999.00 bank receipt voucher.
//   D1: 101 shawarmas, cash: 2,323.00 (2,020.00 + 303.00), cost 909;
//       2 juices by card: 23.00 (20.00 + 3.00), cost 8;
//       10 juices bought at 4.00 + 15%: 46.00 (40.00 + 6.00), paid; a 100.00 cash receipt voucher.
//   D2: 1 shawarma + 2 juices, 6.00 off, split 15 cash / 25 card: 40.00 (34.78 + 5.22), cost 17;
//       the credit note of one D1 shawarma, cash: 23.00 (20.00 + 3.00), cost 9;
//       5 juices bought on credit: 23.00 (20.00 + 3.00);
//       vouchers: 50.00 cash payment, 200.00 bank payment, 30.00 cash payment voided.
//
// Over D1–D2: sales 2,074.78 + VAT 311.22, returns 20.00 + 3.00; cost 934 − 9 = 925;
// purchases 60.00 + VAT 9.00 = 69.00, 46.00 paid; receipts 100.00; payments 250.00.
// Cash 2,338 − 23 + 100 − 50 = 2,365.00; bank 48 − 200 − 46 = −198.00 (suppliers paid from the bank).
// Stock: juice 100 − 4 + 15 = 111 at 4.00 = 444.00.
const D0 = '2026-11-19';
const D1 = '2026-11-20';
const D2 = '2026-11-21';
const PERIOD = `?from=${D1}&to=${D2}`;

let t: TestApp;
let token: string;
const ids: Record<string, number> = {};

const post = (path: string, body: Record<string, unknown>) => request(t.app).post(path).set(bearer(token)).send(body);
const must = async (pending: PromiseLike<{ status: number; body: unknown }>, status: number) => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};
const sell = async (items: Array<[string, number]>, extra: Record<string, unknown> = {}) =>
  ((
    await must(
      post('/api/invoices', { items: items.map(([p, qty]) => ({ product_id: ids[p], qty })), payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0, ...extra }),
      201
    )
  ).body as { invoice: { id: number } }).invoice;
const buy = (qty: number, payment: Record<string, unknown>) =>
  must(post('/api/purchases', { supplier_id: ids.supplier, supplier_invoice_no: '', notes: '', items: [{ product_id: ids.juice, qty, unit_cost: 4, tax_rate: 15 }], ...payment }), 201);
const voucher = (body: Record<string, unknown>) => must(post('/api/vouchers', { party_name: 'جهة', category: 'عام', notes: '', ...body }), 201);
/** Everything dated today (the server's Riyadh day) moves to `day`. */
const dateToday = async (day: string) => {
  await t.run('UPDATE invoices SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);
  await t.run('UPDATE purchases SET business_date = ? WHERE business_date NOT IN (?, ?, ?)', [day, D0, D1, D2]);
};
const report = async (name: string, query = PERIOD, as = token) => {
  const res = await request(t.app).get(`/api/v1/reports/${name}${query}`).set(bearer(as));
  if (res.status !== 200) throw new Error(`${name} answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body.data;
};

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  token = await registerFirstAdmin(t.app);
  const product = async (key: string, body: Record<string, unknown>) => {
    ids[key] = ((await must(post('/api/products', { tax_rate: 15, ...body }), 201)).body as { product: { id: number } }).product.id;
  };
  await product('shawarma', { sku: 'SHAW', name_ar: 'شاورما', kind: 'dish', sell_price: 23, cost_price: 9 });
  await product('juice', { sku: 'JUICE', name_ar: 'عصير', sell_price: 11.5, cost_price: 4, stock_qty: 100 });
  ids.supplier = ((await must(post('/api/suppliers', { name_ar: 'مورد العصير' }), 201)).body as { supplierId: number }).supplierId;

  await sell([['shawarma', 1]]);
  await voucher({ voucher_type: 'receipt', payment_channel: 'bank', amount: 999, voucher_date: D0 });
  await dateToday(D0);

  const first = await sell([['shawarma', 1]]);
  for (let i = 1; i < 101; i++) await sell([['shawarma', 1]]);
  await sell([['juice', 2]], { payment_method: 'card' });
  await buy(10, { payment_status: 'paid' });
  await voucher({ voucher_type: 'receipt', payment_channel: 'cash', amount: 100, voucher_date: D1 });
  await dateToday(D1);

  await sell([['shawarma', 1], ['juice', 2]], { payment_method: 'split', cash_amount: 15, discount_total: 6 });
  await must(post(`/api/invoices/${first.id}/credit-note`, {}), 201);
  await buy(5, { payment_status: 'credit' });
  await voucher({ voucher_type: 'payment', payment_channel: 'cash', amount: 50, voucher_date: D2 });
  await voucher({ voucher_type: 'payment', payment_channel: 'bank', amount: 200, voucher_date: D2 });
  await voucher({ voucher_type: 'payment', payment_channel: 'cash', amount: 30, voucher_date: D2 });
  const voided = (await t.one('SELECT id FROM vouchers WHERE amount = 30')) as { id: number };
  await must(post(`/api/vouchers/${voided.id}/void`, { reason: 'خطأ في المبلغ' }), 200);
  await dateToday(D2);
}, 120_000);
afterAll(() => t.cleanup());

describe('the trial balance', () => {
  it('moves each account as the screen always did, and balances', async () => {
    const data = await report('trial-balance');
    const account = (code: string, debit: number, credit: number, debitBalance: number, creditBalance: number) => ({
      code,
      debit,
      credit,
      debit_balance: debitBalance,
      credit_balance: creditBalance,
    });
    expect(data.accounts).toEqual([
      account('1101', 2438, 73, 2365, 0), // cash: sales and receipts in; refunds and payments out
      account('1102', 48, 246, 0, 198), // bank: card in; bank payments and every supplier payment out
      account('1201', 9, 0, 9, 0),
      account('2101', 46, 69, 0, 23),
      account('2201', 3, 311.22, 0, 308.22),
      account('4101', 0, 2074.78, 0, 2074.78),
      account('4102', 20, 0, 20, 0),
      account('4201', 0, 100, 0, 100),
      account('5101', 60, 0, 60, 0),
      account('5201', 250, 0, 250, 0),
    ]);
    expect(data.totals).toEqual({ debit: 2874, credit: 2874, debit_balance: 2704, credit_balance: 2704 });
  });
});

describe('the financial position', () => {
  it('sets cash, bank, stock and input VAT against suppliers, output VAT and the overdrawn bank', async () => {
    const data = await report('financial-position');
    expect(data.items).toEqual([
      { code: 'cash', amount: 2365, share: 83.9 },
      { code: 'bank', amount: -198, share: 0 },
      { code: 'inventory', amount: 444, share: 15.8 },
      { code: 'input_vat', amount: 9, share: 0.3 },
      { code: 'payables', amount: -23, share: 4.3 },
      { code: 'output_vat', amount: -308.22, share: 58.2 },
    ]);
    // Assets 2,365 + 444 + 9 = 2,818; liabilities 23 + 308.22 + the bank's 198 = 529.22.
    expect(data.totals).toEqual({ current_assets: 2818, liabilities: 529.22, net_position: 2288.78, current_ratio: 5.32 });
  });
});

describe('the net profit', () => {
  it('takes returns, the cost when sold and the vouchers from the sales', async () => {
    expect(await report('net-profit')).toEqual({
      gross_sales: 2074.78,
      returns: 20,
      net_sales: 2054.78,
      cost: 925,
      gross_profit: 1129.78,
      receipts: 100,
      payments: 250,
      net_profit: 979.78,
    });
  });
});

describe('the balance sheet', () => {
  it('covers every document to date, whatever the period, and balances by its equity', async () => {
    // D0 adds a cash sale (20 + 3, cost 9) and the 999.00 bank receipt:
    // cash 2,388, bank 801; net profit 2,074.78 − 934 + 1,099 − 250 = 1,989.78.
    const data = await report('balance-sheet', PERIOD);
    expect(data.rows).toEqual([
      { code: 'cash', section: 'assets', amount: 2388 },
      { code: 'bank', section: 'assets', amount: 801 },
      { code: 'inventory', section: 'assets', amount: 444 },
      { code: 'input_vat', section: 'assets', amount: 9 },
      { code: 'payables', section: 'liabilities', amount: 23 },
      { code: 'output_vat', section: 'liabilities', amount: 311.22 },
      { code: 'capital', section: 'equity', amount: 1318 },
      { code: 'net_profit', section: 'equity', amount: 1989.78 },
    ]);
    expect(data.totals).toEqual({ assets: 3642, liabilities: 334.22, equity: 3307.78 });
    expect(await report('balance-sheet', '')).toEqual(data);
  });
});

describe('the cash drawer', () => {
  it('lists every cash movement, the latest first, with the running balance over the period', async () => {
    const data = await report('cash-drawer');
    // 101 cash sales, the split's cash, the receipt, the refund and the cash payment (the void one left out).
    expect(data.row_count).toBe(105);
    expect(data.rows).toHaveLength(105);
    expect(data.totals).toEqual({ inflow: 2438, outflow: 73, balance: 2365 });
    expect(data.rows[0].balance).toBe(2365);
    expect(data.rows[104]).toMatchObject({ kind: 'sale', inflow: 23, outflow: 0, balance: 23 });
    expect(data.rows.filter((r: { kind: string }) => r.kind === 'return')).toEqual([
      { kind: 'return', id: expect.any(Number), at: expect.any(String), reference: expect.stringMatching(/^CN-/), party: expect.any(String), inflow: 0, outflow: 23, balance: expect.any(Number) },
    ]);
    expect(data.rows.filter((r: { kind: string }) => r.kind === 'payment').map((r: { outflow: number }) => r.outflow)).toEqual([50]);
    expect(data.rows.find((r: { kind: string }) => r.kind === 'receipt')).toMatchObject({ inflow: 100, outflow: 0 });
  });
});

describe('who may read them', () => {
  it('refuses the statements that show costs to a user who may not see them', async () => {
    const { financialReports } = await import('../../server/src/modules/reports/financial-reports.ts');
    const period = { from: D1, to: D2 };
    for (const name of ['financial-position', 'balance-sheet', 'net-profit'] as const) {
      await expect(financialReports[name](period, false)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
    }
    expect((await financialReports['trial-balance'](period, false)).totals.debit).toBe(2874);
  });
});
