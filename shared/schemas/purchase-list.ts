import { z } from 'zod';
import type { PurchasePaymentStatus } from '../types';
import { isValidIsoDate } from '../dates';
import { isMissing, problemsOf, rule, type Parsed, type Raw } from './common';

/**
 * Filters of the purchase list (owner, 2026-12-15): GET /api/v1/purchases
 * ?q=&from=&to=&status=, so the purchases screen finds any invoice, not only
 * the latest the workspace loads, and its figures add up what the list keeps
 * (GET /api/v1/purchases/summary, same filters). Every one is optional. `q`
 * is a part of the purchase number, the supplier's name or the supplier's own
 * invoice number; from and to are Riyadh business days, both included;
 * status is a payment status (an active invoice only) or void.
 */
export type PurchaseListStatus = PurchasePaymentStatus | 'void';

export interface PurchaseFilter {
  q?: string;
  from?: string;
  to?: string;
  status?: PurchaseListStatus;
}

/** Longer than any number or name it can match. */
export const PURCHASE_SEARCH_MAX = 60;

export const PURCHASE_LIST_STATUSES = ['paid', 'credit', 'partial', 'void'] as const satisfies readonly PurchaseListStatus[];

const text = (v: unknown) => (isMissing(v) || v === '' ? undefined : String(v).trim() || undefined);

const optionalDate = (field: string) =>
  z.preprocess(text, z.string().refine(isValidIsoDate, rule('INVALID_DATE', `${field} must be a date (YYYY-MM-DD).`)).optional());

const filterFields = z.object({
  q: z.preprocess(
    text,
    z.string().refine((s) => s.length <= PURCHASE_SEARCH_MAX, rule('TOO_LONG', `q must be at most ${PURCHASE_SEARCH_MAX} characters.`)).optional()
  ),
  from: optionalDate('from'),
  to: optionalDate('to'),
  status: z.preprocess(
    text,
    z
      .string()
      .refine((s) => (PURCHASE_LIST_STATUSES as readonly string[]).includes(s), rule('INVALID_CHOICE', `status must be one of ${PURCHASE_LIST_STATUSES.join(', ')}.`))
      .optional()
  ),
});

const isStatus = (value: string | undefined): value is PurchaseListStatus => PURCHASE_LIST_STATUSES.some((s) => s === value);

export function parsePurchaseFilter(query: Raw): Parsed<PurchaseFilter> {
  const parsed = filterFields.safeParse(query);
  if (!parsed.success) return { ok: false, problems: problemsOf(parsed.error) };
  const { q, from, to, status } = parsed.data;
  if (from && to && to < from) {
    return { ok: false, problems: [{ field: 'to', reason: 'INVALID_DATE', message: 'to must not be before from.' }] };
  }
  return {
    ok: true,
    value: {
      ...(q ? { q } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(isStatus(status) ? { status } : {}),
    },
  };
}
