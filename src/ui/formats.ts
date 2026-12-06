import type { KeyboardEvent } from 'react';
import type { Language } from '../../shared/types';
import { DIGIT_LENGTHS, digitsOnly, formatReason, hasArabic, PHONE_MAX_DIGITS, type FormatKind } from '../../shared/validation';
import { reasonText } from '../api-errors';

/**
 * The forms' side of the owner's input rules (2026-12-06; the rules
 * themselves are in shared/validation.ts, which the server applies too).
 */

/** A field a form checks before saving: its kind, what is typed, and what is stored. */
export interface FormatField {
  kind: FormatKind;
  value: string;
  /** The value already stored: kept as it is, it is not judged (as on the server). */
  kept?: string | null;
}

/** Kinds shown wrong as soon as they are typed (a wrong letter); the others once a save was tried. */
const AT_ONCE: ReadonlySet<FormatKind> = new Set<FormatKind>(['english', 'sku']);

/**
 * The message under each field whose value does not suit it, and whether the
 * form may be sent (`ok`: no field wrong, shown or not yet).
 */
export function formatErrors<K extends string>(
  fields: Partial<Record<K, FormatField>>,
  lang: Language,
  tried: boolean
): { errors: Partial<Record<K, string>>; ok: boolean } {
  const errors: Partial<Record<K, string>> = {};
  let ok = true;
  for (const key of Object.keys(fields) as K[]) {
    const field = fields[key];
    if (!field) continue;
    const { kind, value, kept } = field;
    if (kept !== undefined && kept !== null && value.trim() === kept.trim()) continue;
    const reason = formatReason(kind, value);
    if (!reason) continue;
    ok = false;
    if (tried || AT_ONCE.has(kind)) errors[key] = reasonText(reason, lang);
  }
  return { errors, ok };
}

/** A form's fields to check: each value of `values` that has a kind, with its stored value when editing. */
export function fieldsOf<K extends string>(
  values: Record<K, unknown>,
  kinds: Partial<Record<NoInfer<K>, FormatKind>>,
  stored?: Partial<Record<NoInfer<K>, unknown>> | null
): Partial<Record<K, FormatField>> {
  const out: Partial<Record<K, FormatField>> = {};
  for (const key of Object.keys(kinds) as K[]) {
    const kind = kinds[key];
    if (!kind) continue;
    const kept = stored?.[key];
    out[key] = { kind, value: String(values[key] ?? ''), kept: kept === undefined || kept === null ? undefined : String(kept) };
  }
  return out;
}

/** The rules of a customer's or a supplier's fields (the server's parties.ts). */
export const PARTY_FORMATS = {
  name_ar: 'arabic',
  name_en: 'english',
  vat_number: 'vat',
  cr_number: 'cr',
  phone: 'phone',
  email: 'email',
} as const satisfies Record<string, FormatKind>;

/** How many digits a digits-only kind takes; other kinds take any text. */
const DIGITS: Partial<Record<FormatKind, number>> = {
  phone: PHONE_MAX_DIGITS,
  vat: DIGIT_LENGTHS.vat,
  cr: DIGIT_LENGTHS.cr,
  buildingNo: DIGIT_LENGTHS.buildingNo,
  postalCode: DIGIT_LENGTHS.postalCode,
};

/**
 * What a field keeps of what was typed: a digits-only field keeps its digits
 * (Arabic ones made Latin), at most its length; any other field all of it.
 * A value stored before the rules is left as it is until it is edited.
 */
export function typedValue(kind: FormatKind | undefined, value: string, kept?: string | null): string {
  const max = kind ? DIGITS[kind] : undefined;
  if (max === undefined || (kept && value === kept)) return value;
  return digitsOnly(value, max);
}

/** The keypad of a field of this kind (the number keypad for digits on the till's touch screen). */
export function keypadFor(kind: FormatKind | undefined): { inputMode?: 'numeric' | 'email' } {
  if (kind === 'email') return { inputMode: 'email' };
  const max = kind ? DIGITS[kind] : undefined;
  return max === undefined ? {} : { inputMode: 'numeric' };
}

/**
 * The English name to show in a form: '' when the stored one is only the
 * Arabic name copied by the server (an English name left empty falls back to
 * the Arabic one), so it is not taken for Arabic typed in the English field.
 */
export function englishName(nameEn: string | null | undefined, nameAr: string | null | undefined): string {
  const en = nameEn ?? '';
  return en !== '' && en === (nameAr ?? '') && hasArabic(en) ? '' : en;
}

/**
 * The keys a number field refuses: Chrome's number field takes e, + and -.
 * `decimal` keeps the point (amounts), `negative` the minus (a stock
 * adjustment); a quantity takes neither.
 */
export function numberKeys({ decimal = true, negative = false }: { decimal?: boolean; negative?: boolean } = {}) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    const { key } = event;
    if (key === 'e' || key === 'E' || key === '+' || (!negative && key === '-') || (!decimal && (key === '.' || key === ','))) {
      event.preventDefault();
    }
  };
}
