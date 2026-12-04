import { z } from 'zod';
import type { InvoiceTypeCode, PaymentMethod } from '../types';
import { isValidIsoDate } from '../dates';
import { isMissing, problemsOf, rule, type Parsed, type Raw } from './common';
import { SALE_PAYMENT_METHODS } from './sales';

/**
 * Filters of the invoice list (owner, 2026-12-05): GET /api/v1/invoices
 * ?q=&from=&to=&type=&payment=, so the sales screen finds any document, not
 * only the latest the workspace loads. Every one is optional. `q` is a part
 * of the number, the customer's name or VAT number, or the public link's id;
 * from and to are Riyadh business days, both included.
 */
export interface InvoiceFilter {
  q?: string;
  from?: string;
  to?: string;
  type?: InvoiceTypeCode;
  payment?: PaymentMethod;
}

/** Longer than any number, name or id it can match. */
export const INVOICE_SEARCH_MAX = 60;

const DOCUMENT_TYPES = ['388', '381'] as const satisfies readonly InvoiceTypeCode[];

const text = (v: unknown) => (isMissing(v) || v === '' ? undefined : String(v).trim() || undefined);

const optionalDate = (field: string) =>
  z.preprocess(text, z.string().refine(isValidIsoDate, rule('INVALID_DATE', `${field} must be a date (YYYY-MM-DD).`)).optional());

const optionalChoice = <T extends string>(field: string, choices: readonly T[]) =>
  z.preprocess(
    text,
    z
      .string()
      .refine((s): s is T => (choices as readonly string[]).includes(s), rule('INVALID_CHOICE', `${field} must be one of ${choices.join(', ')}.`))
      .optional()
  );

const filterFields = z.object({
  q: z.preprocess(
    text,
    z.string().refine((s) => s.length <= INVOICE_SEARCH_MAX, rule('TOO_LONG', `q must be at most ${INVOICE_SEARCH_MAX} characters.`)).optional()
  ),
  from: optionalDate('from'),
  to: optionalDate('to'),
  type: optionalChoice('type', DOCUMENT_TYPES),
  payment: optionalChoice('payment', SALE_PAYMENT_METHODS),
});

const isType = (value: string | undefined): value is InvoiceTypeCode => DOCUMENT_TYPES.some((t) => t === value);
const isPayment = (value: string | undefined): value is PaymentMethod => SALE_PAYMENT_METHODS.some((m) => m === value);

export function parseInvoiceFilter(query: Raw): Parsed<InvoiceFilter> {
  const parsed = filterFields.safeParse(query);
  if (!parsed.success) return { ok: false, problems: problemsOf(parsed.error) };
  const { q, from, to, type, payment } = parsed.data;
  if (from && to && to < from) {
    return { ok: false, problems: [{ field: 'to', reason: 'INVALID_DATE', message: 'to must not be before from.' }] };
  }
  return {
    ok: true,
    value: {
      ...(q ? { q } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(isType(type) ? { type } : {}),
      ...(isPayment(payment) ? { payment } : {}),
    },
  };
}
