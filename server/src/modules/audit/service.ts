import type { Transaction } from 'kysely';
import type { AuditAction } from '../../../../shared/constants.ts';
import type { AuditFilter } from '../../../../shared/schemas/audit.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import type { AuthUser } from '../../../../shared/types.ts';
import { kysely, type Database, type Executor } from '../../db/kysely.ts';
import * as repo from './repository.ts';

/**
 * The audit trail (R3.4, owner 2026-11-29): who did what, when, and what
 * changed, for every financial or administrative change.
 *
 * A row is written with recordAudit() inside the change's own transaction:
 * if the change rolls back, so does its row, and a change that commits always
 * has one. Passwords, password hashes and tokens never go into `details`.
 */

/** Who makes the request: the signed-in user and the request id of the log line (actorOf() in middleware/auth.ts). */
export interface Actor {
  readonly user: AuthUser;
  readonly requestId: string;
}

export interface AuditEntry {
  action: AuditAction;
  /** The row the action is about (invoice, product, user...); null when there is none (settings, an import). */
  entityId: number | null;
  /** A document number or a name, for reading the log without looking anything up. */
  entityRef?: string;
  details?: Record<string, unknown>;
}

const ENTITY_REF_MAX = 200;
const REQUEST_ID_MAX = 64;

export async function recordAudit(
  trx: Transaction<Database>,
  actor: Actor,
  entry: AuditEntry,
  at: string = new Date().toISOString()
): Promise<void> {
  await repo.insert(trx, {
    created_at: at,
    user_id: actor.user.id,
    action: entry.action,
    entity_type: entry.action.slice(0, entry.action.indexOf('.')),
    entity_id: entry.entityId,
    entity_ref: (entry.entityRef ?? '').slice(0, ENTITY_REF_MAX),
    details: JSON.stringify(entry.details ?? {}),
    request_id: actor.requestId.slice(0, REQUEST_ID_MAX),
  });
}

export interface Change {
  from: unknown;
  to: unknown;
}

const comparable = (value: unknown) => (typeof value === 'object' && value !== null ? JSON.stringify(value) : value);

/**
 * The fields whose value differs between `before` and `after`, as
 * { field: { from, to } }; fields not in `after` did not change.
 */
export function changesBetween<T extends object>(
  before: T,
  after: Partial<T>,
  fields: ReadonlyArray<keyof T & string>
): Record<string, Change> {
  const changes: Record<string, Change> = {};
  for (const field of fields) {
    if (!(field in after)) continue;
    const from = before[field];
    const to = after[field];
    if (comparable(from) !== comparable(to)) changes[field] = { from, to };
  }
  return changes;
}

/** Whether deleting this user would erase who did something (owner's option 1a). */
export const userHasRecords = (q: Executor, userId: number) => repo.userHasRecords(q, userId);

/** GET /api/v1/audit-logs: one page, newest first, and the total. */
export const reads = {
  page: (filter: AuditFilter, page: PageRequest) => repo.list(kysely, filter, page.pageSize, page.offset),
  count: (filter: AuditFilter) => repo.count(kysely, filter),
};
