import { describe, expect, it } from 'vitest';
import { saleLineAmounts, saleTotals } from '../../shared/money.ts';
import { parseCheckoutHeader, parseHeldCart, parseSaleLine, paymentAmounts } from '../../shared/schemas/sales.ts';

// R2.4b: the sale rules shared by the server and the UI.
describe('paymentAmounts', () => {
  it('gives the whole total to cash or card', () => {
    expect(paymentAmounts('cash', 99, 50)).toEqual({ cash_amount: 50, card_amount: 0 });
    expect(paymentAmounts('card', 99, 50)).toEqual({ cash_amount: 0, card_amount: 50 });
  });

  it('needs a split to have both parts (owner decision a)', () => {
    expect(paymentAmounts('split', 20, 50)).toEqual({ cash_amount: 20, card_amount: 30 });
    expect(paymentAmounts('split', 0.004, 50)).toBeNull(); // rounds to 0
    expect([0, 50, 60].map((cash) => paymentAmounts('split', cash, 50))).toEqual([null, null, null]);
  });
});

// Prices include VAT and the discount comes off what the customer pays (owner, 2026-11-30).
// Every figure below is worked out by hand.
describe('saleTotals', () => {
  it('sells at the price as entered: 20.00 is 17.39 + 2.61 VAT', () => {
    expect(saleTotals([saleLineAmounts(20, 1, 15)], 0)).toEqual({ subtotal: 17.39, vat: 2.61, total: 20, discount: 0 });
  });

  it('takes the discount off the total and shrinks the VAT in proportion', () => {
    // 20.00 − 5.00 = 15.00; VAT 2.61 × 15/20 = 1.9575 → 1.96; net 15.00 − 1.96 = 13.04
    expect(saleTotals([saleLineAmounts(20, 1, 15)], 5)).toEqual({ subtotal: 13.04, vat: 1.96, total: 15, discount: 5 });
  });

  it('caps the discount at the total', () => {
    expect(saleTotals([saleLineAmounts(10, 1, 15)], 25)).toEqual({ subtotal: 0, vat: 0, total: 0, discount: 10 });
  });

  it('adds lines with different VAT rates', () => {
    // 3 × 20.00 = 60.00 (52.17 + 7.83) and 2 × 4.00 = 8.00 at 0%
    const totals = saleTotals([saleLineAmounts(20, 3, 15), saleLineAmounts(4, 2, 0)], 0);
    expect(totals).toEqual({ subtotal: 60.17, vat: 7.83, total: 68, discount: 0 });
  });
});

describe('parseCheckoutHeader', () => {
  it('defaults to a simplified cash sale and reads the cash part only for a split', () => {
    expect(parseCheckoutHeader({ items: [{}], cash_amount: 'x' })).toEqual({
      ok: true,
      value: { invoice_subtype: '0200000', payment_method: 'cash', discount_total: 0, split_cash: 0, customer_id: null, order_type: null, items: [{}] },
    });
    const split = parseCheckoutHeader({ payment_method: 'split', cash_amount: '٥', customer_id: '4', items: [] });
    expect(split.ok ? [split.value.split_cash, split.value.customer_id] : null).toEqual([5, 4]);
  });
});

describe('parseSaleLine and parseHeldCart', () => {
  it('checks the quantity of a line', () => {
    expect(parseSaleLine({ product_id: '3', qty: '2' })).toEqual({ ok: true, value: { product_id: 3, qty: 2 } });
    const bad = parseSaleLine({ product_id: 3, qty: 1.5 });
    expect(bad.ok ? null : bad.problems[0].reason).toBe('NOT_INTEGER');
  });

  it('keeps only product and quantity of each held item', () => {
    expect(parseHeldCart({ label: 'x', items: [{ product_id: 2, qty: '3', price: 99 }] }, 1_700_000_001_234)).toEqual({
      ok: true,
      value: { label: 'x', items: [{ product_id: 2, qty: 3 }], discount: 0, customer_id: null, invoice_subtype: '0200000', order_type: null },
    });
    const named = parseHeldCart({ items: [] }, 1_700_000_001_234);
    expect(named.ok ? named.value.label : null).toBe('طلب معلق #1234');
  });

  it('reads dine-in or takeaway (owner, 2026-12-15): none is null, anything else refused', () => {
    const typeOf = (order_type: unknown) => {
      const sale = parseCheckoutHeader({ items: [], order_type });
      const held = parseHeldCart({ items: [], order_type }, 1);
      return [sale.ok ? sale.value.order_type : sale.problems[0].reason, held.ok ? held.value.order_type : held.problems[0].reason];
    };
    expect(typeOf('dine_in')).toEqual(['dine_in', 'dine_in']);
    expect(typeOf('takeaway')).toEqual(['takeaway', 'takeaway']);
    expect(typeOf(undefined)).toEqual([null, null]);
    expect(typeOf(null)).toEqual([null, null]);
    for (const wrong of ['delivery', '', 1]) expect(typeOf(wrong)).toEqual(['INVALID_CHOICE', 'INVALID_CHOICE']);
  });
});
