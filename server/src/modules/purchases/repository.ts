import { WORKSPACE_LIST_LIMIT } from '../../../../shared/constants.ts';
import { PAYMENT_STATUSES } from '../../../../shared/schemas/purchases.ts';
import type { Purchase, PurchaseItem, PurchasePaymentStatus } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Purchases data access (R2.4b), moved from src/server/db.ts. Named columns,
 * never SELECT *; the lines of a list come in one query (it used to be one
 * query per purchase). Purchases are never deleted: they are voided
 * (owner, 2026-12-12), keeping who, when and why.
 */
const PURCHASE_COLUMNS = [
  'id',
  'purchase_number',
  'supplier_id',
  'supplier_name',
  'supplier_vat',
  'supplier_invoice_no',
  'payment_status',
  'paid_amount',
  'subtotal',
  'vat_total',
  'grand_total',
  'notes',
  'received_at',
  'created_at',
  'status',
  'void_reason',
  'voided_at',
  'voided_by',
] as const;

const ITEM_COLUMNS = [
  'id',
  'purchase_id',
  'product_id',
  'sku',
  'name_ar',
  'name_en',
  'qty',
  'unit_cost',
  'tax_rate',
  'line_subtotal',
  'line_vat',
  'line_total',
] as const;

/** Stored statuses are always valid; anything else reads as paid, the legacy default. */
function paymentStatus(value: string): PurchasePaymentStatus {
  return PAYMENT_STATUSES.find((s) => s === value) ?? 'paid';
}

/** Who voided them, by their current name: one query for all the rows (as the lines). */
async function voidersOf(q: Executor, rows: ReadonlyArray<{ voided_by: number | null }>): Promise<Map<number, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.voided_by ? [r.voided_by] : [])))];
  if (ids.length === 0) return new Map();
  const users = await q.selectFrom('users').select(['id', 'full_name']).where('id', 'in', ids).execute();
  return new Map(users.map((u) => [u.id, u.full_name]));
}

/** A stored row as the API answers it (the CHECK constraints keep the statuses valid). */
function shaped<T extends { payment_status: string; status: string; voided_by: number | null }>(row: T, voiders: Map<number, string>) {
  return {
    ...row,
    payment_status: paymentStatus(row.payment_status),
    status: row.status === 'void' ? ('void' as const) : ('active' as const),
    voided_by_name: row.voided_by ? (voiders.get(row.voided_by) ?? null) : null,
  };
}

export interface NewPurchase {
  purchase_number: string;
  supplier_id: number;
  supplier_name: string;
  supplier_vat: string;
  supplier_invoice_no: string;
  payment_status: PurchasePaymentStatus;
  paid_amount: number;
  subtotal: number;
  vat_total: number;
  grand_total: number;
  notes: string;
  received_at: string;
  created_at: string;
  /** The Riyadh date it was received (R3.3). */
  business_date: string;
  /** Who recorded it (R3.4). */
  created_by: number;
}

/** `{ forUpdate: true }` inside a transaction when the row decides a write (R3.3). */
export interface ReadOptions {
  forUpdate?: boolean;
}

export type NewPurchaseItem = Omit<PurchaseItem, 'id'> & { purchase_id: number };

export const purchases = {
  /** The latest purchases with their lines, newest first (the limit goes with server-side reports in R6). */
  async list(q: Executor, limit = WORKSPACE_LIST_LIMIT, offset = 0): Promise<Purchase[]> {
    const rows = await q.selectFrom('purchases').select(PURCHASE_COLUMNS).orderBy('id', 'desc').limit(limit).offset(offset).execute();
    if (rows.length === 0) return [];
    const items = await q
      .selectFrom('purchase_items')
      .select(ITEM_COLUMNS)
      .where(
        'purchase_id',
        'in',
        rows.map((r) => r.id)
      )
      .orderBy('id', 'asc')
      .execute();
    const byPurchase = new Map<number, PurchaseItem[]>();
    for (const item of items) {
      const list = byPurchase.get(item.purchase_id) ?? [];
      list.push(item);
      byPurchase.set(item.purchase_id, list);
    }
    const voiders = await voidersOf(q, rows);
    return rows.map((r) => ({ ...shaped(r, voiders), items: byPurchase.get(r.id) ?? [] }));
  },

  async count(q: Executor): Promise<number> {
    const row = await q.selectFrom('purchases').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  /** One purchase with its lines (v1 reads). */
  async findWithItems(q: Executor, id: number): Promise<Purchase | undefined> {
    const purchase = await this.findById(q, id);
    if (!purchase) return undefined;
    return { ...purchase, items: await this.items(q, id) };
  },

  /** A purchase's lines, in the order entered. */
  async items(q: Executor, purchaseId: number): Promise<PurchaseItem[]> {
    return q.selectFrom('purchase_items').select(ITEM_COLUMNS).where('purchase_id', '=', purchaseId).orderBy('id', 'asc').execute();
  },

  async findById(q: Executor, id: number, options: ReadOptions = {}): Promise<Omit<Purchase, 'items'> | undefined> {
    const row = await q
      .selectFrom('purchases')
      .select(PURCHASE_COLUMNS)
      .where('id', '=', id)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? shaped(row, await voidersOf(q, [row])) : undefined;
  },

  async insert(q: Executor, values: NewPurchase): Promise<number> {
    const result = await q.insertInto('purchases').values(values).executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  async insertItem(q: Executor, values: NewPurchaseItem): Promise<void> {
    await q.insertInto('purchase_items').values(values).execute();
  },

  async setPayment(q: Executor, id: number, paidAmount: number, status: PurchasePaymentStatus): Promise<void> {
    await q.updateTable('purchases').set({ paid_amount: paidAmount, payment_status: status }).where('id', '=', id).execute();
  },

  async void(q: Executor, id: number, reason: string, at: string, userId: number): Promise<void> {
    await q.updateTable('purchases').set({ status: 'void', void_reason: reason, voided_at: at, voided_by: userId }).where('id', '=', id).execute();
  },

  /**
   * A product's latest line on an active purchase (by line id), outside one
   * purchase when `except` is given: what its cost goes back to when the purchase
   * that set it is voided. `forUpdate` inside the void's transaction (R3.3).
   */
  async latestActiveLine(
    q: Executor,
    productId: number,
    options: { except?: number; forUpdate?: boolean } = {}
  ): Promise<{ purchase_id: number; unit_cost: number } | undefined> {
    return q
      .selectFrom('purchase_items as pi')
      .innerJoin('purchases as p', 'p.id', 'pi.purchase_id')
      .select(['pi.purchase_id', 'pi.unit_cost'])
      .where('pi.product_id', '=', productId)
      .where('p.status', '=', 'active')
      .$if(options.except !== undefined, (qb) => qb.where('pi.purchase_id', '<>', options.except ?? 0))
      .orderBy('pi.id', 'desc')
      .limit(1)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
  },
};
