import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { parseCustomer } from '../../../../shared/schemas/parties.ts';
import { type PageRequest } from '../../../../shared/schemas/pagination.ts';
import { kysely } from '../../db/kysely.ts';
import { withTransaction } from '../../db/transaction.ts';
import { NotFoundError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import * as repo from './repository.ts';

/**
 * Customers (R2.4b): the buyers named on B2B (standard tax) invoices. Same
 * rules and messages as before (R1.10). The checkout still reads a customer
 * through the legacy route until the sales module moves.
 */
const customerNotFound = () => new NotFoundError('CUSTOMER_NOT_FOUND', 'Customer not found.');

export const lists = {
  customers: () => repo.customers.list(kysely),
};

export async function createCustomer(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseCustomer(raw));
  return withTransaction(async (trx) => {
    const id = await repo.customers.insert(trx, { ...input, created_at: new Date().toISOString() });
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.CUSTOMER_CREATE, entityId: id, entityRef: input.name_ar, details: { ...input } });
    return id;
  });
}

/** Fields not sent keep their value. */
export async function updateCustomer(id: number, raw: Raw, actor: Actor): Promise<void> {
  const existing = await repo.customers.findById(kysely, id);
  if (!existing) throw customerNotFound();
  const input = valueOrThrow(parseCustomer(raw, existing));
  await withTransaction(async (trx) => {
    await repo.customers.update(trx, id, input);
    const changes = changesBetween(existing, input, CUSTOMER_FIELDS);
    if (Object.keys(changes).length > 0) {
      await recordAudit(trx, actor, { action: AUDIT_ACTIONS.CUSTOMER_UPDATE, entityId: id, entityRef: input.name_ar, details: { changes } });
    }
  });
}

const CUSTOMER_FIELDS = ['name_ar', 'name_en', 'vat_number', 'cr_number', 'address_ar', 'phone'] as const;

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  page: (page: PageRequest) => repo.customers.list(kysely, page.pageSize, page.offset),
  count: () => repo.customers.count(kysely),
  one: (id: number) => repo.customers.findById(kysely, id),
};
