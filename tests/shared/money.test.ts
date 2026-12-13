import { describe, expect, it } from 'vitest';
import { DOCUMENT_TYPES, INVOICE_KINDS } from '../../shared/constants.ts';
import {
  averageCost,
  costWithout,
  lineAmounts,
  netUnitCost,
  purchaseLineAmounts,
  roundCost,
  roundMoney,
  roundQty,
  saleLineAmounts,
  splitVatInclusive,
  sumMoney,
  vatOf,
} from '../../shared/money.ts';

// R2.2: one rounding rule for every amount, shared by the server and the UI.
describe('roundMoney (R2.2)', () => {
  it('rounds half away from zero where toFixed gets it wrong', () => {
    // Why the helper exists: binary floats make toFixed round these down.
    expect(Number((1.005).toFixed(2))).toBe(1);
    expect(Number((0.015).toFixed(2))).toBe(0.01);

    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2.675)).toBe(2.68);
    expect(roundMoney(0.015)).toBe(0.02);
    expect(roundMoney(3.35 * 0.3)).toBe(1.01); // 1.0049999999999999 in binary
  });

  it('removes float noise and keeps clean values unchanged', () => {
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(10)).toBe(10);
    expect(roundMoney(11.74 * 0.15)).toBe(1.76); // 1.761
    expect(roundMoney(1234567.895)).toBe(1234567.9);
    for (let cents = 0; cents <= 200_000; cents += 7) {
      expect(roundMoney(cents / 100)).toBe(cents / 100);
    }
  });

  it('rounds negative amounts symmetrically and never returns -0', () => {
    expect(roundMoney(-1.005)).toBe(-1.01);
    expect(roundMoney(-2.674)).toBe(-2.67);
    expect(Object.is(roundMoney(-0.001), 0)).toBe(true);
  });

  it('refuses values that are not finite numbers', () => {
    expect(() => roundMoney(Number.NaN)).toThrow(RangeError);
    expect(() => roundMoney(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('VAT and line helpers (R2.2)', () => {
  it('sums and rounds once', () => {
    expect(sumMoney([0.1, 0.2, 0.3])).toBe(0.6);
    expect(sumMoney([])).toBe(0);
  });

  it('computes VAT on a net amount', () => {
    expect(vatOf(11.74, 15)).toBe(1.76);
    expect(vatOf(0.1, 15)).toBe(0.02);
    expect(vatOf(100, 0)).toBe(0);
  });

  it('builds a purchase line from a VAT-exclusive cost: rounded subtotal, VAT on it, total', () => {
    expect(lineAmounts(11.74, 2, 15)).toEqual({ subtotal: 23.48, vat: 3.52, total: 27 });
    expect(lineAmounts(0.1, 1, 15)).toEqual({ subtotal: 0.1, vat: 0.02, total: 0.12 });
  });

  it('builds a sale line from a VAT-inclusive price: the customer pays price × qty (D5)', () => {
    expect(saleLineAmounts(20, 1, 15)).toEqual({ subtotal: 17.39, vat: 2.61, total: 20 });
    // The line is split once, on its total: 3 × 20.00 = 60.00 → VAT 60 × 15/115 = 7.83
    expect(saleLineAmounts(20, 3, 15)).toEqual({ subtotal: 52.17, vat: 7.83, total: 60 });
    expect(saleLineAmounts(0.1, 1, 15)).toEqual({ subtotal: 0.09, vat: 0.01, total: 0.1 });
    expect(saleLineAmounts(4, 2, 0)).toEqual({ subtotal: 8, vat: 0, total: 8 });
  });

  it('splits a VAT-inclusive price so that net + VAT equals it exactly (D5)', () => {
    expect(splitVatInclusive(115, 15)).toEqual({ net: 100, vat: 15 });
    const thirty = splitVatInclusive(30, 15);
    expect(thirty).toEqual({ net: 26.09, vat: 3.91 });
    expect(roundMoney(thirty.net + thirty.vat)).toBe(30);
  });
});

// Owner, 2026-12-12 (option 1b): purchase prices with or without VAT.
describe('purchase lines', () => {
  it('add the VAT to prices before it, and take it out of prices that include it', () => {
    expect(purchaseLineAmounts(10, 3, 15, false)).toEqual({ subtotal: 30, vat: 4.5, total: 34.5 });
    expect(purchaseLineAmounts(11.5, 3, 15, true)).toEqual({ subtotal: 30, vat: 4.5, total: 34.5 });
    expect(purchaseLineAmounts(10, 3, 15, true)).toEqual({ subtotal: 26.09, vat: 3.91, total: 30 });
    expect(purchaseLineAmounts(4, 2, 0, true)).toEqual({ subtotal: 8, vat: 0, total: 8 });
  });

  it('give the unit cost before VAT to 6 decimals', () => {
    expect(netUnitCost(26.09, 3)).toBe(8.696667);
    expect(netUnitCost(100, 2)).toBe(50);
    expect(netUnitCost(0, 1)).toBe(0);
    expect(() => netUnitCost(10, 0)).toThrow(RangeError);
  });
});

describe('domain constants (R2.2)', () => {
  it('keep the stored codes until R3 (D14)', () => {
    expect(DOCUMENT_TYPES).toEqual({ SALES_INVOICE: '388', CREDIT_NOTE: '381' });
    expect(INVOICE_KINDS).toEqual({ SIMPLIFIED: '0200000', TAX: '0100000' });
  });
});

// Owner, 2026-12-13 (decision 1): the weighted moving average cost.
describe('quantities and unit costs', () => {
  it('round a quantity to 3 decimals and a unit cost to 6, half away from zero', () => {
    expect(roundQty(7.2505)).toBe(7.251);
    expect(roundQty(0.1 + 0.2)).toBe(0.3);
    expect(roundCost(51 / 36)).toBe(1.416667);
    expect(roundCost(-0.0000005)).toBe(-0.000001);
  });
});

describe('averageCost', () => {
  it('weighs what is held and what comes in, each at its own cost', () => {
    // 64 held at 9.5, 10 bought at 9: (608 + 90) / 74 = 9.432432
    expect(averageCost(64, 9.5, 10, 9)).toBe(9.432432);
    expect(averageCost(3, 10, 5, 12)).toBe(11.25);
  });

  it('takes the new cost when nothing (or less than nothing) is held, and keeps the cost when nothing comes in', () => {
    expect(averageCost(0, 3, 5, 4)).toBe(4);
    expect(averageCost(-2, 3, 5, 4)).toBe(4);
    expect(averageCost(10, 5, 0, 99)).toBe(5);
  });
});

describe('costWithout', () => {
  it("takes a voided purchase's share out of the average", () => {
    // 5 at 4 and 5 at 6 average 5; without the second: (50 − 30) / 5 = 4, without the first 6.
    expect(costWithout(10, 5, 5, 6)).toBe(4);
    expect(costWithout(10, 5, 5, 4)).toBe(6);
  });

  it('keeps the current cost when nothing, or no value, would be left', () => {
    expect(costWithout(5, 4, 5, 4)).toBe(4);
    // A cost lowered by hand since: 10 × 1 − 5 × 6 < 0.
    expect(costWithout(10, 1, 5, 6)).toBe(1);
    // What was used up took the value with it: 6 × 5 − 5 × 6 = 0.
    expect(costWithout(6, 5, 5, 6)).toBe(5);
  });
});
