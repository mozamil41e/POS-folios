import { sql, type SelectQueryBuilder } from 'kysely';
import { WORKSPACE_LIST_LIMIT } from '../../../../shared/constants.ts';
import type { InvoiceFilter } from '../../../../shared/schemas/invoice-list.ts';
import { INVOICE_SUBTYPES, SALE_ORDER_TYPES, SALE_PAYMENT_METHODS, type HeldCartInput } from '../../../../shared/schemas/sales.ts';
import type { HeldCart, Invoice, InvoiceExportRow, InvoiceItem, InvoiceTypeCode } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';
import type { Database } from '../../db/schema.ts';

/**
 * Sales data access (R2.4b): invoices and credit notes (one table, told apart
 * by invoice_type_code), their lines, and held carts. Moved from
 * src/server/db.ts; named columns, never SELECT *. Invoices are never
 * deleted: a sale is reversed by a credit note.
 */
const INVOICE_COLUMNS = [
  'id',
  'uuid',
  'invoice_number',
  'invoice_type_code',
  'invoice_subtype',
  'payment_method',
  'cash_amount',
  'card_amount',
  'order_type',
  'customer_id',
  'customer_name',
  'customer_vat',
  'subtotal',
  'discount_total',
  'vat_total',
  'grand_total',
  'related_invoice_number',
  'created_at',
  'seller_name_ar',
  'seller_name_en',
  'seller_vat_number',
  'seller_cr_number',
  'seller_street_ar',
  'seller_building_no',
  'seller_city_ar',
  'seller_postal_code',
  'seller_country_code',
] as const;

const ITEM_COLUMNS = [
  'id',
  'invoice_id',
  'product_id',
  'sku',
  'name_ar',
  'name_en',
  'unit_ar',
  'qty',
  'unit_price',
  'discount',
  'tax_rate',
  'tax_category',
  'line_subtotal',
  'line_vat',
  'line_total',
] as const;

/** A document of the ledger's CSV file (R6.4): its header, without the seller copy or the lines. */
const EXPORT_COLUMNS = [
  'id',
  'invoice_number',
  'invoice_type_code',
  'created_at',
  'customer_name',
  'customer_vat',
  'payment_method',
  'order_type',
  'cash_amount',
  'card_amount',
  'subtotal',
  'discount_total',
  'vat_total',
  'grand_total',
  'related_invoice_number',
] as const;

const HELD_COLUMNS = ['id', 'label', 'items_json', 'discount', 'customer_id', 'invoice_subtype', 'order_type', 'created_at'] as const;

const DOCUMENT_CODES: readonly InvoiceTypeCode[] = ['388', '381', '383'];

type CodedRow = { invoice_type_code: string; invoice_subtype: string; payment_method: string; order_type: string | null };

/** A stored order type (the CHECK keeps it valid); null: not stated. */
const orderTypeOf = (value: string | null): Invoice['order_type'] => SALE_ORDER_TYPES.find((o) => o === value) ?? null;

/** Stored codes are always valid; the fallbacks are the legacy defaults. */
function typed<T extends CodedRow>(row: T): Omit<T, keyof CodedRow> & Pick<Invoice, keyof CodedRow> {
  return {
    ...row,
    invoice_type_code: DOCUMENT_CODES.find((c) => c === row.invoice_type_code) ?? '388',
    invoice_subtype: INVOICE_SUBTYPES.find((s) => s === row.invoice_subtype) ?? '0200000',
    payment_method: SALE_PAYMENT_METHODS.find((m) => m === row.payment_method) ?? 'cash',
    order_type: orderTypeOf(row.order_type),
  };
}

const TAX_CATEGORIES: ReadonlyArray<InvoiceItem['tax_category']> = ['S', 'Z', 'E'];

/** The stored VAT category of a line (S, Z or E; S is the legacy default). */
function typedItem<T extends { tax_category: string }>(row: T): Omit<T, 'tax_category'> & Pick<InvoiceItem, 'tax_category'> {
  return { ...row, tax_category: TAX_CATEGORIES.find((c) => c === row.tax_category) ?? 'S' };
}

