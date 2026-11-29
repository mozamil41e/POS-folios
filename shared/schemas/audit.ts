import { z } from 'zod';
import { AUDIT_ACTION_LIST, type AuditAction } from '../constants';
import { isValidIsoDate } from '../dates';
import { isBlankNumber, isMissing, problemsOf, rule, toNumberInput, type Parsed, type Raw } from './common';

/**
 * Filters of the audit log (R3.4): GET /api/v1/audit-logs?from=&to=&user_id=
 * &action=&entity_type=&entity_id=. Every one is optional. Dates are Riyadh
 * calendar days, both included.
 */
export interface AuditFilter {
  from?: string;
  to?: string;
  userId?: number;
  action?: AuditAction;
  entityType?: string;
  entityId?: number;
}

const optionalDate = (field: string) =>
  z.preprocess(
    (v) => (isMissing(v) || v === '' ? undefined : String(v).trim()),
    z
      .string()
      .refine(isValidIsoDate, rule('INVALID_DATE', `${field} must be a date (YYYY-MM-DD).`))
      .optional()
  );

const optionalId = (field: string) =>
  z.preprocess(
    (v) => (isBlankNumber(v) ? undefined : toNumberInput(v)),
    z
      .number({ error: `${field} must be a number.` })
      .refine(Number.isInteger, rule('NOT_INTEGER', `${field} must be a whole number.`))
      .refine((n) => n >= 1, rule('MUST_BE_POSITIVE', `${field} must be at least 1.`))
      .optional()
  );

const ACTIONS = new Set<string>(AUDIT_ACTION_LIST);
const ENTITY_TYPES = new Set(AUDIT_ACTION_LIST.map((a) => a.slice(0, a.indexOf('.'))));

const optionalChoice = (field: string, choices: ReadonlySet<string>) =>
  z.preprocess(
    (v) => (isMissing(v) || v === '' ? undefined : String(v).trim()),
    z
      .string()
      .refine((s) => choices.has(s), rule('INVALID_CHOICE', `${field} is not a known value.`))
      .optional()
  );

const filterFields = z.object({
  from: optionalDate('from'),
  to: optionalDate('to'),
  user_id: optionalId('user_id'),
  action: optionalChoice('action', ACTIONS),
  entity_type: optionalChoice('entity_type', ENTITY_TYPES),
  entity_id: optionalId('entity_id'),
});

const isAction = (value: string | undefined): value is AuditAction => value !== undefined && ACTIONS.has(value);

export function parseAuditFilter(query: Raw): Parsed<AuditFilter> {
  const parsed = filterFields.safeParse(query);
  if (!parsed.success) return { ok: false, problems: problemsOf(parsed.error) };
  const { from, to, user_id, action, entity_type, entity_id } = parsed.data;
  return {
    ok: true,
    value: {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
      ...(user_id ? { userId: user_id } : {}),
      ...(isAction(action) ? { action } : {}),
      ...(entity_type ? { entityType: entity_type } : {}),
      ...(entity_id ? { entityId: entity_id } : {}),
    },
  };
}
