import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  SEED,
  bearer,
  createTestApp,
  createUserWithRole,
  getBootstrap,
  registerFirstAdmin,
  stockOf,
  type TestApp,
} from '../helpers/app.ts';

type Line = { product_id: number; qty: number; unit_price?: number };

const cashSale = (items: Line[], extra: Record<string, unknown> = {}) => ({
  items,
  invoice_subtype: '0200000',
  payment_method: 'cash',
  cash_amount: 0,
  discount_total: 0,
  customer_id: null,
  ...extra,
});

describe('POST /api/invoices — checkout (characterization)', () => {
  let t: TestApp;
  let adminToken: string;
  let cashierToken: string;

  const sell = (token: string, body: unknown) =>
    request(t.app).post('/api/invoices').set(bearer(token)).send(body as object);

  beforeAll(async () => {
    t = await createTestApp();
    adminToken = await registerFirstAdmin(t.app);
    ({ token: cashierToken } = await createUserWithRole(t.app, adminToken, 'cashier', 'cashier@test.local'));
  });
  afterAll(() => t.cleanup());

  it('prices a cash sale from the database (ignoring client prices) and deducts stock', async () => {
    const res = await sell(adminToken, cashSale([{ product_id: SEED.milk.id, qty: 2, unit_price: 0.01 }]));
    expect(res.status).toBe(201);

    const inv = res.body.invoice;
    // Three invoices are seeded (ICV 1-3), so the first sale is number 4.
    expect(inv.invoice_number).toMatch(/^INV-\d{4}-00004$/);
    expect(inv.invoice_type_code).toBe('388');
    expect(inv.payment_method).toBe('cash');
    expect(inv.items).toHaveLength(1);
    expect(inv.items[0].unit_price).toBe(SEED.milk.price);
    // The price includes VAT (D5, owner 2026-11-30): 2 × 11.74 = 23.48 is what the customer pays;
    // VAT 23.48 × 15 / 115 = 3.0626 → 3.06; net 23.48 − 3.06 = 20.42
    expect(inv.subtotal).toBe(20.42);
    expect(inv.vat_total).toBe(3.06);
    expect(inv.grand_total).toBe(23.48);
    expect(inv.cash_amount).toBe(23.48);
    expect(inv.items[0]).toMatchObject({ unit_price: 11.74, line_subtotal: 20.42, line_vat: 3.06, line_total: 23.48 });
    expect(inv.card_amount).toBe(0);
    for (const field of ['xml_content', 'invoice_hash', 'previous_hash', 'qr_tlv_base64', 'icv', 'zatca_status']) {
      expect(inv).not.toHaveProperty(field); // ZATCA removed (R1.4)
    }

    const milk = res.body.products.find((p: { id: number }) => p.id === SEED.milk.id);
    expect(milk.stock_qty).toBe(SEED.milk.stock - 2);
    expect(res.body.movements[0]).toMatchObject({
      product_id: SEED.milk.id,
      type: 'sale',
      qty_delta: -2,
      balance_after: SEED.milk.stock - 2,
      reference_no: inv.invoice_number,
    });
  });

  it('takes an invoice discount off what the customer pays and shrinks the VAT in proportion', async () => {
    const res = await sell(adminToken, cashSale([{ product_id: SEED.milk.id, qty: 2 }], { discount_total: 3.48 }));
    expect(res.status).toBe(201);
    const inv = res.body.invoice;
    // 23.48 − 3.48 = 20.00 to pay; VAT 3.06 × (20 / 23.48) = 2.6065 → 2.61; net 20.00 − 2.61 = 17.39
    expect(inv.grand_total).toBe(20);
    expect(inv.discount_total).toBe(3.48);
    expect(inv.vat_total).toBe(2.61);
    expect(inv.subtotal).toBe(17.39);
  });

  it('splits cash and card for a split payment', async () => {
    const res = await sell(
      adminToken,
      cashSale([{ product_id: SEED.water.id, qty: 1 }], { payment_method: 'split', cash_amount: 5 })
    );
    expect(res.status).toBe(201);
    const inv = res.body.invoice;
    expect(inv.payment_method).toBe('split');
    expect(inv.cash_amount).toBe(5);
    expect(inv.card_amount).toBe(Number((inv.grand_total - 5).toFixed(2)));
  });

  // Prices include VAT: the VAT inside 0.10 at 15% is 0.10 × 15 / 115 = 0.013 → 0.01, the net
  // the rest, and the customer pays exactly 0.10. (roundMoney's halala boundary: tests/shared/money.test.ts.)
  it('takes the VAT out of a tiny price, to the halala', async () => {
    const created = await request(t.app)
      .post('/api/products')
      .set(bearer(adminToken))
      .send({ sku: 'ROUND-010', name_ar: 'صنف التقريب', sell_price: 0.1, cost_price: 0.05, stock_qty: 5 });
    expect(created.status).toBe(201);
    const res = await sell(adminToken, cashSale([{ product_id: created.body.product.id, qty: 1 }]));
    expect(res.status).toBe(201);
    expect(res.body.invoice).toMatchObject({ subtotal: 0.09, vat_total: 0.01, grand_total: 0.1, cash_amount: 0.1 });
    expect(res.body.invoice.items[0]).toMatchObject({ line_subtotal: 0.09, line_vat: 0.01, line_total: 0.1 });
  });

  it('forbids a discount for a user without pos.discount', async () => {
    const res = await sell(cashierToken, cashSale([{ product_id: SEED.milk.id, qty: 1 }], { discount_total: 1 }));
    expect(res.status).toBe(403);
  });

  it('lets a cashier sell without a discount', async () => {
    const res = await sell(cashierToken, cashSale([{ product_id: SEED.water.id, qty: 1 }]));
    expect(res.status).toBe(201);
  });

  it('rolls back the whole sale when one line is out of stock', async () => {
    const before = await getBootstrap(t.app, adminToken);
    const milkBefore = before.products.find((p: { id: number }) => p.id === SEED.milk.id).stock_qty;

    const res = await sell(
      adminToken,
      cashSale([
        { product_id: SEED.milk.id, qty: 1 },
        { product_id: SEED.juiceOutOfStock.id, qty: 1 },
      ])
    );
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/^INSUFFICIENT_STOCK/);

    const after = await getBootstrap(t.app, adminToken);
    expect(after.products.find((p: { id: number }) => p.id === SEED.milk.id).stock_qty).toBe(milkBefore);
    expect(after.invoices).toHaveLength(before.invoices.length);
  });

  it('rejects an empty cart, a zero quantity and an unknown product', async () => {
    const empty = await sell(adminToken, cashSale([]));
    expect(empty.status).toBe(400);

    const zero = await sell(adminToken, cashSale([{ product_id: SEED.milk.id, qty: 0 }]));
    expect(zero.status).toBe(400);
    expect(zero.body.error).toBe('INVALID_QTY');

    const unknown = await sell(adminToken, cashSale([{ product_id: 9999, qty: 1 }]));
    expect(unknown.status).toBe(400);
    expect(unknown.body.error).toBe('PRODUCT_NOT_FOUND');
  });

  // SEC-09 fixed in R1.5: this route only issues sales invoices (388).
  it('rejects any other document type (credit / debit notes) without touching stock', async () => {
    const before = await stockOf(t.app, adminToken, SEED.water.id);
    for (const type of ['381', '383']) {
      const res = await sell(adminToken, cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_type_code: type }));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_DOCUMENT_TYPE');
    }
    expect(await stockOf(t.app, adminToken, SEED.water.id)).toBe(before);

    const explicit388 = await sell(adminToken, cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_type_code: '388' }));
    expect(explicit388.status).toBe(201);
  });

  // H2 fixed in R1.5 + D12: a tax invoice (B2B) needs a registered customer
  // with a valid 15-digit VAT number.
  it('rejects a B2B invoice without a customer', async () => {
    const before = await stockOf(t.app, adminToken, SEED.water.id);
    const res = await sell(
      adminToken,
      cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_subtype: '0100000', customer_id: null })
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CUSTOMER_REQUIRED');
    expect(await stockOf(t.app, adminToken, SEED.water.id)).toBe(before);
  });

  it('rejects a B2B invoice for a customer without a valid VAT number', async () => {
    // Since R1.10 the API refuses such a customer, so this simulates a record
    // saved earlier: the checkout guard (D12) still protects old data.
    const info = (await t.run(`INSERT INTO customers (name_ar, name_en, vat_number, cr_number, address_ar, phone, created_at)
         VALUES ('شركة بلا رقم ضريبي', '', '12345', '', '', '', ?)`, [new Date().toISOString()]));
    const res = await sell(
      adminToken,
      cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_subtype: '0100000', customer_id: info.insertId })
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('CUSTOMER_VAT_INVALID');
  });

  it('issues a B2B invoice for a registered customer with a valid VAT number', async () => {
    // Demo customer #1 has VAT 300000000000013 (server/src/db/seeds/demo.ts).
    const res = await sell(
      adminToken,
      cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_subtype: '0100000', customer_id: 1 })
    );
    expect(res.status).toBe(201);
    expect(res.body.invoice.invoice_subtype).toBe('0100000');
    expect(res.body.invoice.customer_vat).toBe('300000000000013');
  });

  it('rejects an unknown customer instead of silently using the cash customer', async () => {
    for (const subtype of ['0200000', '0100000']) {
      const res = await sell(
        adminToken,
        cashSale([{ product_id: SEED.water.id, qty: 1 }], { invoice_subtype: subtype, customer_id: 999_999 })
      );
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('CUSTOMER_NOT_FOUND');
    }
  });
});
