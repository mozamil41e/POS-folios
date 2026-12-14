import { sql } from 'kysely';
import { DOCUMENT_TYPES, MOVEMENT_TYPES, PRODUCT_KINDS } from '../../../../shared/constants.ts';
import { RIYADH_UTC_OFFSET_MS } from '../../../../shared/dates.ts';
import type { ProductKind } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Report figures (R6.1, 2026-12-01; the sales reports R6.1b, 2026-12-05): sums
 * computed by the database over every document of a period, never over the
 * lists the screens load. Read only.
 * Dates are business days (Riyadh): invoices and purchases by business_date,
 * vouchers by voucher_date. A void purchase (owner, 2026-12-12) counts nowhere,
 * as a void voucher: whatever was paid on it counts as refunded.
 */
const num = (value: unknown): number => Number(value ?? 0);

export interface InvoiceDayRow {
  date: string;
  type: string;
  count: number;
  total: number;
  discount: number;
  vat: number;
  net: number;
  cash: number;
  card: number;
}

/** Which movements a stock report reads (R6.1d): of one product, or the write-offs only. */
export interface MovementFilter {
  productId?: number;
  /**
   * Stock lost: waste (stage C, 2026-12-14) and adjustments that took stock
   * out (a shortage at a count, or a write-off recorded before stage C;
   * decision C3a).
   */
  writeOffs?: boolean;
  /** The products of one kind only (the prepared products report, stage D). */
  kind?: ProductKind;
}

/** A movement's cost: the one it kept, or the product's cost today for one from before migration 012 (it kept none). */
const MOVEMENT_COST = sql<number>`COALESCE(sm.unit_cost, p.cost_price)`;

/**
 * The lines of the active purchases received between two business days (of
 * one product when asked), joined to their purchase and their product. Read
 * along idx_purchases_business_date (or the product's lines along idx_purchase_items_product).
 */
function purchaseLinesIn(q: Executor, from: string, to: string, productId: number | undefined) {
  return q
    .selectFrom('purchase_items as pi')
    .innerJoin('purchases as pu', 'pu.id', 'pi.purchase_id')
    .innerJoin('products as p', 'p.id', 'pi.product_id')
    .where('pu.status', '=', 'active')
    .where('pu.business_date', '>=', from)
    .where('pu.business_date', '<=', to)
    .$if(productId !== undefined, (qb) => qb.where('pi.product_id', '=', productId ?? 0));
}

/**
 * The movements between two UTC moments (the Riyadh days' bounds; null: no
 * bound) that a filter keeps, joined to their product. Read along
 * idx_stock_movements_created, or idx_stock_movements_product for one product.
 */
function movementsIn(q: Executor, fromUtc: string | null, toUtc: string | null, filter: MovementFilter) {
  return q
    .selectFrom('stock_movements as sm')
    .innerJoin('products as p', 'p.id', 'sm.product_id')
    .$if(fromUtc !== null, (qb) => qb.where('sm.created_at', '>=', fromUtc ?? ''))
    .$if(toUtc !== null, (qb) => qb.where('sm.created_at', '<', toUtc ?? ''))
    .$if(filter.productId !== undefined, (qb) => qb.where('sm.product_id', '=', filter.productId ?? 0))
    .$if(filter.kind !== undefined, (qb) => qb.where('p.kind', '=', filter.kind ?? PRODUCT_KINDS.PREPARED))
    .$if(Boolean(filter.writeOffs), (qb) =>
      qb.where((eb) =>
        eb.or([eb('sm.type', '=', 'waste'), eb.and([eb('sm.type', '=', 'adjustment'), eb('sm.qty_delta', '<', 0)])])
      )
    );
}

