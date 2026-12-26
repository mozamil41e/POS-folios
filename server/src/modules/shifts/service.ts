import { AUDIT_ACTIONS, SHIFT_STATUSES } from '../../../../shared/constants.ts';
import { riyadhDate } from '../../../../shared/dates.ts';
import { roundMoney } from '../../../../shared/money.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import { parseCloseShift, parseOpenShift, parseShiftMovement, parseShiftNote, type ShiftFilter } from '../../../../shared/schemas/shifts.ts';
import { shiftHasEnded } from '../../../../shared/shifts.ts';
import type { AuthUser, Shift, ShiftDetails, ShiftFigures } from '../../../../shared/types.ts';
import { isDuplicateKey } from '../../db/errors.ts';
import { kysely, type Executor } from '../../db/kysely.ts';
import { nextDocumentNumber } from '../../db/sequences.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import * as settingsRepo from '../settings/repository.ts';
import * as repo from './repository.ts';

/**
 * Shifts (owner, 2026-12-16, at the restaurant manager's request; decisions
 * 1–8 all (a)). One drawer and one till: at most one shift is open, in the
 * name of whoever opened it (the database refuses a second one too).
 *
 * - Nothing is sold or returned without an open shift: the sales module asks
 *   requireOpenShift() inside its transaction, which locks the shift's row, so
 *   a sale and the close never cross: a sale saved before the close counts in
 *   it, one after it is refused.
 * - A shift goes on past midnight, and everything in it counts on the day it
 *   was opened (owner, 2026-12-23): its sales, credit notes and cash vouchers
 *   take its business_date, so a day's reports add up to its shifts.
 *   created_at stays the real moment, as printed on the receipt.
 * - A cash voucher dated from the day the shift was opened to today goes into
 *   the open shift (shiftForCashVoucher); an earlier date, a bank voucher, or
 *   no open shift: in no drawer.
 * - The close is a blind count: the cashier types what is in the drawer before
 *   the expected amount is shown (the open shift's figures go only to
 *   shifts.manage). The close keeps every figure as it was, so a voucher voided
 *   later never changes a closed shift; afterwards only the manager's note
 *   changes.
 */

const SHIFT_REQUIRED = 'Open a shift from the till first: nothing is sold or returned without one.';

/**
 * A shift that has ended (shiftHasEnded) takes no sale, credit note or cash
 * voucher until the cashier counts it, closes it and opens a new one; its
 * withdrawals, deposits and close still work. The settings' midnight close
 * (owner, 2026-12-20, off by default) ends it at midnight, so every shift stays
 * inside one calendar day. With it off, the shift goes on through the night, its
 * documents counting on the day it was opened, until 12 noon (owner, 2026-12-23).
 */
async function closesAtMidnight(q: Executor): Promise<boolean> {
  const settings = await settingsRepo.settings.get(q);
  return settings?.shift_midnight_close === 1;
}

const hasEnded = async (q: Executor, shift: repo.StoredShift): Promise<boolean> =>
  shift.status === SHIFT_STATUSES.OPEN && shiftHasEnded(shift.business_date, await closesAtMidnight(q));

/** What a document made in a shift keeps of it: its id, and the day it counts on (the day the shift was opened). */
export interface DocumentShift {
  id: number;
  business_date: string;
}

/** The open shift, locked until the caller's transaction ends; 409 SHIFT_REQUIRED without one, SHIFT_EXPIRED when it has ended. */
export async function requireOpenShift(trx: Executor): Promise<DocumentShift> {
  const open = await repo.shifts.findOpen(trx, { forUpdate: true });
  if (!open) throw new ConflictError('SHIFT_REQUIRED', SHIFT_REQUIRED);
  if (await hasEnded(trx, open)) {
    throw new ConflictError('SHIFT_EXPIRED', `The day of shift ${open.shift_number} is over: close it and open a new one.`, { shift_number: open.shift_number });
  }
  return { id: open.id, business_date: open.business_date };
}

/**
 * The shift a new voucher belongs to (decision 5): a cash voucher dated from
 * the day the shift was opened to today (Riyadh; one day before midnight, both
 * days after it, owner 2026-12-23) goes into the open shift, locked like a
 * sale; anything else, no open shift, or one that has ended (it is counted as
 * it was), into none. The caller dates it on the shift's day.
 */
export async function shiftForCashVoucher(trx: Executor, voucher: { payment_channel: string; voucher_date: string }): Promise<DocumentShift | null> {
  if (voucher.payment_channel !== 'cash') return null;
  const open = await repo.shifts.findOpen(trx, { forUpdate: true });
  if (!open || voucher.voucher_date < open.business_date) return null;
  if (await hasEnded(trx, open)) return null;
  return { id: open.id, business_date: open.business_date };
}