/**
 * What is stored besides what the API returns: the Riyadh business date of
 * the document and the cost of each line at the moment of sale (R3.3), and
 * who issued it (R3.4). The cost never goes into a response (it would show
 * cost prices to users without that permission); only the credit note copies it.
 */
/** shift_id: the open shift, never copied from another document (owner, 2026-12-16). */
export type NewInvoice = Omit<Invoice, 'id' | 'items' | 'cashier_name'> & { business_date: string; created_by: number; shift_id: number };

/** An invoice as stored, without its lines or its cashier's name (internal reads, credit notes). */
export type StoredInvoice = Omit<Invoice, 'items' | 'cashier_name'>;

/** The invoice columns for a read that joins the cashier (owner, 2026-11-30). */
const READ_COLUMNS = INVOICE_COLUMNS.map((c) => `i.${c}` as const);

/**
 * Invoices as the screens show them: with the cashier's current name (who
 * issued it, R3.4's created_by), null on documents from before R3.4.
 */
const readInvoices = (q: Executor) =>
  q.selectFrom('invoices as i').leftJoin('users as u', 'u.id', 'i.created_by').select([...READ_COLUMNS, 'u.full_name as cashier_name']);
export type NewInvoiceItem = Omit<InvoiceItem, 'id'> & { invoice_id: number; unit_cost: number };
export type CostedInvoiceItem = InvoiceItem & { unit_cost: number };

/**
 * A whole document number, as the receipt prints it (INV-2026-00042): found
 * on its unique index at once, whatever the size of the table (owner's case:
 * a customer brings a receipt back). Numbers have five digits at least, so a
 * whole number is never a part of another one and this finds what a part
 * search would.
 */
const WHOLE_NUMBER = /^(INV|CN)-\d{4}-\d{5,}$/i;

/** LIKE's own characters taken literally (the backslash is MySQL's and MariaDB's escape). */
const likeText = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The invoices a list filter keeps (owner, 2026-12-05). The search is a part
 * of the number, the customer's name or VAT number, or the public link's id,
 * whatever the case typed. The codes are stored case-sensitive (utf8mb4_bin)
 * and always the same way, numbers in capitals (INV-, CN-) and ids from
 * randomUUID() in small letters, so the search is put in their case rather
 * than LOWER() run on every row (a quarter faster over a million). A part
 * matches anywhere, so the search reads the table; the dates narrow it on
 * their index.
 */
function matching<O>(invoices: SelectQueryBuilder<Database, 'invoices', O>, filter: InvoiceFilter): SelectQueryBuilder<Database, 'invoices', O> {
  let qb = invoices;
  if (filter.from) qb = qb.where('business_date', '>=', filter.from);
  if (filter.to) qb = qb.where('business_date', '<=', filter.to);
  if (filter.type) qb = qb.where('invoice_type_code', '=', filter.type);
  if (filter.payment) qb = qb.where('payment_method', '=', filter.payment);
  if (filter.q && WHOLE_NUMBER.test(filter.q)) {
    qb = qb.where('invoice_number', '=', filter.q.toUpperCase());
  } else if (filter.q) {
    const pattern = (text: string) => `%${likeText(text)}%`;
    const typed = pattern(filter.q);
    qb = qb.where((eb) =>
      eb.or([
        eb('invoice_number', 'like', pattern(filter.q?.toUpperCase() ?? '')),
        eb('customer_name', 'like', typed),
        eb('customer_vat', 'like', typed),
        eb('uuid', 'like', pattern(filter.q?.toLowerCase() ?? '')),
      ])
    );
  }
  return qb;
}

/** `{ forUpdate: true }` inside a transaction when the row decides a write (R3.3). */
export interface ReadOptions {
  forUpdate?: boolean;
}

