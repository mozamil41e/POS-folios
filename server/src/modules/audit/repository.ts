import { riyadhDayEndUtc, riyadhDayStartUtc } from '../../../../shared/dates.ts';
import type { AuditFilter } from '../../../../shared/schemas/audit.ts';
import type { AuditLogEntry } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * The audit log (R3.4). Rows are only ever added: this file has no update
 * or delete, and must never get one.
 */
export interface NewAuditLog {
  created_at: string;
  user_id: number;
  action: string;
  entity_type: string;
  entity_id: number | null;
  entity_ref: string;
  details: string;
  request_id: string;
}

export async function insert(q: Executor, row: NewAuditLog): Promise<void> {
  await q.insertInto('audit_logs').values(row).execute();
}

function filtered(q: Executor, filter: AuditFilter) {
  return q
    .selectFrom('audit_logs as a')
    .$if(filter.from !== undefined, (qb) => qb.where('a.created_at', '>=', riyadhDayStartUtc(filter.from ?? '')))
    // "to" includes that whole Riyadh day.
    .$if(filter.to !== undefined, (qb) => qb.where('a.created_at', '<', riyadhDayEndUtc(filter.to ?? '')))
    .$if(filter.userId !== undefined, (qb) => qb.where('a.user_id', '=', filter.userId ?? 0))
    .$if(filter.action !== undefined, (qb) => qb.where('a.action', '=', filter.action ?? ''))
    .$if(filter.entityType !== undefined, (qb) => qb.where('a.entity_type', '=', filter.entityType ?? ''))
    .$if(filter.entityId !== undefined, (qb) => qb.where('a.entity_id', '=', filter.entityId ?? 0));
}

function parsedDetails(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? { ...value } : { value };
}

/** Newest first; the user's current name comes with each row (users are never deleted once they have rows here). */
export async function list(q: Executor, filter: AuditFilter, limit: number, offset: number): Promise<AuditLogEntry[]> {
  const rows = await filtered(q, filter)
    .innerJoin('users as u', 'u.id', 'a.user_id')
    .select([
      'a.id',
      'a.created_at',
      'a.user_id',
      'u.full_name as user_name',
      'a.action',
      'a.entity_type',
      'a.entity_id',
      'a.entity_ref',
      'a.details',
      'a.request_id',
    ])
    .orderBy('a.id', 'desc')
    .limit(limit)
    .offset(offset)
    .execute();
  return rows.map((row) => ({ ...row, details: parsedDetails(row.details) }));
}

export async function count(q: Executor, filter: AuditFilter): Promise<number> {
  const row = await filtered(q, filter).select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow();
  return Number(row.n);
}

/** Whether the user appears anywhere a deletion would erase who did what (owner's option 1a). */
export async function userHasRecords(q: Executor, userId: number): Promise<boolean> {
  const checks = [
    q.selectFrom('audit_logs').select('id').where('user_id', '=', userId).limit(1),
    q.selectFrom('invoices').select('id').where('created_by', '=', userId).limit(1),
    q.selectFrom('purchases').select('id').where((eb) => eb.or([eb('created_by', '=', userId), eb('voided_by', '=', userId)])).limit(1),
    q.selectFrom('vouchers').select('id').where((eb) => eb.or([eb('created_by', '=', userId), eb('voided_by', '=', userId)])).limit(1),
    q.selectFrom('stock_movements').select('id').where('created_by', '=', userId).limit(1),
    // Production batches (owner, 2026-12-13): who made or voided one.
    q.selectFrom('production_batches').select('id').where((eb) => eb.or([eb('created_by', '=', userId), eb('voided_by', '=', userId)])).limit(1),
    // Shifts (owner, 2026-12-16): who opened or closed one, or took cash out of or put it into the drawer.
    q.selectFrom('shifts').select('id').where((eb) => eb.or([eb('opened_by', '=', userId), eb('closed_by', '=', userId)])).limit(1),
    q.selectFrom('shift_cash_movements').select('id').where('created_by', '=', userId).limit(1),
  ];
  for (const check of checks) {
    if (await check.executeTakeFirst()) return true;
  }
  return false;
}
