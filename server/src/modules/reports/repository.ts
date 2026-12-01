import { sql } from 'kysely';
import { DOCUMENT_TYPES } from '../../../../shared/constants.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Report figures (R6.1, 2026-12-01): sums computed by the database over every
 * document of a period, never over the lists the screens load. Read only.
 * Dates are business days (Riyadh): invoices and purchases by business_date,
 * vouchers by voucher_date.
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
};