export const reports = {
  /** Sales invoices and credit notes, summed per day and per type. */
  async invoiceDays(q: Executor, from: string, to: string): Promise<InvoiceDayRow[]> {
    const rows = await q
      .selectFrom('invoices')
      .select((eb) => [
        'business_date',
        'invoice_type_code',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('grand_total').as('total'),
        eb.fn.sum<number>('discount_total').as('discount'),
        eb.fn.sum<number>('vat_total').as('vat'),
        eb.fn.sum<number>('subtotal').as('net'),
        eb.fn.sum<number>('cash_amount').as('cash'),
        eb.fn.sum<number>('card_amount').as('card'),
      ])
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .groupBy(['business_date', 'invoice_type_code'])
      .orderBy('business_date')
      .execute();
    return rows.map((r) => ({
      date: String(r.business_date),
      type: String(r.invoice_type_code),
      count: num(r.count),
      total: num(r.total),
      discount: num(r.discount),
      vat: num(r.vat),
      net: num(r.net),
      cash: num(r.cash),
      card: num(r.card),
    }));
  },

  /** The cost of the lines sold and returned (each line's cost at the moment of sale), per type. */
  async costs(q: Executor, from: string, to: string): Promise<Map<string, number>> {
    const rows = await q
      .selectFrom('invoice_items as ii')
      .innerJoin('invoices as i', 'i.id', 'ii.invoice_id')
      .select(['i.invoice_type_code', sql<number>`SUM(ii.qty * ii.unit_cost)`.as('cost')])
      .where('i.business_date', '>=', from)
      .where('i.business_date', '<=', to)
      .groupBy('i.invoice_type_code')
      .execute();
    return new Map(rows.map((r) => [String(r.invoice_type_code), num(r.cost)]));
  },

  /** The best sellers: quantity and line totals, returns taken off; whatever was all returned is left out. */
  /**
   * The sales invoices of a period by the Riyadh hour they were issued (the
   * dashboard, 2026-12-06): how many, and their total with VAT. Credit notes
   * are left out: the hour of a return says nothing of when customers come.
   * Only the hours with a sale. The offset is a literal, so the grouped
   * expression is the selected one on both engines.
   */
  async invoiceHours(q: Executor, from: string, to: string) {
    const hour = sql<number>`HOUR(DATE_ADD(created_at, INTERVAL ${sql.lit(RIYADH_UTC_OFFSET_MS / 3_600_000)} HOUR))`;
    const rows = await q
      .selectFrom('invoices')
      .select((eb) => [hour.as('hour'), eb.fn.countAll<number>().as('count'), eb.fn.sum<number>('grand_total').as('total')])
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .where('invoice_type_code', '=', DOCUMENT_TYPES.SALES_INVOICE)
      .groupBy(hour)
      .orderBy(hour)
      .execute();
    return rows.map((r) => ({ hour: num(r.hour), count: num(r.count), total: num(r.total) }));
  },

  async topItems(q: Executor, from: string, to: string, limit: number) {
    const sign = sql<number>`CASE WHEN i.invoice_type_code = ${DOCUMENT_TYPES.CREDIT_NOTE} THEN -1 ELSE 1 END`;
    const rows = await q
      .selectFrom('invoice_items as ii')
      .innerJoin('invoices as i', 'i.id', 'ii.invoice_id')
      .select([
        'ii.product_id',
        sql<string>`MAX(ii.name_ar)`.as('name_ar'),
        sql<string>`MAX(ii.name_en)`.as('name_en'),
        sql<number>`SUM(${sign} * ii.qty)`.as('qty'),
        sql<number>`SUM(${sign} * ii.line_total)`.as('total'),
      ])
      .where('i.business_date', '>=', from)
      .where('i.business_date', '<=', to)
      .groupBy('ii.product_id')
      .having(sql<number>`SUM(${sign} * ii.qty)`, '>', 0)
      .orderBy('qty', 'desc')
      .orderBy('total', 'desc')
      .orderBy('ii.product_id')
      .limit(limit)
      .execute();
    return rows.map((r) => ({ product_id: num(r.product_id), name_ar: String(r.name_ar ?? ''), name_en: String(r.name_en ?? ''), qty: num(r.qty), total: num(r.total) }));
  },

  async purchases(q: Executor, from: string, to: string) {
    const row = await q
      .selectFrom('purchases')
      .select((eb) => [
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('subtotal').as('net'),
        eb.fn.sum<number>('vat_total').as('vat'),
        eb.fn.sum<number>('grand_total').as('total'),
        sql<number>`SUM(grand_total - paid_amount)`.as('unpaid'),
      ])
      .where('status', '=', 'active')
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .executeTakeFirst();
    return { count: num(row?.count), net: num(row?.net), vat: num(row?.vat), total: num(row?.total), unpaid: num(row?.unpaid) };
  },

  /** Active vouchers only, per type. */
  async vouchers(q: Executor, from: string, to: string): Promise<Map<string, number>> {
    const rows = await q
      .selectFrom('vouchers')
      .select((eb) => ['voucher_type', eb.fn.sum<number>('amount').as('amount')])
      .where('status', '=', 'active')
      .where('voucher_date', '>=', from)
      .where('voucher_date', '<=', to)
      .groupBy('voucher_type')
      .execute();
    return new Map(rows.map((r) => [String(r.voucher_type), num(r.amount)]));
  },
  /** Per type and payment method: how many documents, and what came in cash, by card, and in all. */
  async invoicePayments(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('invoices')
      .select((eb) => [
        'invoice_type_code',
        'payment_method',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('cash_amount').as('cash'),
        eb.fn.sum<number>('card_amount').as('card'),
        eb.fn.sum<number>('grand_total').as('total'),
      ])
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .groupBy(['invoice_type_code', 'payment_method'])
      .execute();
    return rows.map((r) => ({
      type: String(r.invoice_type_code),
      method: String(r.payment_method),
      count: num(r.count),
      cash: num(r.cash),
      card: num(r.card),
      total: num(r.total),
    }));
  },

  /** Every product's lines, per type (or of one type only): quantity, before VAT, with VAT, and their cost when sold. */
  async itemsByType(q: Executor, from: string, to: string, type: string | null = null) {
    const rows = await q
      .selectFrom('invoice_items as ii')
      .innerJoin('invoices as i', 'i.id', 'ii.invoice_id')
      .select([
        'ii.product_id',
        'i.invoice_type_code',
        sql<string>`MAX(ii.sku)`.as('sku'),
        sql<string>`MAX(ii.name_ar)`.as('name_ar'),
        sql<string>`MAX(ii.name_en)`.as('name_en'),
        sql<number>`SUM(ii.qty)`.as('qty'),
        sql<number>`SUM(ii.line_subtotal)`.as('net'),
        sql<number>`SUM(ii.line_total)`.as('total'),
        sql<number>`SUM(ii.qty * ii.unit_cost)`.as('cost'),
      ])
      .where('i.business_date', '>=', from)
      .where('i.business_date', '<=', to)
      .$if(type !== null, (qb) => qb.where('i.invoice_type_code', '=', type ?? ''))
      .groupBy(['ii.product_id', 'i.invoice_type_code'])
      .execute();
    return rows.map((r) => ({
      product_id: num(r.product_id),
      type: String(r.invoice_type_code),
      sku: String(r.sku ?? ''),
      name_ar: String(r.name_ar ?? ''),
      name_en: String(r.name_en ?? ''),
      qty: num(r.qty),
      net: num(r.net),
      total: num(r.total),
      cost: num(r.cost),
    }));
  },

  /**
   * The period's documents (of one type, or both), latest first, at most
   * `limit`. By business day, then id: read along the business_date index, so
   * a period long ago costs no more than today (2026-12-05, as the ledger).
   */
  async documents(q: Executor, from: string, to: string, type: string | null, limit: number) {
    const rows = await q
      .selectFrom('invoices')
      .select([
        'id',
        'invoice_number',
        'invoice_type_code',
        'related_invoice_number',
        'created_at',
        'business_date',
        'customer_name',
        'subtotal',
        'vat_total',
        'grand_total',
      ])
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .$if(type !== null, (qb) => qb.where('invoice_type_code', '=', type ?? ''))
      .orderBy('business_date', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      ...r,
      id: num(r.id),
      business_date: String(r.business_date).slice(0, 10),
      subtotal: num(r.subtotal),
      vat_total: num(r.vat_total),
      grand_total: num(r.grand_total),
    }));
  },

  /** The cost of these documents' lines when sold, per document. */
  async documentCosts(q: Executor, invoiceIds: readonly number[]): Promise<Map<number, number>> {
    if (invoiceIds.length === 0) return new Map();
    const rows = await q
      .selectFrom('invoice_items')
      .select(['invoice_id', sql<number>`SUM(qty * unit_cost)`.as('cost')])
      .where('invoice_id', 'in', [...invoiceIds])
      .groupBy('invoice_id')
      .execute();
    return new Map(rows.map((r) => [num(r.invoice_id), num(r.cost)]));
  },

  /** Per customer, per name the documents carry and per type: documents, before VAT, with VAT. */
  async customerTotals(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('invoices')
      .select((eb) => [
        'customer_id',
        'customer_name',
        'invoice_type_code',
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('subtotal').as('net'),
        eb.fn.sum<number>('grand_total').as('total'),
      ])
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .groupBy(['customer_id', 'customer_name', 'invoice_type_code'])
      .execute();
    return rows.map((r) => ({
      customer_id: r.customer_id === null ? null : num(r.customer_id),
      name: String(r.customer_name ?? ''),
      type: String(r.invoice_type_code),
      count: num(r.count),
      net: num(r.net),
      total: num(r.total),
    }));
  },

  /** The cost of the lines when sold, grouped as customerTotals. */
  async customerCosts(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('invoice_items as ii')
      .innerJoin('invoices as i', 'i.id', 'ii.invoice_id')
      .select(['i.customer_id', 'i.customer_name', 'i.invoice_type_code', sql<number>`SUM(ii.qty * ii.unit_cost)`.as('cost')])
      .where('i.business_date', '>=', from)
      .where('i.business_date', '<=', to)
      .groupBy(['i.customer_id', 'i.customer_name', 'i.invoice_type_code'])
      .execute();
    return rows.map((r) => ({
      customer_id: r.customer_id === null ? null : num(r.customer_id),
      name: String(r.customer_name ?? ''),
      type: String(r.invoice_type_code),
      cost: num(r.cost),
    }));
  },

  /** Every registered customer, oldest first (as the customers list). */
  async customers(q: Executor) {
    const rows = await q.selectFrom('customers').select(['id', 'name_ar', 'name_en', 'vat_number', 'phone']).orderBy('id').execute();
    return rows.map((r) => ({ ...r, id: num(r.id) }));
  },

  /** What each product sold in the period (sales only, returns not taken off): quantity and the last business day. */
  async sold(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('invoice_items as ii')
      .innerJoin('invoices as i', 'i.id', 'ii.invoice_id')
      .select(['ii.product_id', sql<number>`SUM(ii.qty)`.as('qty'), sql<string>`MAX(i.business_date)`.as('last_day')])
      .where('i.invoice_type_code', '=', DOCUMENT_TYPES.SALES_INVOICE)
      .where('i.business_date', '>=', from)
      .where('i.business_date', '<=', to)
      .groupBy('ii.product_id')
      .execute();
    return new Map(rows.map((r) => [num(r.product_id), { qty: num(r.qty), lastDay: String(r.last_day).slice(0, 10) }]));
  },

  /** The active products that hold stock (everything but dishes), with their stock and current cost. */
  async stockedProducts(q: Executor) {
    const rows = await q
      .selectFrom('products')
      .select(['id', 'sku', 'name_ar', 'name_en', 'stock_qty', 'cost_price'])
      .where('active', '=', 1)
      .where('kind', '<>', PRODUCT_KINDS.DISH)
      .orderBy('id')
      .execute();
    return rows.map((r) => ({ ...r, id: num(r.id), stock_qty: num(r.stock_qty), cost_price: num(r.cost_price) }));
  },

  /** The period's purchases, by the day received, latest first, at most `limit`. */
  async purchaseDocuments(q: Executor, from: string, to: string, limit: number) {
    const rows = await q
      .selectFrom('purchases')
      .select(['id', 'purchase_number', 'business_date', 'supplier_name', 'supplier_invoice_no', 'subtotal', 'vat_total', 'grand_total', 'paid_amount'])
      .where('status', '=', 'active')
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .orderBy('business_date', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      ...r,
      id: num(r.id),
      business_date: String(r.business_date).slice(0, 10),
      subtotal: num(r.subtotal),
      vat_total: num(r.vat_total),
      grand_total: num(r.grand_total),
      paid_amount: num(r.paid_amount),
    }));
  },

  /** Per supplier: the period's purchases, before VAT, VAT, total and what was paid on them. */
  async purchasesBySupplier(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('purchases')
      .select((eb) => [
        'supplier_id',
        sql<string>`MAX(supplier_name)`.as('name'),
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('subtotal').as('net'),
        eb.fn.sum<number>('vat_total').as('vat'),
        eb.fn.sum<number>('grand_total').as('total'),
        eb.fn.sum<number>('paid_amount').as('paid'),
      ])
      .where('status', '=', 'active')
      .where('business_date', '>=', from)
      .where('business_date', '<=', to)
      .groupBy('supplier_id')
      .execute();
    return rows.map((r) => ({
      supplier_id: num(r.supplier_id),
      name: String(r.name ?? ''),
      count: num(r.count),
      net: num(r.net),
      vat: num(r.vat),
      total: num(r.total),
      paid: num(r.paid),
    }));
  },

  /** Every registered supplier, newest first (as the suppliers list). */
  async suppliers(q: Executor) {
    const rows = await q.selectFrom('suppliers').select(['id', 'name_ar', 'name_en', 'vat_number']).orderBy('id', 'desc').execute();
    return rows.map((r) => ({ ...r, id: num(r.id) }));
  },

  /** The period's vouchers by their date, latest first, at most `limit`: of one type and active only when asked. */
  async voucherDocuments(q: Executor, from: string, to: string, filter: { type?: string; activeOnly?: boolean }, limit: number) {
    const rows = await q
      .selectFrom('vouchers')
      .select(['id', 'voucher_number', 'voucher_date', 'voucher_type', 'payment_channel', 'party_name', 'category', 'notes', 'amount', 'status', 'void_reason'])
      .where('voucher_date', '>=', from)
      .where('voucher_date', '<=', to)
      .$if(filter.type !== undefined, (qb) => qb.where('voucher_type', '=', filter.type ?? ''))
      .$if(Boolean(filter.activeOnly), (qb) => qb.where('status', '=', 'active'))
      .orderBy('voucher_date', 'desc')
      .orderBy('id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({ ...r, id: num(r.id), voucher_date: String(r.voucher_date).slice(0, 10), amount: num(r.amount) }));
  },

  /** Per type, channel and status: how many vouchers, and their amounts. */
  async voucherSums(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('vouchers')
      .select((eb) => ['voucher_type', 'payment_channel', 'status', eb.fn.countAll<number>().as('count'), eb.fn.sum<number>('amount').as('amount')])
      .where('voucher_date', '>=', from)
      .where('voucher_date', '<=', to)
      .groupBy(['voucher_type', 'payment_channel', 'status'])
      .execute();
    return rows.map((r) => ({ type: String(r.voucher_type), channel: String(r.payment_channel), status: String(r.status), count: num(r.count), amount: num(r.amount) }));
  },

  /**
   * The movements a filter keeps, latest first, at most `limit`, with their
   * product and its unit, their cost (MOVEMENT_COST), the cost they kept
   * (kept_cost: null before migration 012) and who made them (stage D).
   */
  async movementDocuments(q: Executor, fromUtc: string | null, toUtc: string | null, filter: MovementFilter, limit: number) {
    const rows = await movementsIn(q, fromUtc, toUtc, filter)
      .leftJoin('users as u', 'u.id', 'sm.created_by')
      .select([
        'sm.id',
        'sm.created_at',
        'sm.product_id',
        'p.sku',
        'p.name_ar',
        'p.name_en',
        'p.unit_ar',
        'p.unit_en',
        'sm.type',
        'sm.qty_delta',
        'sm.balance_after',
        'sm.reference_no',
        'sm.notes',
        'sm.waste_reason',
        MOVEMENT_COST.as('cost'),
        'sm.unit_cost as kept_cost',
        'u.full_name as user_name',
      ])
      .orderBy('sm.created_at', 'desc')
      .orderBy('sm.id', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      ...r,
      id: num(r.id),
      product_id: num(r.product_id),
      qty_delta: num(r.qty_delta),
      balance_after: num(r.balance_after),
      cost: num(r.cost),
      kept_cost: r.kept_cost === null ? null : num(r.kept_cost),
      user_name: r.user_name ?? '',
    }));
  },

  /** The same movements summed: how many, what came in, what went out, and what went out at its cost (MOVEMENT_COST). */
  async movementSums(q: Executor, fromUtc: string | null, toUtc: string | null, filter: MovementFilter) {
    const row = await movementsIn(q, fromUtc, toUtc, filter)
      .select((eb) => [
        eb.fn.countAll<number>().as('count'),
        sql<number>`SUM(CASE WHEN sm.qty_delta > 0 THEN sm.qty_delta ELSE 0 END)`.as('qty_in'),
        sql<number>`SUM(CASE WHEN sm.qty_delta < 0 THEN -sm.qty_delta ELSE 0 END)`.as('qty_out'),
        sql<number>`SUM(CASE WHEN sm.qty_delta < 0 THEN -sm.qty_delta * ${MOVEMENT_COST} ELSE 0 END)`.as('out_cost'),
      ])
      .executeTakeFirst();
    return { count: num(row?.count), qtyIn: num(row?.qty_in), qtyOut: num(row?.qty_out), outCost: num(row?.out_cost) };
  },

  /**
   * Each product's balance after its last movement before a UTC moment (null:
   * its latest balance), of the products of one kind; a product with no
   * movement before it is not in the map (its balance was zero). The last
   * movement is the highest id: a product's movements are written one at a
   * time under its row lock, so their ids follow its balances. Read along
   * idx_stock_movements_product.
   */
  async balancesBefore(q: Executor, utc: string | null, kind: ProductKind): Promise<Map<number, number>> {
    const last = q
      .selectFrom('stock_movements as sm')
      .innerJoin('products as p', 'p.id', 'sm.product_id')
      .select(['sm.product_id', sql<number>`MAX(sm.id)`.as('last_id')])
      .where('p.kind', '=', kind)
      .$if(utc !== null, (qb) => qb.where('sm.created_at', '<', utc ?? ''))
      .groupBy('sm.product_id')
      .as('last');
    const rows = await q.selectFrom(last).innerJoin('stock_movements as m', 'm.id', 'last.last_id').select(['m.product_id', 'm.balance_after']).execute();
    return new Map(rows.map((r) => [num(r.product_id), num(r.balance_after)]));
  },

  /** Per product and movement type, of the movements a filter keeps: what came in and what went out (both positive). */
  async movementsByType(q: Executor, fromUtc: string | null, toUtc: string | null, filter: MovementFilter) {
    const rows = await movementsIn(q, fromUtc, toUtc, filter)
      .select([
        'sm.product_id',
        'sm.type',
        sql<number>`SUM(CASE WHEN sm.qty_delta > 0 THEN sm.qty_delta ELSE 0 END)`.as('qty_in'),
        sql<number>`SUM(CASE WHEN sm.qty_delta < 0 THEN -sm.qty_delta ELSE 0 END)`.as('qty_out'),
      ])
      .groupBy(['sm.product_id', 'sm.type'])
      .execute();
    return rows.map((r) => ({ product_id: num(r.product_id), type: String(r.type), qty_in: num(r.qty_in), qty_out: num(r.qty_out) }));
  },

  /** Every product of one kind, with its unit, in the inventory's order (as the stocktake). */
  async productsOfKind(q: Executor, kind: ProductKind) {
    const rows = await q
      .selectFrom('products')
      .select(['id', 'sku', 'name_ar', 'name_en', 'unit_ar', 'unit_en', 'active'])
      .where('kind', '=', kind)
      .orderBy('id')
      .execute();
    return rows.map((r) => ({ ...r, id: num(r.id), active: num(r.active) === 1 }));
  },

  /**
   * What production took of each ingredient between two UTC moments, and
   * what voided batches gave back (a void's positive movements: its
   * ingredients; its negative one takes the product it made away), each at the
   * cost the movement kept (MOVEMENT_COST). Read along idx_stock_movements_created.
   */
  async consumption(q: Executor, fromUtc: string | null, toUtc: string | null) {
    const rows = await movementsIn(q, fromUtc, toUtc, {})
      .where((eb) =>
        eb.or([
          eb('sm.type', '=', MOVEMENT_TYPES.PRODUCTION_OUT),
          eb.and([eb('sm.type', '=', MOVEMENT_TYPES.PRODUCTION_VOID), eb('sm.qty_delta', '>', 0)]),
        ])
      )
      .select([
        'sm.product_id',
        'p.sku',
        'p.name_ar',
        'p.name_en',
        'p.unit_ar',
        'p.unit_en',
        'p.kind',
        sql<number>`SUM(CASE WHEN sm.qty_delta < 0 THEN -sm.qty_delta ELSE 0 END)`.as('used'),
        sql<number>`SUM(CASE WHEN sm.qty_delta > 0 THEN sm.qty_delta ELSE 0 END)`.as('returned'),
        sql<number>`SUM(CASE WHEN sm.qty_delta < 0 THEN -sm.qty_delta ELSE 0 END * ${MOVEMENT_COST})`.as('used_cost'),
        sql<number>`SUM(CASE WHEN sm.qty_delta > 0 THEN sm.qty_delta ELSE 0 END * ${MOVEMENT_COST})`.as('returned_cost'),
      ])
      .groupBy(['sm.product_id', 'p.sku', 'p.name_ar', 'p.name_en', 'p.unit_ar', 'p.unit_en', 'p.kind'])
      .orderBy('sm.product_id')
      .execute();
    return rows.map((r) => ({
      product_id: num(r.product_id),
      sku: r.sku,
      name_ar: r.name_ar,
      name_en: r.name_en,
      unit_ar: r.unit_ar,
      unit_en: r.unit_en,
      kind: r.kind,
      used: num(r.used),
      returned: num(r.returned),
      used_cost: num(r.used_cost),
      returned_cost: num(r.returned_cost),
    }));
  },

  /**
   * The period's active production batches per business day and product:
   * how many, what they made and what it cost, latest day first. Read along
   * idx_production_batches_day.
   */
  async batchesByDay(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('production_batches as b')
      .innerJoin('products as p', 'p.id', 'b.product_id')
      .select((eb) => [
        'b.business_date',
        'b.product_id',
        'p.sku',
        'p.name_ar',
        'p.name_en',
        'p.unit_ar',
        'p.unit_en',
        eb.fn.countAll<number>().as('batches'),
        eb.fn.sum<number>('b.qty').as('qty'),
        eb.fn.sum<number>('b.total_cost').as('total_cost'),
      ])
      .where('b.status', '=', 'active')
      .where('b.business_date', '>=', from)
      .where('b.business_date', '<=', to)
      .groupBy(['b.business_date', 'b.product_id', 'p.sku', 'p.name_ar', 'p.name_en', 'p.unit_ar', 'p.unit_en'])
      .orderBy('b.business_date', 'desc')
      .orderBy('b.product_id')
      .execute();
    return rows.map((r) => ({
      business_date: String(r.business_date).slice(0, 10),
      product_id: num(r.product_id),
      sku: r.sku,
      name_ar: r.name_ar,
      name_en: r.name_en,
      unit_ar: r.unit_ar,
      unit_en: r.unit_en,
      batches: num(r.batches),
      qty: num(r.qty),
      total_cost: num(r.total_cost),
    }));
  },

  /** The period's active production batches, latest first, with their product's unit. */
  async batches(q: Executor, from: string, to: string) {
    const rows = await q
      .selectFrom('production_batches as b')
      .innerJoin('products as p', 'p.id', 'b.product_id')
      .select(['b.id', 'b.batch_number', 'b.business_date', 'b.product_id', 'p.sku', 'p.name_ar', 'p.name_en', 'p.unit_ar', 'p.unit_en', 'b.qty', 'b.unit_cost', 'b.total_cost'])
      .where('b.status', '=', 'active')
      .where('b.business_date', '>=', from)
      .where('b.business_date', '<=', to)
      .orderBy('b.business_date', 'desc')
      .orderBy('b.id', 'desc')
      .execute();
    return rows.map((r) => ({
      ...r,
      id: num(r.id),
      business_date: String(r.business_date).slice(0, 10),
      product_id: num(r.product_id),
      qty: num(r.qty),
      unit_cost: num(r.unit_cost),
      total_cost: num(r.total_cost),
    }));
  },

  /** The recipes of some products as they are now, each line with its ingredient's cost today. */
  async recipeCosts(q: Executor, productIds: readonly number[]) {
    if (productIds.length === 0) return new Map<number, { yield_qty: number; lines: Array<{ qty: number; unit_cost: number }> }>();
    const rows = await q
      .selectFrom('recipes as r')
      .innerJoin('recipe_lines as l', 'l.recipe_id', 'r.id')
      .innerJoin('products as c', 'c.id', 'l.component_id')
      .select(['r.product_id', 'r.yield_qty', 'l.qty', 'c.cost_price'])
      .where('r.product_id', 'in', [...productIds])
      .orderBy('r.product_id')
      .orderBy('l.sort_order')
      .orderBy('l.id')
      .execute();
    const recipes = new Map<number, { yield_qty: number; lines: Array<{ qty: number; unit_cost: number }> }>();
    for (const r of rows) {
      const id = num(r.product_id);
      const recipe = recipes.get(id) ?? { yield_qty: num(r.yield_qty), lines: [] };
      recipe.lines.push({ qty: num(r.qty), unit_cost: num(r.cost_price) });
      recipes.set(id, recipe);
    }
    return recipes;
  },

  /**
   * The lines of the period's active purchases (of one product when asked),
   * latest purchase first, at most `limit`, with the product's base unit. A
   * line from before migration 012 kept no unit of its own: its quantity and
   * price are the base ones.
   */
  async purchaseLines(q: Executor, from: string, to: string, productId: number | undefined, limit: number) {
    const rows = await purchaseLinesIn(q, from, to, productId)
      .select([
        'pi.id',
        'pi.purchase_id',
        'pu.purchase_number',
        'pu.business_date',
        'pu.supplier_name',
        'pi.product_id',
        'pi.sku',
        'pi.name_ar',
        'pi.name_en',
        'pi.unit_qty',
        'pi.unit_ar',
        'pi.unit_en',
        'pi.unit_price',
        'pi.qty',
        'p.unit_ar as base_unit_ar',
        'p.unit_en as base_unit_en',
        'pi.unit_cost',
        'pi.line_subtotal',
        'pi.line_vat',
        'pi.line_total',
      ])
      .orderBy('pu.business_date', 'desc')
      .orderBy('pu.id', 'desc')
      .orderBy('pi.id')
      .limit(limit)
      .execute();
    return rows.map((r) => {
      const qty = num(r.qty);
      const unitCost = num(r.unit_cost);
      const ownUnit = r.unit_qty !== null;
      return {
        id: num(r.id),
        purchase_id: num(r.purchase_id),
        purchase_number: r.purchase_number,
        business_date: String(r.business_date).slice(0, 10),
        supplier_name: r.supplier_name,
        product_id: num(r.product_id),
        sku: r.sku,
        name_ar: r.name_ar,
        name_en: r.name_en,
        unit_qty: ownUnit ? num(r.unit_qty) : qty,
        unit_ar: ownUnit && r.unit_ar ? r.unit_ar : r.base_unit_ar,
        unit_en: ownUnit && r.unit_en ? r.unit_en : r.base_unit_en,
        unit_price: r.unit_price === null ? unitCost : num(r.unit_price),
        qty,
        base_unit_ar: r.base_unit_ar,
        base_unit_en: r.base_unit_en,
        unit_cost: unitCost,
        line_subtotal: num(r.line_subtotal),
        line_vat: num(r.line_vat),
        line_total: num(r.line_total),
      };
    });
  },

  /** The same lines summed: how many, before VAT, VAT and total. */
  async purchaseLineSums(q: Executor, from: string, to: string, productId: number | undefined) {
    const row = await purchaseLinesIn(q, from, to, productId)
      .select((eb) => [
        eb.fn.countAll<number>().as('count'),
        eb.fn.sum<number>('pi.line_subtotal').as('subtotal'),
        eb.fn.sum<number>('pi.line_vat').as('vat'),
        eb.fn.sum<number>('pi.line_total').as('total'),
      ])
      .executeTakeFirst();
    return { count: num(row?.count), subtotal: num(row?.subtotal), vat: num(row?.vat), total: num(row?.total) };
  },

  /** Stock lost in the period per waste reason (null: the adjustments), with what it cost (MOVEMENT_COST). */
  async wasteByReason(q: Executor, fromUtc: string | null, toUtc: string | null) {
    const rows = await movementsIn(q, fromUtc, toUtc, { writeOffs: true })
      .select((eb) => [
        'sm.waste_reason',
        eb.fn.countAll<number>().as('count'),
        sql<number>`SUM(-sm.qty_delta * ${MOVEMENT_COST})`.as('loss'),
      ])
      .groupBy('sm.waste_reason')
      .execute();
    return rows.map((r) => ({ reason: r.waste_reason, count: num(r.count), loss: num(r.loss) }));
  },

  /**
   * The cash drawer's movements of the period (R6.1e): every sale or credit
   * note with a cash part (on its business day) and every active cash voucher
   * (on its date), with the drawer's running balance over the whole period
   * (a window sum, on MySQL 8 and MariaDB alike), latest first, at most
   * `limit`. Order: the moment, then documents before vouchers, then id.
   */
  async drawerMovements(q: Executor, from: string, to: string, limit: number) {
    const events = sql`
      SELECT 'invoice' AS source, id, created_at AS at, invoice_number AS reference, invoice_type_code AS type, customer_name AS party,
             CASE WHEN invoice_type_code = ${DOCUMENT_TYPES.CREDIT_NOTE} THEN 0 ELSE cash_amount END AS inflow,
             CASE WHEN invoice_type_code = ${DOCUMENT_TYPES.CREDIT_NOTE} THEN cash_amount ELSE 0 END AS outflow
      FROM invoices
      WHERE cash_amount > 0 AND business_date >= ${from} AND business_date <= ${to}
      UNION ALL
      SELECT 'voucher', id, created_at, voucher_number, voucher_type, party_name,
             CASE WHEN voucher_type = 'receipt' THEN amount ELSE 0 END,
             CASE WHEN voucher_type = 'receipt' THEN 0 ELSE amount END
      FROM vouchers
      WHERE status = 'active' AND payment_channel = 'cash' AND voucher_date >= ${from} AND voucher_date <= ${to}`;
    const { rows } = await sql<{ source: string; id: number; at: string; reference: string; type: string; party: string; inflow: number; outflow: number; balance: number }>`
      SELECT b.* FROM (
        SELECT e.*, SUM(e.inflow - e.outflow) OVER (ORDER BY e.at, e.source, e.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS balance
        FROM (${events}) e
      ) b
      ORDER BY b.at DESC, b.source DESC, b.id DESC
      LIMIT ${limit}`.execute(q);
    return rows.map((r) => ({
      source: String(r.source),
      id: num(r.id),
      at: String(r.at),
      reference: String(r.reference),
      type: String(r.type),
      party: String(r.party ?? ''),
      inflow: num(r.inflow),
      outflow: num(r.outflow),
      balance: num(r.balance),
    }));
  },

  /** The same movements counted and summed. */
  async drawerTotals(q: Executor, from: string, to: string) {
    const { rows } = await sql<{ count: number; inflow: number; outflow: number }>`
      SELECT SUM(c) AS count, SUM(i) AS inflow, SUM(o) AS outflow FROM (
        SELECT COUNT(*) AS c,
               SUM(CASE WHEN invoice_type_code = ${DOCUMENT_TYPES.CREDIT_NOTE} THEN 0 ELSE cash_amount END) AS i,
               SUM(CASE WHEN invoice_type_code = ${DOCUMENT_TYPES.CREDIT_NOTE} THEN cash_amount ELSE 0 END) AS o
        FROM invoices WHERE cash_amount > 0 AND business_date >= ${from} AND business_date <= ${to}
        UNION ALL
        SELECT COUNT(*),
               SUM(CASE WHEN voucher_type = 'receipt' THEN amount ELSE 0 END),
               SUM(CASE WHEN voucher_type = 'receipt' THEN 0 ELSE amount END)
        FROM vouchers WHERE status = 'active' AND payment_channel = 'cash' AND voucher_date >= ${from} AND voucher_date <= ${to}
      ) t`.execute(q);
    const row = rows[0];
    return { count: num(row?.count), inflow: num(row?.inflow), outflow: num(row?.outflow) };
  },
};