export const invoices = {
  /**
   * Invoices and credit notes with their lines, newest first: the latest for
   * the workspace, or a page of those a filter keeps (GET /api/v1/invoices).
   */
  async list(q: Executor, limit = WORKSPACE_LIST_LIMIT, offset = 0, filter: InvoiceFilter = {}): Promise<Invoice[]> {
    // The page first, read backwards along the primary key; the cashier's name
    // is joined to its rows only. Joined first, MySQL 8+ hash-joins every
    // invoice before keeping the page: 3.9 s per sale with a million invoices,
    // 2 ms this way (measured 2026-12-01). A derived table with LIMIT is
    // never merged, on MySQL or MariaDB.
    //
    // With dates, the page goes by business day, then id: the same order (the
    // numbers follow the days), but read along the business_date index. By id
    // alone the database walks back from the latest invoice to the period
    // asked: 2.9 s for a month two years back over a million invoices, 1 ms
    // this way. Without dates, by id: the search then reads the table, and
    // through the date index it took twice as long (measured 2026-12-05).
    const byDay = filter.from !== undefined || filter.to !== undefined;
    const rows = await q
      .selectFrom((db) =>
        matching(db.selectFrom('invoices'), filter)
          .select([...INVOICE_COLUMNS, 'created_by', 'business_date'])
          .$if(byDay, (qb) => qb.orderBy('business_date', 'desc'))
          .orderBy('id', 'desc')
          .limit(limit)
          .offset(offset)
          .as('i')
      )
      .leftJoin('users as u', 'u.id', 'i.created_by')
      .select([...READ_COLUMNS, 'u.full_name as cashier_name'])
      .$if(byDay, (qb) => qb.orderBy('i.business_date', 'desc'))
      .orderBy('i.id', 'desc')
      .execute();
    if (rows.length === 0) return [];
    const items = await q
      .selectFrom('invoice_items')
      .select(ITEM_COLUMNS)
      .where(
        'invoice_id',
        'in',
        rows.map((r) => r.id)
      )
      .orderBy('id', 'asc')
      .execute();
    const byInvoice = new Map<number, InvoiceItem[]>();
    for (const item of items) {
      const list = byInvoice.get(item.invoice_id) ?? [];
      list.push(typedItem(item));
      byInvoice.set(item.invoice_id, list);
    }
    return rows.map((r) => ({ ...typed(r), items: byInvoice.get(r.id) ?? [] }));
  },

  /**
   * The ledger's CSV file (R6.4): what a filter keeps, oldest first, at most
   * `limit`, headers only (no lines, no cost). As in list(), the rows are
   * picked first and the cashier joined to them only, and with dates the
   * rows go along the business_date index.
   */
  async exportRows(q: Executor, filter: InvoiceFilter, limit: number): Promise<InvoiceExportRow[]> {
    const byDay = filter.from !== undefined || filter.to !== undefined;
    const rows = await q
      .selectFrom((db) =>
        matching(db.selectFrom('invoices'), filter)
          .select([...EXPORT_COLUMNS, 'created_by', 'business_date'])
          .$if(byDay, (qb) => qb.orderBy('business_date', 'asc'))
          .orderBy('id', 'asc')
          .limit(limit)
          .as('i')
      )
      .leftJoin('users as u', 'u.id', 'i.created_by')
      .select([...EXPORT_COLUMNS.map((c) => `i.${c}` as const), 'u.full_name as cashier_name'])
      .$if(byDay, (qb) => qb.orderBy('i.business_date', 'asc'))
      .orderBy('i.id', 'asc')
      .execute();
    return rows.map((r) => ({
      ...r,
      invoice_type_code: DOCUMENT_CODES.find((c) => c === r.invoice_type_code) ?? '388',
      payment_method: SALE_PAYMENT_METHODS.find((m) => m === r.payment_method) ?? 'cash',
      order_type: orderTypeOf(r.order_type),
    }));
  },

  async count(q: Executor, filter: InvoiceFilter = {}): Promise<number> {
    const row = await matching(q.selectFrom('invoices'), filter)
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  /**
   * The documents a filter keeps, added up per kind (the sales screen's
   * figures, owner 2026-12-15): how many, with VAT, the VAT, before VAT, cash
   * and card. Amounts as stored: the service takes the credit notes off.
   */
  async sumsByType(q: Executor, filter: InvoiceFilter) {
    const rows = await matching(q.selectFrom('invoices'), filter)
      .select((eb) => [
        'invoice_type_code',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('grand_total').as('total'),
        eb.fn.sum<number>('vat_total').as('vat'),
        eb.fn.sum<number>('subtotal').as('net'),
        eb.fn.sum<number>('cash_amount').as('cash'),
        eb.fn.sum<number>('card_amount').as('card'),
      ])
      .groupBy('invoice_type_code')
      .execute();
    return rows.map((r) => ({
      type: String(r.invoice_type_code),
      count: Number(r.count),
      total: Number(r.total ?? 0),
      vat: Number(r.vat ?? 0),
      net: Number(r.net ?? 0),
      cash: Number(r.cash ?? 0),
      card: Number(r.card ?? 0),
    }));
  },

  /** What the lines of the documents a filter keeps cost when sold (each line's unit_cost), per kind. */
  async costsByType(q: Executor, filter: InvoiceFilter): Promise<Map<string, number>> {
    const documents = matching(q.selectFrom('invoices'), filter).select(['id', 'invoice_type_code']).as('i');
    const rows = await q
      .selectFrom(documents)
      .innerJoin('invoice_items as ii', 'ii.invoice_id', 'i.id')
      .select(['i.invoice_type_code', sql<number>`SUM(ii.qty * ii.unit_cost)`.as('cost')])
      .groupBy('i.invoice_type_code')
      .execute();
    return new Map(rows.map((r) => [String(r.invoice_type_code), Number(r.cost ?? 0)]));
  },

  /** The documents a filter keeps per business day (newest first) and kind: how many, with VAT, the VAT. */
  async daysByType(q: Executor, filter: InvoiceFilter) {
    const rows = await matching(q.selectFrom('invoices'), filter)
      .select((eb) => [
        'business_date',
        'invoice_type_code',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('grand_total').as('total'),
        eb.fn.sum<number>('vat_total').as('vat'),
      ])
      .groupBy(['business_date', 'invoice_type_code'])
      .orderBy('business_date', 'desc')
      .execute();
    return rows.map((r) => ({ date: String(r.business_date), type: String(r.invoice_type_code), count: Number(r.count), total: Number(r.total ?? 0), vat: Number(r.vat ?? 0) }));
  },

  /** The lines of the documents a filter keeps, per product and kind: quantity, before VAT, and their cost when sold. */
  async productsByType(q: Executor, filter: InvoiceFilter) {
    const documents = matching(q.selectFrom('invoices'), filter).select(['id', 'invoice_type_code']).as('i');
    const rows = await q
      .selectFrom(documents)
      .innerJoin('invoice_items as ii', 'ii.invoice_id', 'i.id')
      .select([
        'ii.product_id',
        'i.invoice_type_code',
        sql<string>`MAX(ii.sku)`.as('sku'),
        sql<string>`MAX(ii.name_ar)`.as('name_ar'),
        sql<string>`MAX(ii.name_en)`.as('name_en'),
        sql<number>`SUM(ii.qty)`.as('qty'),
        sql<number>`SUM(ii.line_subtotal)`.as('net'),
        sql<number>`SUM(ii.qty * ii.unit_cost)`.as('cost'),
      ])
      .groupBy(['ii.product_id', 'i.invoice_type_code'])
      .execute();
    return rows.map((r) => ({
      product_id: Number(r.product_id),
      type: String(r.invoice_type_code),
      sku: String(r.sku ?? ''),
      name_ar: String(r.name_ar ?? ''),
      name_en: String(r.name_en ?? ''),
      qty: Number(r.qty ?? 0),
      net: Number(r.net ?? 0),
      cost: Number(r.cost ?? 0),
    }));
  },

  /** Every document of each customer, per kind: how many, and with VAT (the customers tab, all of them). */
  async customerSums(q: Executor) {
    const rows = await q
      .selectFrom('invoices')
      .where('customer_id', 'is not', null)
      .select((eb) => ['customer_id', 'invoice_type_code', eb.fn.countAll<number>().as('count'), eb.fn.sum<number>('grand_total').as('total')])
      .groupBy(['customer_id', 'invoice_type_code'])
      .execute();
    return rows.map((r) => ({ customer_id: Number(r.customer_id), type: String(r.invoice_type_code), count: Number(r.count), total: Number(r.total ?? 0) }));
  },

  /** Sale number → the credit note that returned it, for these sales (on idx_invoices_related). */
  async creditNotesFor(q: Executor, invoiceNumbers: readonly string[]): Promise<Map<string, string>> {
    if (invoiceNumbers.length === 0) return new Map();
    const rows = await q
      .selectFrom('invoices')
      .select(['invoice_number', 'related_invoice_number'])
      .where('invoice_type_code', '=', '381')
      .where('related_invoice_number', 'in', [...invoiceNumbers])
      .execute();
    return new Map(rows.flatMap((r) => (r.related_invoice_number ? [[r.related_invoice_number, r.invoice_number] as const] : [])));
  },

  /** One invoice or credit note with its lines and cashier (v1 reads). */
  async findWithItems(q: Executor, id: number): Promise<Invoice | undefined> {
    const row = await readInvoices(q).where('i.id', '=', id).executeTakeFirst();
    return row ? { ...typed(row), items: await this.items(q, id) } : undefined;
  },

  /** No join here: inside a transaction it may lock (FOR UPDATE), and only the invoice row should be. */
  async findById(q: Executor, id: number, options: ReadOptions = {}): Promise<StoredInvoice | undefined> {
    const row = await q
      .selectFrom('invoices')
      .select(INVOICE_COLUMNS)
      .where('id', '=', id)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? typed(row) : undefined;
  },

  /** The lines with their cost at the moment of sale, for the credit note only. */
  async itemsWithCost(q: Executor, invoiceId: number): Promise<CostedInvoiceItem[]> {
    const rows = await q
      .selectFrom('invoice_items')
      .select([...ITEM_COLUMNS, 'unit_cost'])
      .where('invoice_id', '=', invoiceId)
      .orderBy('id', 'asc')
      .execute();
    return rows.map(typedItem);
  },

  async items(q: Executor, invoiceId: number): Promise<InvoiceItem[]> {
    const rows = await q.selectFrom('invoice_items').select(ITEM_COLUMNS).where('invoice_id', '=', invoiceId).orderBy('id', 'asc').execute();
    return rows.map(typedItem);
  },

  /** The credit note already issued for this sale, if any. */
  async creditNoteFor(q: Executor, invoiceNumber: string, options: ReadOptions = {}): Promise<string | undefined> {
    const row = await q
      .selectFrom('invoices')
      .select('invoice_number')
      .where('invoice_type_code', '=', '381')
      .where('related_invoice_number', '=', invoiceNumber)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row?.invoice_number;
  },

  async insert(q: Executor, values: NewInvoice): Promise<number> {
    const result = await q.insertInto('invoices').values(values).executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  async insertItem(q: Executor, values: NewInvoiceItem): Promise<void> {
    await q.insertInto('invoice_items').values(values).execute();
  },
};

export const heldCarts = {
  /** Newest first, as before. */
  async list(q: Executor): Promise<HeldCart[]> {
    const rows = await q.selectFrom('held_carts').select(HELD_COLUMNS).orderBy('id', 'desc').execute();
    return rows.map((r) => ({
      ...r,
      invoice_subtype: INVOICE_SUBTYPES.find((s) => s === r.invoice_subtype) ?? '0200000',
      order_type: orderTypeOf(r.order_type),
    }));
  },

  async insert(q: Executor, cart: HeldCartInput, at: string): Promise<number> {
    const result = await q
      .insertInto('held_carts')
      .values({
        label: cart.label,
        items_json: JSON.stringify(cart.items),
        discount: cart.discount,
        customer_id: cart.customer_id,
        invoice_subtype: cart.invoice_subtype,
        order_type: cart.order_type,
        created_at: at,
      })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  /** Taken back into the till or dropped; an unknown id changes nothing (as before). */
  async delete(q: Executor, id: number): Promise<void> {
    await q.deleteFrom('held_carts').where('id', '=', id).execute();
  },
};
