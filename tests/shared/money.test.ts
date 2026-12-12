import { describe, expect, it } from 'vitest';
import { DOCUMENT_TYPES, INVOICE_KINDS } from '../../shared/constants.ts';
import { lineAmounts, netUnitCost, purchaseLineAmounts, roundMoney, saleLineAmounts, splitVatInclusive, sumMoney, vatOf } from '../../shared/money.ts';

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

// Owner, 2026-12-06 (option 1b): purchase prices with or without VAT.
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
