import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import { riyadhToday } from '../../../../shared/dates.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import { parseVoidReason, parseVoucher, VOID_REASON_ERROR } from '../../../../shared/schemas/vouchers.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import { kysely } from '../../db/kysely.ts';
import { nextDocumentNumber } from '../../db/sequences.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { recordAudit, type Actor } from '../audit/service.ts';
import { shiftForCashVoucher } from '../shifts/service.ts';
import * as repo from './repository.ts';

/**
 * Cash vouchers (R2.4b): receipts (RCV-) and payments (PAY-) outside sales
 * and purchases. Same rules, numbers, codes and responses as before (R1.8),
 * plus the owner's date rules (see shared/schemas/vouchers.ts). Vouchers are
 * never deleted; a void keeps who, when and why.
 */
export const lists = {
  vouchers: () => repo.vouchers.list(kysely),
};

export async function createVoucher(raw: Raw, actor: Actor): Promise<number> {
  const today = riyadhToday();
  const input = valueOrThrow(parseVoucher(raw, today));
  // Number and row in one transaction (R1.8): no duplicates, no gaps on failure.
  return withTransaction(async (trx) => {
    // A cash voucher dated within the open shift is money in or out of its
    // drawer (owner, 2026-12-16, decision 5) and counts on the day the shift was
    // opened, also after midnight (owner, 2026-12-23). An earlier date, a bank
    // voucher or no open shift: in no drawer, dated as typed, never refused for it.
    const shift = await shiftForCashVoucher(trx, input);
    const voucherDate = shift?.business_date ?? input.voucher_date;
    const voucherNumber = await nextDocumentNumber(trx, input.voucher_type === 'receipt' ? 'RCV' : 'PAY');
    const createdAt = new Date().toISOString();
    const id = await repo.vouchers.insert(trx, {
      ...input,
      voucher_date: voucherDate,
      voucher_number: voucherNumber,
      created_at: createdAt,
      created_by: actor.user.id,
      shift_id: shift?.id ?? null,
    });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.VOUCHER,
        entityId: id,
        entityRef: voucherNumber,
        details: {
          voucher_type: input.voucher_type,
          payment_channel: input.payment_channel,
          amount: input.amount,
          party_name: input.party_name,
          voucher_date: voucherDate,
        },
      },
      createdAt
    );
    return id;
  });
}

/** Checked in the legacy order: id, reason, exists, not already void. */
export async function voidVoucher(id: number, raw: Raw, actor: Actor): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new AppError(400, 'INVALID_ID', 'Invalid voucher ID.');
  const reason = parseVoidReason(raw);
  if (!reason.ok) throw new AppError(400, 'VOID_REASON_REQUIRED', VOID_REASON_ERROR, { field: 'reason' });

  await withTransaction(async (trx) => {
    // Locked (R3.3): of two voids at the same moment, one wins.
    const voucher = await repo.vouchers.findById(trx, id, { forUpdate: true });
    if (!voucher) throw new NotFoundError('NOT_FOUND', 'Voucher not found.');
    if (voucher.status === 'void') throw new ConflictError('ALREADY_VOID', 'This voucher is already void.');
    const at = new Date().toISOString();
    await repo.vouchers.void(trx, id, reason.value, at, actor.user.id);
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.VOUCHER_VOID,
        entityId: id,
        entityRef: voucher.voucher_number,
        details: { reason: reason.value, amount: voucher.amount, voucher_type: voucher.voucher_type },
      },
      at
    );
  });
}

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  page: (page: PageRequest) => repo.vouchers.list(kysely, page.pageSize, page.offset),
  count: () => repo.vouchers.count(kysely),
  one: (id: number) => repo.vouchers.findById(kysely, id),
};