/** The figures from what the shift's documents add up to, each rounded once. */
function figuresFrom(openingFloat: number, sums: repo.ShiftSums): ShiftFigures {
  const r = roundMoney;
  const cash = {
    sales: r(sums.cash_sales),
    returns: r(sums.cash_returns),
    receipts: r(sums.cash_receipts),
    payments: r(sums.cash_payments),
    withdrawals: r(sums.withdrawals),
    deposits: r(sums.deposits),
  };
  return {
    sales_count: sums.sales_count,
    returns_count: sums.returns_count,
    sales_total: r(sums.sales_total),
    returns_total: r(sums.returns_total),
    discount_total: r(sums.sales_discount - sums.returns_discount),
    cash_sales: cash.sales,
    cash_returns: cash.returns,
    card_sales: r(sums.card_sales),
    card_returns: r(sums.card_returns),
    cash_receipts: cash.receipts,
    cash_payments: cash.payments,
    withdrawals: cash.withdrawals,
    deposits: cash.deposits,
    expected_cash: r(openingFloat + cash.sales - cash.returns + cash.receipts - cash.payments - cash.withdrawals + cash.deposits),
    card_expected: r(sums.card_sales - sums.card_returns),
  };
}

/** The figures the close kept. */
function storedFigures(shift: repo.StoredShift): ShiftFigures {
  return {
    sales_count: shift.sales_count,
    returns_count: shift.returns_count,
    sales_total: shift.sales_total,
    returns_total: shift.returns_total,
    discount_total: shift.discount_total,
    cash_sales: shift.cash_sales,
    cash_returns: shift.cash_returns,
    card_sales: shift.card_sales,
    card_returns: shift.card_returns,
    cash_receipts: shift.cash_receipts,
    cash_payments: shift.cash_payments,
    withdrawals: shift.withdrawals,
    deposits: shift.deposits,
    expected_cash: shift.expected_cash ?? 0,
    card_expected: shift.card_expected ?? 0,
  };
}

/** A closed shift's kept figures; an open one's computed now, or null when the reader counts blind. */
async function figuresOf(q: Executor, shift: repo.StoredShift, canSee: boolean): Promise<ShiftFigures | null> {
  if (shift.status === SHIFT_STATUSES.CLOSED) return storedFigures(shift);
  if (!canSee) return null;
  return figuresFrom(shift.opening_float, await repo.shifts.sums(q, shift.id));
}

async function toShifts(q: Executor, rows: readonly repo.StoredShift[], canSeeOpen: boolean): Promise<Shift[]> {
  const names = await repo.namesOf(
    q,
    rows.flatMap((r) => [r.opened_by, r.closed_by])
  );
  const shifts: Shift[] = [];
  for (const row of rows) {
    shifts.push({
      id: row.id,
      shift_number: row.shift_number,
      status: row.status,
      business_date: row.business_date,
      opened_at: row.opened_at,
      opened_by: row.opened_by,
      opened_by_name: names.get(row.opened_by) ?? '',
      opening_float: row.opening_float,
      closed_at: row.closed_at,
      closed_by: row.closed_by,
      closed_by_name: row.closed_by === null ? null : (names.get(row.closed_by) ?? ''),
      counted_cash: row.counted_cash,
      cash_difference: row.cash_difference,
      card_terminal_total: row.card_terminal_total,
      card_difference: row.card_difference,
      notes: row.notes,
      expired: await hasEnded(q, row),
      figures: await figuresOf(q, row, canSeeOpen),
    });
  }
  return shifts;
}

/** May see an open shift's figures as they stand (the cashier counts blind). */
export const canManage = (user: AuthUser): boolean => user.permissions.includes('shifts.manage');

function validId(id: number): number {
  if (!Number.isInteger(id) || id <= 0) throw new AppError(400, 'INVALID_ID', 'Invalid shift ID.');
  return id;
}

const notFound = () => new NotFoundError('SHIFT_NOT_FOUND', 'Shift not found.');
const closedAlready = (number: string) => new ConflictError('SHIFT_CLOSED', `Shift ${number} is already closed.`);

export const reads = {
  /** The open shift or null; its figures only for shifts.manage (the cashier counts blind). */
  async current(user: AuthUser): Promise<Shift | null> {
    const open = await repo.shifts.findOpen(kysely);
    if (!open) return null;
    const [shift] = await toShifts(kysely, [open], canManage(user));
    return shift ?? null;
  },

  /** For shifts.manage: newest first, the open one with its figures as they stand now. */
  page: async (filter: ShiftFilter, page: PageRequest): Promise<Shift[]> =>
    toShifts(kysely, await repo.shifts.page(kysely, filter, page.pageSize, page.offset), true),

  count: (filter: ShiftFilter) => repo.shifts.count(kysely, filter),

  /** One shift with its withdrawals and deposits; `canSeeOpen` false hides an open shift's figures. */
  async details(id: number, canSeeOpen = true): Promise<ShiftDetails> {
    const row = await repo.shifts.findById(kysely, validId(id));
    if (!row) throw notFound();
    const [shift] = await toShifts(kysely, [row], canSeeOpen);
    if (!shift) throw notFound();
    return { ...shift, movements: await repo.movements.list(kysely, row.id) };
  },
};

