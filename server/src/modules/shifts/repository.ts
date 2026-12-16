import { DOCUMENT_TYPES, SHIFT_MOVEMENT_KINDS, SHIFT_STATUSES, VOUCHER_TYPES } from '../../../../shared/constants.ts';
import type { ShiftFilter } from '../../../../shared/schemas/shifts.ts';
import type { ShiftCashMovement, ShiftMovementKind, ShiftStatus } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Shifts data access (owner, 2026-12-16). Named columns, never SELECT *.
 * A shift is never deleted; once closed, only its note changes.
 */
const SHIFT_COLUMNS = [
  'id',
  'shift_number',
  'status',
  'business_date',
  'opened_at',
  'opened_by',
  'opening_float',
  'closed_at',
  'closed_by',
  'counted_cash',
  'expected_cash',
  'cash_difference',
  'card_terminal_total',
  'card_expected',
  'card_difference',
  'sales_count',
  'returns_count',
  'sales_total',
  'returns_total',
  'discount_total',
  'cash_sales',
  'cash_returns',
  'card_sales',
  'card_returns',
  'cash_receipts',
  'cash_payments',
  'withdrawals',
  'deposits',
  'notes',
] as const;

const MOVEMENT_COLUMNS = ['id', 'shift_id', 'kind', 'amount', 'reason', 'created_at', 'created_by'] as const;

/** `{ forUpdate: true }` inside a transaction when the row decides a write (R3.3). */
export interface ReadOptions {
  forUpdate?: boolean;
}

/** A shift as stored, with each figure as the close kept it (zero while open). */
export interface StoredShift {
  id: number;
  shift_number: string;
  status: ShiftStatus;
  business_date: string;
  opened_at: string;
  opened_by: number;
  opening_float: number;
  closed_at: string | null;
  closed_by: number | null;
  counted_cash: number | null;
  expected_cash: number | null;
  cash_difference: number | null;
  card_terminal_total: number | null;
  card_expected: number | null;
  card_difference: number | null;
  sales_count: number;
  returns_count: number;
  sales_total: number;
  returns_total: number;
  discount_total: number;
  cash_sales: number;
  cash_returns: number;
  card_sales: number;
  card_returns: number;
  cash_receipts: number;
  cash_payments: number;
  withdrawals: number;
  deposits: number;
  notes: string;
}

/** What the documents linked to a shift add up to, unrounded (the service rounds once). */
export interface ShiftSums {
  sales_count: number;
  returns_count: number;
  sales_total: number;
  returns_total: number;
  sales_discount: number;
  returns_discount: number;
  cash_sales: number;
  cash_returns: number;
  card_sales: number;
  card_returns: number;
  cash_receipts: number;
  cash_payments: number;
  withdrawals: number;
  deposits: number;
}

export type ClosedValues = Omit<StoredShift, 'id' | 'shift_number' | 'status' | 'business_date' | 'opened_at' | 'opened_by' | 'opening_float' | 'notes'> & {
  closed_at: string;
  closed_by: number;
  counted_cash: number;
};

function typed<T extends { status: string }>(row: T): Omit<T, 'status'> & { status: ShiftStatus } {
  return { ...row, status: row.status === SHIFT_STATUSES.CLOSED ? SHIFT_STATUSES.CLOSED : SHIFT_STATUSES.OPEN };
}

const movementKind = (kind: string): ShiftMovementKind =>
  kind === SHIFT_MOVEMENT_KINDS.DEPOSIT ? SHIFT_MOVEMENT_KINDS.DEPOSIT : SHIFT_MOVEMENT_KINDS.WITHDRAWAL;

/** Users' current names, one query for all the ids. */
export async function namesOf(q: Executor, ids: ReadonlyArray<number | null>): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter((id): id is number => id !== null))];
  if (unique.length === 0) return new Map();
  const users = await q.selectFrom('users').select(['id', 'full_name']).where('id', 'in', unique).execute();
  return new Map(users.map((u) => [u.id, u.full_name]));
}

