import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { parseSupplier } from '../../../../shared/schemas/parties.ts';
import { type PageRequest } from '../../../../shared/schemas/pagination.ts';
import { kysely } from '../../db/kysely.ts';
import { withTransaction } from '../../db/transaction.ts';
import { NotFoundError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import * as repo from './repository.ts';

/**
 * Suppliers (R2.4b). Same rules and messages as before (R1.10). Purchases
 * still read a supplier through the legacy route until the purchases module
 * moves (next in R2.4b).
 */
const supplierNotFound = () => new NotFoundError('SUPPLIER_NOT_FOUND', 'Supplier not found.');

export const lists = {
  suppliers: () => repo.suppliers.list(kysely),
};

export async function createSupplier(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseSupplier(raw));
  return withTransaction(async (trx) => {
    const id = await repo.suppliers.insert(trx, { ...input, created_at: new Date().toISOString() });
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SUPPLIER_CREATE, entityId: id, entityRef: input.name_ar, details: { ...input } });
    return id;
  });
}

/** Fields not sent keep their value. */
export async function updateSupplier(id: number, raw: Raw, actor: Actor): Promise<void> {
  const existing = await repo.suppliers.findById(kysely, id);
  if (!existing) throw supplierNotFound();
  const input = valueOrThrow(parseSupplier(raw, existing));
  await withTransaction(async (trx) => {
    await repo.suppliers.update(trx, id, input);
    const changes = changesBetween(existing, input, SUPPLIER_FIELDS);
    if (Object.keys(changes).length > 0) {
      await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SUPPLIER_UPDATE, entityId: id, entityRef: input.name_ar, details: { changes } });
    }
  });
}

const SUPPLIER_FIELDS = ['name_ar', 'name_en', 'vat_number', 'cr_number', 'phone', 'email', 'address_ar'] as const;

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  page: (page: PageRequest) => repo.suppliers.list(kysely, page.pageSize, page.offset),
  count: () => repo.suppliers.count(kysely),
  one: (id: number) => repo.suppliers.findById(kysely, id),
};
