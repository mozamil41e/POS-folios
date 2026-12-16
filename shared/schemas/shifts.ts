import { z } from 'zod';
import { isValidIsoDate } from '../dates';
import { roundMoney } from '../money';
import type { ShiftMovementKind } from '../types';
import { INPUT_LIMITS, isMissing, problemsOf, rule, toNumberInput, type InputReason, type Parsed, type Raw } from './common';

/**
 * Shifts (owner, 2026-12-16, the restaurant manager's request; decisions 1–8
 * all (a)). The rules that need the stored shift (is one open? is this one
 * still open?) are applied by the shifts module.
 * - Opening: the float in the drawer, typed by the cashier (0 when there is no
 *   change); never a made-up default, so it is required.
 * - Closing: the cash counted, required, typed before the expected amount is
 *   shown (the blind count); the card terminal's total, optional (decision 6).
 * - A withdrawal or a deposit (decision 7): the amount above 0 and a reason.
 * - The manager's note: text only, the figures never change.
 */
export const SHIFT_MOVEMENT_KIND_LIST = ['withdrawal', 'deposit'] as const satisfies readonly ShiftMovementKind[];

export interface OpenShiftInput {
  opening_float: number;
}

export interface CloseShiftInput {
  counted_cash: number;
  /** null when not typed: no card difference is computed. */
  card_terminal_total: number | null;
}

export interface ShiftMovementInput {
  kind: ShiftMovementKind;
  amount: number;
  reason: string;
}

export interface ShiftFilter {
  from?: string;
  to?: string;
}

const blank = (v: unknown) => isMissing(v) || (typeof v === 'string' && v.trim() === '');

type Problem = { reason: InputReason; message: string };

/** Why a typed amount is refused, or null (blank is REQUIRED). */
function moneyProblem(field: string, value: unknown, positive: boolean): Problem | null {
  if (blank(value)) return { reason: 'REQUIRED', message: `${field} is required.` };
  const n = toNumberInput(value);
  if (typeof n !== 'number' || !Number.isFinite(n)) return { reason: 'INVALID_NUMBER', message: `${field} must be a number.` };
  // 0.001 would be stored as 0.00: a withdrawal of nothing.
  if (positive ? roundMoney(n) <= 0 : n < 0) {
    return positive
      ? { reason: 'MUST_BE_POSITIVE', message: `${field} must be greater than 0.` }
      : { reason: 'MUST_NOT_BE_NEGATIVE', message: `${field} cannot be negative.` };
  }
  if (n > INPUT_LIMITS.maxAmount) return { reason: 'TOO_LARGE', message: `${field} is too large.` };
  return null;
}

/** Money typed by hand: required, 0 or more (or above 0), at most 1,000,000, kept to 2 decimals. */
const money = (field: string, positive: boolean) =>
  z.unknown().optional().transform((value, ctx): number => {
    const problem = moneyProblem(field, value, positive);
    if (problem) {
      ctx.addIssue({ code: 'custom', message: problem.message, params: { reason: problem.reason } });
      return z.NEVER;
    }
    return roundMoney(Number(toNumberInput(value)));
  });

/** The same, or null when left empty. */
const optionalMoney = (field: string) =>
  z.unknown().optional().transform((value, ctx): number | null => {
    if (blank(value)) return null;
    const problem = moneyProblem(field, value, false);
    if (problem) {
      ctx.addIssue({ code: 'custom', message: problem.message, params: { reason: problem.reason } });
      return z.NEVER;
    }
    return roundMoney(Number(toNumberInput(value)));
  });

const text = (field: string, required: boolean, max: number) =>
  z.preprocess(
    (v) => (isMissing(v) ? '' : String(v).trim()),
    z
      .string()
      .refine((s) => !required || s.length > 0, rule('REQUIRED', `${field} is required.`))
      .refine((s) => s.length <= max, rule('TOO_LONG', `${field} must be at most ${max} characters.`))
  );

export const openShiftFields = z.object({ opening_float: money('opening_float', false) });

export const closeShiftFields = z.object({
  counted_cash: money('counted_cash', false),
  card_terminal_total: optionalMoney('card_terminal_total'),
});

export const shiftMovementFields = z.object({
  kind: z.enum(SHIFT_MOVEMENT_KIND_LIST, { error: `kind must be one of: ${SHIFT_MOVEMENT_KIND_LIST.join(', ')}.` }),
  amount: money('amount', true),
  reason: text('reason', true, INPUT_LIMITS.notes),
});

export const shiftNoteFields = z.object({ notes: text('notes', false, INPUT_LIMITS.notes) });

function parsed<T>(result: z.ZodSafeParseResult<T>): Parsed<T> {
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problemsOf(result.error) };
}

export const parseOpenShift = (raw: Raw): Parsed<OpenShiftInput> => parsed(openShiftFields.safeParse(raw));

export const parseCloseShift = (raw: Raw): Parsed<CloseShiftInput> => parsed(closeShiftFields.safeParse(raw));

export const parseShiftMovement = (raw: Raw): Parsed<ShiftMovementInput> => parsed(shiftMovementFields.safeParse(raw));

/** The note, or undefined when the body does not send one (PATCH keeps what is not sent). */
export function parseShiftNote(raw: Raw): Parsed<{ notes?: string }> {
  if (!('notes' in raw)) return { ok: true, value: {} };
  return parsed(shiftNoteFields.safeParse(raw));
}

const optionalDate = (field: string) =>
  z.preprocess(
    (v) => (blank(v) ? undefined : String(v).trim()),
    z.string().refine(isValidIsoDate, rule('INVALID_DATE', `${field} must be a date (YYYY-MM-DD).`)).optional()
  );

const filterFields = z.object({ from: optionalDate('from'), to: optionalDate('to') });

/** GET /api/v1/shifts?from=&to=: the Riyadh days the shifts were opened, both included. */
export function parseShiftFilter(query: Raw): Parsed<ShiftFilter> {
  const result = filterFields.safeParse(query);
  if (!result.success) return { ok: false, problems: problemsOf(result.error) };
  const { from, to } = result.data;
  if (from && to && to < from) return { ok: false, problems: [{ field: 'to', reason: 'INVALID_DATE', message: 'to must not be before from.' }] };
  return { ok: true, value: { ...(from ? { from } : {}), ...(to ? { to } : {}) } };
}