export const shifts = {
  /** The open shift, found on its unique key (at most one). Locked when it decides a write. */
  async findOpen(q: Executor, options: ReadOptions = {}): Promise<StoredShift | undefined> {
    const row = await q
      .selectFrom('shifts')
      .select(SHIFT_COLUMNS)
      .where('open_slot', '=', 1)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? typed(row) : undefined;
  },

  async findById(q: Executor, id: number, options: ReadOptions = {}): Promise<StoredShift | undefined> {
    const row = await q
      .selectFrom('shifts')
      .select(SHIFT_COLUMNS)
      .where('id', '=', id)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? typed(row) : undefined;
  },

  /** Newest first; from and to are the Riyadh days the shifts were opened. */
  async page(q: Executor, filter: ShiftFilter, limit: number, offset: number): Promise<StoredShift[]> {
    const rows = await q
      .selectFrom('shifts')
      .select(SHIFT_COLUMNS)
      .$if(Boolean(filter.from), (qb) => qb.where('business_date', '>=', filter.from ?? ''))
      .$if(Boolean(filter.to), (qb) => qb.where('business_date', '<=', filter.to ?? ''))
      .orderBy('id', 'desc')
      .limit(limit)
      .offset(offset)
      .execute();
    return rows.map(typed);
  },

  async count(q: Executor, filter: ShiftFilter): Promise<number> {
    const row = await q
      .selectFrom('shifts')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .$if(Boolean(filter.from), (qb) => qb.where('business_date', '>=', filter.from ?? ''))
      .$if(Boolean(filter.to), (qb) => qb.where('business_date', '<=', filter.to ?? ''))
      .executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  async insert(
    q: Executor,
    values: { shift_number: string; business_date: string; opened_at: string; opened_by: number; opening_float: number }
  ): Promise<number> {
    const result = await q
      .insertInto('shifts')
      .values({ ...values, status: SHIFT_STATUSES.OPEN })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  async close(q: Executor, id: number, values: ClosedValues): Promise<void> {
    await q
      .updateTable('shifts')
      .set({ ...values, status: SHIFT_STATUSES.CLOSED })
      .where('id', '=', id)
      .execute();
  },

  async setNotes(q: Executor, id: number, notes: string): Promise<void> {
    await q.updateTable('shifts').set({ notes }).where('id', '=', id).execute();
  },

  /**
   * What the documents linked to the shift add up to: its sales and credit
   * notes, its active cash vouchers (only cash ones are ever linked) and its
   * withdrawals and deposits. `lock` (the close) reads them with FOR UPDATE:
   * the latest committed rows, whatever the transaction saw before, and none
   * changing until the close is saved.
   */
  async sums(q: Executor, shiftId: number, lock = false): Promise<ShiftSums> {
    const documents = await q
      .selectFrom('invoices')
      .select((eb) => [
        'invoice_type_code',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('grand_total').as('total'),
        eb.fn.sum<number>('discount_total').as('discount'),
        eb.fn.sum<number>('cash_amount').as('cash'),
        eb.fn.sum<number>('card_amount').as('card'),
      ])
      .where('shift_id', '=', shiftId)
      .groupBy('invoice_type_code')
      .$if(lock, (qb) => qb.forUpdate())
      .execute();
    const vouchers = await q
      .selectFrom('vouchers')
      .select((eb) => ['voucher_type', eb.fn.sum<number>('amount').as('amount')])
      .where('shift_id', '=', shiftId)
      .where('status', '=', 'active')
      .where('payment_channel', '=', 'cash')
      .groupBy('voucher_type')
      .$if(lock, (qb) => qb.forUpdate())
      .execute();
    const movements = await q
      .selectFrom('shift_cash_movements')
      .select((eb) => ['kind', eb.fn.sum<number>('amount').as('amount')])
      .where('shift_id', '=', shiftId)
      .groupBy('kind')
      .$if(lock, (qb) => qb.forUpdate())
      .execute();

    const sale = documents.find((d) => d.invoice_type_code === DOCUMENT_TYPES.SALES_INVOICE);
    const credit = documents.find((d) => d.invoice_type_code === DOCUMENT_TYPES.CREDIT_NOTE);
    const voucher = (type: string) => Number(vouchers.find((v) => v.voucher_type === type)?.amount ?? 0);
    const movement = (kind: string) => Number(movements.find((m) => m.kind === kind)?.amount ?? 0);
    return {
      sales_count: Number(sale?.count ?? 0),
      returns_count: Number(credit?.count ?? 0),
      sales_total: Number(sale?.total ?? 0),
      returns_total: Number(credit?.total ?? 0),
      sales_discount: Number(sale?.discount ?? 0),
      returns_discount: Number(credit?.discount ?? 0),
      cash_sales: Number(sale?.cash ?? 0),
      cash_returns: Number(credit?.cash ?? 0),
      card_sales: Number(sale?.card ?? 0),
      card_returns: Number(credit?.card ?? 0),
      cash_receipts: voucher(VOUCHER_TYPES.RECEIPT),
      cash_payments: voucher(VOUCHER_TYPES.PAYMENT),
      withdrawals: movement(SHIFT_MOVEMENT_KINDS.WITHDRAWAL),
      deposits: movement(SHIFT_MOVEMENT_KINDS.DEPOSIT),
    };
  },
};

export const movements = {
  async insert(
    q: Executor,
    values: { shift_id: number; kind: ShiftMovementKind; amount: number; reason: string; created_at: string; created_by: number }
  ): Promise<number> {
    const result = await q.insertInto('shift_cash_movements').values(values).executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  /** A shift's withdrawals and deposits, oldest first, with who recorded each. */
  async list(q: Executor, shiftId: number): Promise<ShiftCashMovement[]> {
    const rows = await q
      .selectFrom('shift_cash_movements')
      .select(MOVEMENT_COLUMNS)
      .where('shift_id', '=', shiftId)
      .orderBy('id', 'asc')
      .execute();
    const names = await namesOf(
      q,
      rows.map((r) => r.created_by)
    );
    return rows.map((r) => ({ ...r, kind: movementKind(r.kind), created_by_name: names.get(r.created_by) ?? '' }));
  },
};
