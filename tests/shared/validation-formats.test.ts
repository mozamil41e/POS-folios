import { describe, expect, it } from 'vitest';
import { digitsOnly, formatReason, hasArabic, hasArabicLetter, toLatinDigits, type FormatKind } from '../../shared/validation.ts';

// The owner's formats (2026-12-06, options 1a 2a 3a): one rule for the server
// and the forms.
describe('Arabic digits', () => {
  it('become Latin ones, Arabic-Indic and Persian alike', () => {
    expect(toLatinDigits('٠١٢٣٤٥٦٧٨٩')).toBe('0123456789');
    expect(toLatinDigits('۰۱۲۳۴۵۶۷۸۹')).toBe('0123456789');
    expect(toLatinDigits('Pepsi 12')).toBe('Pepsi 12');
  });

  it('count as digits in a digits-only field, which keeps at most its length', () => {
    expect(digitsOnly('+966 ٥٠-١٢٣', 10)).toBe('96650123');
    expect(digitsOnly('050123456789', 10)).toBe('0501234567');
    expect(digitsOnly('abc', 10)).toBe('');
  });
});

describe('Arabic text', () => {
  it('tells Arabic letters from Arabic digits', () => {
    expect(hasArabicLetter('برجر')).toBe(true);
    expect(hasArabicLetter('١٢٣')).toBe(false);
    expect(hasArabic('١٢٣')).toBe(true);
    expect(hasArabic('Burger 123')).toBe(false);
  });
});

describe('formatReason', () => {
  const cases: [FormatKind, string, string | null][] = [
    // An Arabic name has Arabic letters; English words inside are fine (1a).
    ['arabic', 'برجر BBQ', null],
    ['arabic', 'Burger', 'ARABIC_REQUIRED'],
    ['arabic', '١٢٣', 'ARABIC_REQUIRED'],
    // An English name has no Arabic, digits included.
    ['english', 'BBQ Burger 2', null],
    ['english', 'برجر', 'ARABIC_NOT_ALLOWED'],
    ['english', 'Burger ٢', 'ARABIC_NOT_ALLOWED'],
    // A phone is 9 to 10 digits (2a), Arabic digits counted.
    ['phone', '501234567', null],
    ['phone', '٠٥٠١٢٣٤٥٦٧', null],
    ['phone', '05012345', 'INVALID_PHONE'],
    ['phone', '05012345678', 'INVALID_PHONE'],
    ['phone', '+966501234', 'INVALID_PHONE'],
    ['phone', '050 123 4567', 'INVALID_PHONE'],
    // A full email address.
    ['email', 'owner@restaurant.sa', null],
    ['email', 'owner@restaurant', 'INVALID_EMAIL'],
    ['email', 'owner restaurant.sa', 'INVALID_EMAIL'],
    // KSA VAT: 15 digits starting and ending with 3.
    ['vat', '300000000000003', null],
    ['vat', '٣٠٠٠٠٠٠٠٠٠٠٠٠٠٣', null],
    ['vat', '300000000000009', 'INVALID_VAT'],
    // CR 10 digits, building 4, postal code 5 (3a).
    ['cr', '1010123456', null],
    ['cr', '101012345', 'INVALID_CR'],
    ['cr', '10101234AB', 'INVALID_CR'],
    ['buildingNo', '1234', null],
    ['buildingNo', '123', 'INVALID_BUILDING_NO'],
    ['postalCode', '12345', null],
    ['postalCode', '١٢٣٤٥', null],
    ['postalCode', '1234', 'INVALID_POSTAL_CODE'],
    // A SKU is what a barcode reader types: no spaces, no Arabic.
    ['sku', 'RICE-10', null],
    ['sku', 'RICE 10', 'INVALID_SKU'],
    ['sku', 'أرز10', 'INVALID_SKU'],
  ];
  it.each(cases)('%s %j: %s', (kind, value, reason) => {
    expect(formatReason(kind, value)).toBe(reason);
  });

  it('leaves an empty field alone (which fields are required is decided elsewhere)', () => {
    for (const kind of ['arabic', 'english', 'phone', 'email', 'vat', 'cr', 'buildingNo', 'postalCode', 'sku'] as const) {
      expect(formatReason(kind, '  ')).toBeNull();
    }
  });
});
