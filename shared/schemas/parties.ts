import { z } from 'zod';
import type { Customer, Supplier } from '../types';
import { isValidVatNumber, toLatinDigits } from '../validation';
import { INPUT_LIMITS, inFormat, isMissing, problemsOf, rule, type Parsed, type Raw } from './common';

/**
 * Customer and supplier input rules (R2.4b), moved from the hand-written
 * src/server/input-rules.ts (R1.10) with the same checks, messages, order and
 * reason codes:
 *   - Arabic name required; the English name falls back to it;
 *   - VAT number optional but valid when given (D12: 15 digits, 3…3);
 *     the same number may appear on several records (owner's option a:
 *     branches of one company share one VAT number);
 *   - phone and supplier email optional (their formats below).
 * On an update a field that is not sent keeps its current value.
 * Since 2026-12-06 (owner's options 1a, 2a, 3a): the Arabic name has Arabic
 * letters, the English name none; the phone is 9 to 10 digits; the CR number
 * 10 digits; the email a full address. A value kept as stored is not judged.
 */
export interface PartyInput {
  name_ar: string;
  name_en: string;
  vat_number: string;
  cr_number: string;
  phone: string;
  address_ar: string;
}

export interface SupplierInput extends PartyInput {
  email: string;
}

/** Room for spaces around a VAT number before it is checked (as before). */
const VAT_TEXT_MAX = INPUT_LIMITS.vatNumber + 15;

const tooLong = (field: string, max: number) =>
  rule('TOO_LONG', `${field} must be at most ${max} characters.`);

const text = (field: string, max: number) => z.string().refine((s) => s.length <= max, tooLong(field, max));

const nameAr = z
  .string()
  .refine((s) => s.length > 0, rule('REQUIRED', 'name_ar is required.'))
  .refine((s) => s.length <= INPUT_LIMITS.name, tooLong('name_ar', INPUT_LIMITS.name));

const vatNumber = text('vat_number', VAT_TEXT_MAX).refine(
  (s) => s === '' || s.length > VAT_TEXT_MAX || isValidVatNumber(s),
  rule('INVALID_VAT', 'VAT number must be 15 digits starting and ending with 3.')
);

type Stored = Partial<Record<keyof SupplierInput, string | null>>;

const email = (kept?: Stored) => text('email', INPUT_LIMITS.email).superRefine(inFormat('email', 'email', kept?.email));

const partyShape = (kept?: Stored) => ({
  name_ar: nameAr.superRefine(inFormat('name_ar', 'arabic', kept?.name_ar)),
  name_en: text('name_en', INPUT_LIMITS.name).superRefine(inFormat('name_en', 'english', kept?.name_en)),
  vat_number: vatNumber,
  cr_number: text('cr_number', INPUT_LIMITS.crNumber).superRefine(inFormat('cr_number', 'cr', kept?.cr_number)),
  phone: text('phone', INPUT_LIMITS.phone).superRefine(inFormat('phone', 'phone', kept?.phone)),
  address_ar: text('address_ar', INPUT_LIMITS.address),
});

/** The fields of a new customer (an update passes what is stored). */
export const customerFields = z.object(partyShape());
// The legacy rule checked the supplier's email before the other fields.
export const supplierFields = z.object({ email: email(), ...partyShape() });

/** What was sent (trimmed), or the current value when the field was not sent. */
function resolve<K extends string>(raw: Raw, keys: readonly K[], existing?: Partial<Record<K, string>>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const key of keys) out[key] = isMissing(raw[key]) ? (existing?.[key] ?? '') : String(raw[key]).trim();
  return out;
}

const PARTY_KEYS = ['name_ar', 'name_en', 'vat_number', 'cr_number', 'phone', 'address_ar'] as const;

function finish<T extends PartyInput>(parsed: z.ZodSafeParseResult<T>): Parsed<T> {
  if (!parsed.success) return { ok: false, problems: problemsOf(parsed.error) };
  const v = parsed.data;
  // Numbers typed with Arabic digits are stored with Latin ones.
  return { ok: true, value: { ...v, name_en: v.name_en || v.name_ar, phone: toLatinDigits(v.phone), cr_number: toLatinDigits(v.cr_number) } };
}

export function parseCustomer(raw: Raw, existing?: Customer): Parsed<PartyInput> {
  return finish(z.object(partyShape(existing)).safeParse(resolve(raw, PARTY_KEYS, existing)));
}

export function parseSupplier(raw: Raw, existing?: Supplier): Parsed<SupplierInput> {
  const fields = z.object({ email: email(existing), ...partyShape(existing) });
  return finish(fields.safeParse(resolve(raw, [...PARTY_KEYS, 'email'] as const, existing)));
}
