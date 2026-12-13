import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, createUserWithRole, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// Owner, 2026-12-12 (option 2a): a purchase invoice is voided whole, with a
// written reason, as a voucher is: kept and marked, its quantities taken back
// out of stock ('purchase_void'), counted in no report, and paid no more.

interface Line {
  product_id: number;
  qty: number;
  unit_cost: number;
  tax_rate?: number;
}

describe('voiding a purchase invoice', () => {
  let t: TestApp;
  let admin: string;
  let cashier: string;
  let supplierId: number;
  let skuCount = 0;

  const product = async () => {
    skuCount += 1;
    const res = await request(t.app)
      .post('/api/products')
      .set(bearer(admin))
      .send({ sku: `VOID-${skuCount}`, name_ar: 'مادة', sell_price: 5, tax_rate: 15, cost_price: 3 });
    return res.body.product.id as number;
  };
  const buy = async (lines: Line[], paymentStatus = 'paid') => {
    const res = await request(t.app)
      .post('/api/purchases')
      .set(bearer(admin))
      .send({ supplier_id: supplierId, payment_status: paymentStatus, items: lines.map((l) => ({ tax_rate: 15, ...l })) });
    expect(res.status).toBe(201);
    return res.body.purchase as { id: number; purchase_number: string; grand_total: number; vat_total: number };
  };
  const voidIt = (id: number | string, reason: unknown = 'أُدخلت مرتين', token = admin) =>
    request(t.app).post(`/api/purchases/${id}/void`).set(bearer(token)).send({ reason });
  const stockOf = async (id: number) => (await t.one<{ stock_qty: number; cost_price: number }>('SELECT stock_qty, cost_price FROM products WHERE id = ?', [id]))!;
  const movementsOf = (reference: string) =>
    t.all<{ type: string; qty_delta: number; balance_after: number; product_id: number }>(
      'SELECT type, qty_delta, balance_after, product_id FROM stock_movements WHERE reference_no = ? ORDER BY id',
      [reference]
    );
  const lastAudit = async () => {
    const row = await t.one<{ action: string; entity_ref: string; details: unknown }>('SELECT action, entity_ref, details FROM audit_logs ORDER BY id DESC LIMIT 1');
    return { ...row, details: (typeof row?.details === 'string' ? JSON.parse(row.details) : row?.details) as Record<string, unknown> };
  };

  beforeAll(async () => {
    t = await createTestApp({ demoData: false });
    admin = await registerFirstAdmin(t.app);
    cashier = (await createUserWithRole(t.app, admin, 'cashier', 'cashier-void@test.local')).token;
    supplierId = (await request(t.app).post('/api/suppliers').set(bearer(admin)).send({ name_ar: 'مورد الإلغاء' })).body.supplierId;
  });
  afterAll(() => t.cleanup());

  it('takes the quantities back out, keeps the invoice marked void with why, who and when, and logs it', async () => {
    const id = await product();
    const po = await buy([{ product_id: id, qty: 10, unit_cost: 4 }]);
    expect(await stockOf(id)).toEqual({ stock_qty: 10, cost_price: 4 });

    const res = await voidIt(po.id, '  فاتورة مكررة  ');
    expect(res.status).toBe(200);
    const voided = (res.body.purchases as Array<Record<string, unknown>>).find((p) => p.id === po.id);
    expect(voided).toMatchObject({ status: 'void', void_reason: 'فاتورة مكررة', voided_by: expect.any(Number), voided_by_name: expect.any(String) });
    expect(voided?.voided_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect((res.body.products as Array<{ id: number; stock_qty: number }>).find((p) => p.id === id)?.stock_qty).toBe(0);

    // The receipt and its reversal, both kept; no other purchase, so the cost stays.
    expect(await movementsOf(po.purchase_number)).toEqual([
      { type: 'purchase', qty_delta: 10, balance_after: 10, product_id: id },
      { type: 'purchase_void', qty_delta: -10, balance_after: 0, product_id: id },
    ]);
    expect(await stockOf(id)).toEqual({ stock_qty: 0, cost_price: 4 });
    expect(await t.one('SELECT COUNT(*) AS n FROM purchase_items WHERE purchase_id = ?', [po.id])).toEqual({ n: 1 });

    const audit = await lastAudit();
    expect(audit).toMatchObject({ action: 'purchase.void', entity_ref: po.purchase_number });
    expect(audit.details).toEqual({ reason: 'فاتورة مكررة', supplier_name: 'مورد الإلغاء', grand_total: 46, paid_amount: 46, lines: 1 });
  });

  it('takes the voided purchase out of the moving average cost (owner, 2026-12-13, decision 1a)', async () => {
    // The latest purchase voided: 5 @ 4 then 5 @ 6 average 5; without the
    // second, (10 × 5 − 5 × 6) / 5 = 4.
    const latest = await product();
    await buy([{ product_id: latest, qty: 5, unit_cost: 4 }]);
    const second = await buy([{ product_id: latest, qty: 5, unit_cost: 6 }]);
    expect(await stockOf(latest)).toEqual({ stock_qty: 10, cost_price: 5 });
    expect((await voidIt(second.id)).status).toBe(200);
    expect(await stockOf(latest)).toEqual({ stock_qty: 5, cost_price: 4 });
    expect((await lastAudit()).details.costs_restored).toEqual([{ product_id: latest, from: 5, to: 4 }]);

    // An older purchase voided: its share leaves as well, (10 × 5 − 5 × 4) / 5 = 6.
    const older = await product();
    const first = await buy([{ product_id: older, qty: 5, unit_cost: 4 }]);
    await buy([{ product_id: older, qty: 5, unit_cost: 6 }]);
    expect((await voidIt(first.id)).status).toBe(200);
    expect(await stockOf(older)).toEqual({ stock_qty: 5, cost_price: 6 });
    expect((await lastAudit()).details.costs_restored).toEqual([{ product_id: older, from: 5, to: 6 }]);

    // The cost changed by hand since: the value held is the hand cost's,
    // (10 × 7 − 5 × 6) / 5 = 8.
    const edited = await product();
    await buy([{ product_id: edited, qty: 5, unit_cost: 4 }]);
    const last = await buy([{ product_id: edited, qty: 5, unit_cost: 6 }]);
    expect((await request(t.app).patch(`/api/v1/products/${edited}`).set(bearer(admin)).send({ cost_price: 7 })).status).toBe(200);
    expect((await voidIt(last.id)).status).toBe(200);
    expect(await stockOf(edited)).toEqual({ stock_qty: 5, cost_price: 8 });

    // Nothing of value would be left (10 × 1 − 5 × 6 < 0): the cost stays.
    const lowered = await product();
    await buy([{ product_id: lowered, qty: 5, unit_cost: 4 }]);
    const dear = await buy([{ product_id: lowered, qty: 5, unit_cost: 6 }]);
    expect((await request(t.app).patch(`/api/v1/products/${lowered}`).set(bearer(admin)).send({ cost_price: 1 })).status).toBe(200);
    expect((await voidIt(dear.id)).status).toBe(200);
    expect(await stockOf(lowered)).toEqual({ stock_qty: 5, cost_price: 1 });
    expect((await lastAudit()).details).not.toHaveProperty('costs_restored');

    // Three purchases, 5 @ 4, 5 @ 5, 5 @ 6: average 5. The middle one voided,
    // (15 × 5 − 5 × 5) / 10 = 5; then the newest, (10 × 5 − 5 × 6) / 5 = 4.
    const skipped = await product();
    await buy([{ product_id: skipped, qty: 5, unit_cost: 4 }]);
    const middle = await buy([{ product_id: skipped, qty: 5, unit_cost: 5 }]);
    const newest = await buy([{ product_id: skipped, qty: 5, unit_cost: 6 }]);
    expect(await stockOf(skipped)).toEqual({ stock_qty: 15, cost_price: 5 });
    expect((await voidIt(middle.id)).status).toBe(200);
    expect(await stockOf(skipped)).toEqual({ stock_qty: 10, cost_price: 5 });
    expect((await voidIt(newest.id)).status).toBe(200);
    expect(await stockOf(skipped)).toEqual({ stock_qty: 5, cost_price: 4 });
  });

  it('takes out every line, a product listed twice included', async () => {
    const a = await product();
    const b = await product();
    const po = await buy([
      { product_id: a, qty: 2, unit_cost: 4 },
      { product_id: b, qty: 3, unit_cost: 5, tax_rate: 0 },
      { product_id: a, qty: 4, unit_cost: 4 },
    ]);
    expect((await voidIt(po.id)).status).toBe(200);
    expect((await stockOf(a)).stock_qty).toBe(0);
    expect((await stockOf(b)).stock_qty).toBe(0);
    expect((await movementsOf(po.purchase_number)).filter((m) => m.type === 'purchase_void').map((m) => [m.product_id, m.qty_delta, m.balance_after])).toEqual([
      [a, -2, 4],
      [b, -3, 0],
      [a, -4, 0],
    ]);
  });

  it('refuses a void the stock no longer holds, and changes nothing', async () => {
    const id = await product();
    const po = await buy([{ product_id: id, qty: 10, unit_cost: 4 }]);
    const used = await request(t.app).post('/api/inventory/movement').set(bearer(admin)).send({ product_id: id, type: 'adjustment', qty: -8, notes: 'هالك' });
    expect(used.status).toBe(200);
    const auditsBefore = await t.one('SELECT COUNT(*) AS n FROM audit_logs');

    const res = await voidIt(po.id);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'INSUFFICIENT_STOCK', sku: `VOID-${skuCount}`, available: 2, needed: 10 });
    expect(await t.one('SELECT status, void_reason, voided_at, voided_by FROM purchases WHERE id = ?', [po.id])).toEqual({ status: 'active', void_reason: '', voided_at: null, voided_by: null });
    expect(await stockOf(id)).toEqual({ stock_qty: 2, cost_price: 4 });
    expect((await movementsOf(po.purchase_number)).map((m) => m.type)).toEqual(['purchase']);
    expect(await t.one('SELECT COUNT(*) AS n FROM audit_logs')).toEqual(auditsBefore);
  });

  it('checks the id, the reason, the invoice, and that it is not void already', async () => {
    const po = await buy([{ product_id: await product(), qty: 1, unit_cost: 4 }]);
    expect((await voidIt(0)).body).toMatchObject({ code: 'INVALID_ID' });
    expect((await voidIt('abc')).status).toBe(400);
    for (const reason of ['', '  ', 'اب', 'x'.repeat(301), null, 12]) {
      const res = await voidIt(po.id, reason);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'VOID_REASON_REQUIRED', field: 'reason' });
    }
    expect((await request(t.app).post(`/api/purchases/${po.id}/void`).set(bearer(admin)).send({})).body).toMatchObject({ code: 'VOID_REASON_REQUIRED' });
    expect((await voidIt(999999)).status).toBe(404);
    expect((await voidIt(999999)).body).toMatchObject({ code: 'PURCHASE_NOT_FOUND' });

    // The longest reason allowed is kept whole.
    const longest = 'س'.repeat(300);
    expect((await voidIt(po.id, longest)).status).toBe(200);
    expect(await t.one('SELECT void_reason FROM purchases WHERE id = ?', [po.id])).toEqual({ void_reason: longest });
    const again = await voidIt(po.id);
    expect(again.status).toBe(409);
    expect(again.body).toMatchObject({ code: 'PURCHASE_VOID' });
  });

  it('takes no payment once void: what was paid counts as refunded', async () => {
    const po = await buy([{ product_id: await product(), qty: 2, unit_cost: 10 }], 'credit');
    expect((await voidIt(po.id)).status).toBe(200);
    const pay = await request(t.app).post(`/api/purchases/${po.id}/pay`).set(bearer(admin)).send({ amount: 5 });
    expect(pay.status).toBe(409);
    expect(pay.body).toMatchObject({ code: 'PURCHASE_VOID' });
    expect(await t.one('SELECT paid_amount, payment_status FROM purchases WHERE id = ?', [po.id])).toEqual({ paid_amount: 0, payment_status: 'credit' });
  });

  it('needs purchases.manage', async () => {
    const po = await buy([{ product_id: await product(), qty: 1, unit_cost: 4 }]);
    expect((await voidIt(po.id, 'سبب كافٍ', cashier)).status).toBe(403);
    expect((await request(t.app).post(`/api/v1/purchases/${po.id}/void`).set(bearer(cashier)).send({ reason: 'سبب كافٍ' })).status).toBe(403);
  });

  it('answers the void purchase with its lines on API v1', async () => {
    const po = await buy([{ product_id: await product(), qty: 3, unit_cost: 4 }]);
    const res = await request(t.app).post(`/api/v1/purchases/${po.id}/void`).set(bearer(admin)).send({ reason: 'مورد خاطئ' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: po.id, status: 'void', void_reason: 'مورد خاطئ' });
    expect(res.body.data.items).toHaveLength(1);
    expect((await request(t.app).get(`/api/v1/purchases/${po.id}`).set(bearer(admin))).body.data.status).toBe('void');
  });

  it('leaves a void purchase out of every report and statement', async () => {
    const get = async (path: string) => {
      const res = await request(t.app).get(`/api/v1/reports/${path}`).set(bearer(admin));
      expect(res.status).toBe(200);
      return res.body.data;
    };
    const figures = async () => {
      const summary = await get('sales-summary');
      const purchases = await get('purchases');
      const bySupplier = await get('purchases-by-supplier');
      const payables = await get('supplier-payables');
      const trial = await get('trial-balance');
      return {
        summary: summary.purchases as { count: number; total: number; vat: number; unpaid: number },
        purchases: purchases.totals as { count: number; total: number; vat: number; due: number },
        numbers: (purchases.rows as Array<{ purchase_number: string }>).map((r) => r.purchase_number),
        bySupplier: bySupplier.totals as { total: number; due: number },
        payables: payables.totals as { invoices: number; total: number; due: number },
        inputVat: (trial.accounts as Array<{ code: string; debit: number }>).find((a) => a.code === '1201')?.debit ?? 0,
      };
    };

    const po = await buy([{ product_id: await product(), qty: 4, unit_cost: 25 }], 'credit'); // 100 + VAT 15 = 115, all owed
    const before = await figures();
    expect(before.numbers).toContain(po.purchase_number);
    expect((await voidIt(po.id)).status).toBe(200);
    const after = await figures();

    const less = (a: number, b: number) => Math.round((a - b) * 100) / 100;
    expect(after.numbers).not.toContain(po.purchase_number);
    expect(after.summary.count).toBe(before.summary.count - 1);
    expect(less(before.summary.total, after.summary.total)).toBe(115);
    expect(less(before.summary.vat, after.summary.vat)).toBe(15);
    expect(less(before.summary.unpaid, after.summary.unpaid)).toBe(115);
    expect(after.purchases.count).toBe(before.purchases.count - 1);
    expect(less(before.purchases.due, after.purchases.due)).toBe(115);
    expect(less(before.bySupplier.total, after.bySupplier.total)).toBe(115);
    expect(less(before.payables.due, after.payables.due)).toBe(115);
    expect(after.payables.invoices).toBe(before.payables.invoices - 1);
    expect(less(before.inputVat, after.inputVat)).toBe(15);
  });
});