/** Opens the drawer's shift with the float the cashier counted (409 SHIFT_ALREADY_OPEN when one is open). */
export async function openShift(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseOpenShift(raw));
  const alreadyOpen = (number?: string) =>
    new ConflictError('SHIFT_ALREADY_OPEN', number ? `Shift ${number} is still open: close it first.` : 'A shift is still open: close it first.', number ? { shift_number: number } : {});
  try {
    return await withTransaction(async (trx) => {
      // Locked: of two openings at the same moment, the second waits and finds the first.
      const open = await repo.shifts.findOpen(trx, { forUpdate: true });
      if (open) throw alreadyOpen(open.shift_number);
      const now = new Date();
      const openedAt = now.toISOString();
      const shiftNumber = await nextDocumentNumber(trx, 'SHF');
      const id = await repo.shifts.insert(trx, {
        shift_number: shiftNumber,
        business_date: riyadhDate(now),
        opened_at: openedAt,
        opened_by: actor.user.id,
        opening_float: input.opening_float,
      });
      await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SHIFT_OPEN, entityId: id, entityRef: shiftNumber, details: { opening_float: input.opening_float } }, openedAt);
      return id;
    });
  } catch (err) {
    // The database's own guard (one open slot) caught what the lock did not.
    if (isDuplicateKey(err, 'uq_shifts_open_slot')) throw alreadyOpen();
    throw err;
  }
}

/** Closes the shift with the cash counted and, if typed, the card terminal's total; keeps every figure. */
export async function closeShift(id: number, raw: Raw, actor: Actor): Promise<number> {
  validId(id);
  const input = valueOrThrow(parseCloseShift(raw));
  return withTransaction(async (trx) => {
    // The same row every sale locks: a sale being saved now finishes first and counts here.
    const shift = await repo.shifts.findById(trx, id, { forUpdate: true });
    if (!shift) throw notFound();
    if (shift.status === SHIFT_STATUSES.CLOSED) throw closedAlready(shift.shift_number);
    const figures = figuresFrom(shift.opening_float, await repo.shifts.sums(trx, id, true));
    const cashDifference = roundMoney(input.counted_cash - figures.expected_cash);
    const cardDifference = input.card_terminal_total === null ? null : roundMoney(input.card_terminal_total - figures.card_expected);
    const closedAt = new Date().toISOString();
    await repo.shifts.close(trx, id, {
      closed_at: closedAt,
      closed_by: actor.user.id,
      counted_cash: input.counted_cash,
      cash_difference: cashDifference,
      card_terminal_total: input.card_terminal_total,
      card_difference: cardDifference,
      ...figures,
    });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.SHIFT_CLOSE,
        entityId: id,
        entityRef: shift.shift_number,
        details: {
          expected_cash: figures.expected_cash,
          counted_cash: input.counted_cash,
          cash_difference: cashDifference,
          card_expected: figures.card_expected,
          card_terminal_total: input.card_terminal_total,
          card_difference: cardDifference,
        },
      },
      closedAt
    );
    return id;
  });
}

/** Cash taken out of the drawer or put in, on the open shift (decision 7): not a voucher, never an expense. */
export async function addCashMovement(id: number, raw: Raw, actor: Actor): Promise<number> {
  validId(id);
  const input = valueOrThrow(parseShiftMovement(raw));
  return withTransaction(async (trx) => {
    // Locked like a sale: never on a shift being closed.
    const shift = await repo.shifts.findById(trx, id, { forUpdate: true });
    if (!shift) throw notFound();
    if (shift.status === SHIFT_STATUSES.CLOSED) throw closedAlready(shift.shift_number);
    const createdAt = new Date().toISOString();
    const movementId = await repo.movements.insert(trx, { shift_id: id, ...input, created_at: createdAt, created_by: actor.user.id });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.SHIFT_CASH_MOVEMENT,
        entityId: id,
        entityRef: shift.shift_number,
        details: { movement: input.kind, amount: input.amount, reason: input.reason },
      },
      createdAt
    );
    return movementId;
  });
}

/** The manager's note, on any shift; the figures never change. Nothing is logged when it is the same. */
export async function updateShift(id: number, raw: Raw, actor: Actor): Promise<void> {
  validId(id);
  const input = valueOrThrow(parseShiftNote(raw));
  await withTransaction(async (trx) => {
    const shift = await repo.shifts.findById(trx, id, { forUpdate: true });
    if (!shift) throw notFound();
    const changes = changesBetween(shift, input, ['notes']);
    if (Object.keys(changes).length === 0 || input.notes === undefined) return;
    await repo.shifts.setNotes(trx, id, input.notes);
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.SHIFT_UPDATE, entityId: id, entityRef: shift.shift_number, details: changes });
  });
}
