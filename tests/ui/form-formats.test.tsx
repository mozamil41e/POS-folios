// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { englishName, fieldsOf, formatErrors, keypadFor, MoneyInput, numberKeys, typedValue } from '../../src/ui';

// The forms' side of the owner's formats (2026-12-06; the rules are in
// shared/validation.ts, tested in tests/shared/validation-formats.test.ts).
describe('formatErrors', () => {
  const fields = { name_ar: { kind: 'arabic' as const, value: 'Burger' }, name_en: { kind: 'english' as const, value: 'برجر' } };

  it('shows Arabic in an English field at once, the other mistakes once a save was tried', () => {
    expect(formatErrors(fields, 'ar', false)).toEqual({ ok: false, errors: { name_en: 'بالحروف الإنجليزية فقط، دون حروف عربية' } });
    expect(formatErrors(fields, 'en', true)).toEqual({
      ok: false,
      errors: { name_ar: 'must contain Arabic letters', name_en: 'must not contain Arabic letters' },
    });
  });

  it('never judges a value kept as it is stored, only a changed one', () => {
    const old = { phone: { kind: 'phone' as const, value: '+966 50 123', kept: '+966 50 123' } };
    expect(formatErrors(old, 'ar', true)).toEqual({ ok: true, errors: {} });
    expect(formatErrors({ phone: { ...old.phone, value: '+966 50 1234' } }, 'ar', true).ok).toBe(false);
  });

  it('takes the fields from a form with their stored values', () => {
    expect(fieldsOf({ phone: '0501', city: 'x' }, { phone: 'phone' }, { phone: null })).toEqual({ phone: { kind: 'phone', value: '0501', kept: undefined } });
    expect(fieldsOf({ phone: '0501' }, { phone: 'phone' }, { phone: '0500' })).toEqual({ phone: { kind: 'phone', value: '0501', kept: '0500' } });
  });
});

describe('what a field keeps of what is typed', () => {
  it('keeps the digits of a digits-only field, Arabic ones made Latin, at most its length', () => {
    expect(typedValue('phone', '+966 ٥٠١-٢٣٤٥٦٧٨')).toBe('9665012345');
    expect(typedValue('cr', '١٠١٠ 123 456 789')).toBe('1010123456');
    expect(typedValue('postalCode', '12345-678')).toBe('12345');
    expect(typedValue('english', 'Burger ٢')).toBe('Burger ٢');
    expect(typedValue(undefined, 'any text')).toBe('any text');
  });

  it('leaves a value stored before the rules until it is edited', () => {
    expect(typedValue('phone', '+966 50 123', '+966 50 123')).toBe('+966 50 123');
    expect(typedValue('phone', '+966 50 1234', '+966 50 123')).toBe('966501234');
  });

  it('asks the touch screen for the number keypad on digits, the email one on an email', () => {
    expect(keypadFor('phone')).toEqual({ inputMode: 'numeric' });
    expect(keypadFor('email')).toEqual({ inputMode: 'email' });
    expect(keypadFor('arabic')).toEqual({});
  });

  it('shows an empty English name when the server copied the Arabic one into it', () => {
    expect(englishName('برجر', 'برجر')).toBe('');
    expect(englishName('Burger', 'برجر')).toBe('Burger');
    expect(englishName(null, 'برجر')).toBe('');
  });
});

describe('number fields', () => {
  const refused = (key: string, options?: Parameters<typeof numberKeys>[0]) => {
    render(<input type="number" aria-label="n" onKeyDown={numberKeys(options)} />);
    const kept = fireEvent.keyDown(screen.getByLabelText('n'), { key });
    screen.getByLabelText('n').remove();
    return !kept;
  };

  it('refuse e, + and -, and take digits and the point', () => {
    expect(['e', 'E', '+', '-'].map((key) => refused(key))).toEqual([true, true, true, true]);
    expect(['5', '.', 'Backspace'].map((key) => refused(key))).toEqual([false, false, false]);
  });

  it('refuse the point in a quantity, and keep the minus where it may go below 0', () => {
    expect(refused('.', { decimal: false })).toBe(true);
    expect(refused('-', { decimal: false, negative: true })).toBe(false);
  });

  it('are guarded in every amount (MoneyInput)', () => {
    render(<MoneyInput aria-label="amount" value="" currency="ر.س" onChange={() => {}} />);
    expect(fireEvent.keyDown(screen.getByLabelText('amount'), { key: 'e' })).toBe(false);
    expect(fireEvent.keyDown(screen.getByLabelText('amount'), { key: '7' })).toBe(true);
  });
});
