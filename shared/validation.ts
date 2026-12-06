// Validation rules shared by the server and the UI (single source of truth).

/** KSA VAT registration number: 15 digits, starting and ending with 3 (D12). */
export const VAT_NUMBER_PATTERN = /^3\d{13}3$/;

export function isValidVatNumber(value: string | null | undefined): boolean {
  return VAT_NUMBER_PATTERN.test((value ?? '').trim());
}

/** Password length for new and changed passwords (R1.9, SEC-06). Existing shorter passwords still log in. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export function isValidPasswordLength(password: string): boolean {
  return password.length >= PASSWORD_MIN_LENGTH && password.length <= PASSWORD_MAX_LENGTH;
}

// ------------------------------------------------------------------ formats
// The owner's input rules of 2026-12-06 (options 1a, 2a, 3a), one source for
// the server and the forms. Whether a field is required, and its length, are
// other rules: an empty value always suits a format here. A value kept as it
// is stored is not judged by them, so older records stay editable
// (formatProblem in shared/schemas/common.ts, formatErrors in src/ui).

const ARABIC_SCRIPT = /\p{Script=Arabic}/u;
const ARABIC_LETTER = /(?=\p{Script=Arabic})\p{L}/u;
const ARABIC_DIGIT = /[٠-٩۰-۹]/g;

/** Arabic-Indic (٠-٩) and Eastern Arabic-Indic (۰-۹) digits become 0-9, as a keyboard set to Arabic types them. */
export function toLatinDigits(value: string): string {
  return value.replace(ARABIC_DIGIT, (d) => {
    const code = d.charCodeAt(0);
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}

/** What a digits-only field keeps of what was typed: its digits (Arabic ones made Latin), at most `max`. */
export function digitsOnly(value: string, max: number): string {
  return toLatinDigits(value).replace(/\D/g, '').slice(0, max);
}

/** Any Arabic character (letters, Arabic-Indic digits, marks). */
export const hasArabic = (value: string) => ARABIC_SCRIPT.test(value);

/** At least one Arabic letter. */
export const hasArabicLetter = (value: string) => ARABIC_LETTER.test(value);

/** Phone numbers: digits only, 9 to 10 of them (05xxxxxxxx, 011xxxxxxx, 9200xxxxx). */
export const PHONE_MIN_DIGITS = 9;
export const PHONE_MAX_DIGITS = 10;

/** Digits of the fixed-length numbers: VAT, commercial registration, national address. */
export const DIGIT_LENGTHS = { vat: 15, cr: 10, buildingNo: 4, postalCode: 5 } as const;

/**
 * An email address in Latin letters: name@domain.tld, no spaces, no dot at
 * either end of the name nor two in a row, a domain of at least two letters.
 */
export const EMAIL_PATTERN =
  /^[A-Za-z0-9_%+-]+(?:\.[A-Za-z0-9_%+-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;

export type FormatKind = 'arabic' | 'english' | 'phone' | 'email' | 'vat' | 'cr' | 'buildingNo' | 'postalCode' | 'sku';

export type FormatReason =
  | 'ARABIC_REQUIRED'
  | 'ARABIC_NOT_ALLOWED'
  | 'INVALID_PHONE'
  | 'INVALID_EMAIL'
  | 'INVALID_VAT'
  | 'INVALID_CR'
  | 'INVALID_BUILDING_NO'
  | 'INVALID_POSTAL_CODE'
  | 'INVALID_SKU';

const exactDigits = (value: string, count: number) => {
  const digits = toLatinDigits(value);
  return /^\d+$/.test(digits) && digits.length === count;
};

/** Why `value` does not suit a field of this kind, or null when it does. */
export function formatReason(kind: FormatKind, value: string): FormatReason | null {
  const v = value.trim();
  if (v === '') return null;
  switch (kind) {
    case 'arabic':
      // Arabic letters, with an English word inside allowed ("برجر BBQ"; option 1a).
      return hasArabicLetter(v) ? null : 'ARABIC_REQUIRED';
    case 'english':
      return hasArabic(v) ? 'ARABIC_NOT_ALLOWED' : null;
    case 'phone': {
      const digits = toLatinDigits(v);
      return /^\d+$/.test(digits) && digits.length >= PHONE_MIN_DIGITS && digits.length <= PHONE_MAX_DIGITS ? null : 'INVALID_PHONE';
    }
    case 'email':
      return EMAIL_PATTERN.test(v) ? null : 'INVALID_EMAIL';
    case 'vat':
      return isValidVatNumber(toLatinDigits(v)) ? null : 'INVALID_VAT';
    case 'cr':
      return exactDigits(v, DIGIT_LENGTHS.cr) ? null : 'INVALID_CR';
    case 'buildingNo':
      return exactDigits(v, DIGIT_LENGTHS.buildingNo) ? null : 'INVALID_BUILDING_NO';
    case 'postalCode':
      return exactDigits(v, DIGIT_LENGTHS.postalCode) ? null : 'INVALID_POSTAL_CODE';
    case 'sku':
      // A barcode reader types Latin characters, without spaces.
      return /\s/.test(v) || hasArabic(v) ? 'INVALID_SKU' : null;
  }
}

/** The server's English wording of each reason (after the field's name). */
export const FORMAT_MESSAGES: Record<FormatReason, string> = {
  ARABIC_REQUIRED: 'must contain Arabic letters.',
  ARABIC_NOT_ALLOWED: 'must not contain Arabic letters.',
  INVALID_PHONE: `must be ${PHONE_MIN_DIGITS} to ${PHONE_MAX_DIGITS} digits.`,
  INVALID_EMAIL: 'is not a valid email address.',
  INVALID_VAT: 'must be 15 digits starting and ending with 3.',
  INVALID_CR: `must be ${DIGIT_LENGTHS.cr} digits.`,
  INVALID_BUILDING_NO: `must be ${DIGIT_LENGTHS.buildingNo} digits.`,
  INVALID_POSTAL_CODE: `must be ${DIGIT_LENGTHS.postalCode} digits.`,
  INVALID_SKU: 'must have no spaces and no Arabic letters.',
};
