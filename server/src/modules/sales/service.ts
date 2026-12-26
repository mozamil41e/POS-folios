import crypto from 'node:crypto';
import { AUDIT_ACTIONS, DOCUMENT_TYPES, INVOICE_EXPORT_LIMIT, INVOICE_KINDS, holdsStock, isSellable } from '../../../../shared/constants.ts';
import { INPUT_LIMITS } from '../../../../shared/schemas/common.ts';
import { roundMoney, saleLineAmounts, saleTotals } from '../../../../shared/money.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import {
  CART_EMPTY_ERROR,
  SPLIT_ERROR,
  parseCheckoutHeader,
  parseHeldCart,
  parseSaleLine,
  paymentAmounts,
} from '../../../../shared/schemas/sales.ts';
import { isValidVatNumber } from '../../../../shared/validation.ts';
import type { InvoiceFilter } from '../../../../shared/schemas/invoice-list.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import type {
  CustomerSalesTotals,
  InvoiceAnalytics,
  InvoiceDayFigures,
  InvoiceExport,
  InvoiceProductFigures,
  InvoiceSummary,
  LedgerInvoice,
} from '../../../../shared/types.ts';
import { kysely, type Executor } from '../../db/kysely.ts';
import { nextDocumentNumber } from '../../db/sequences.ts';
import { withTransaction } from '../../db/transaction.ts';
import { amountTooLarge, AppError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import {
  claimKey,
  IdempotencyKeyTaken,
  purgeExpiredKeys,
  requestHash,
  savedResourceId,
  settleKey,
  type IdempotencyScope,
} from '../../shared/idempotency.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { recordAudit, type Actor } from '../audit/service.ts';
import { customers } from '../customers/repository.ts';
import { issueStock, lockProducts } from '../inventory/service.ts';
import { currentSeller } from '../settings/service.ts';
import { requireOpenShift } from '../shifts/service.ts';
import * as repo from './repository.ts';

/**
 * Sales at the till (R2.4b): checkout, credit notes and held carts. Same
 * rules, totals, numbers, codes and messages as the legacy routes (R1.5,
 * R1.8, R1.10, D5, D12); see shared/schemas/sales.ts for what changed.
 * A sale or credit note is one transaction: number, lines, stock, movements.
 *
 * The messages of the line errors are their codes, as before; they now also
 * say which line (`line`, `field`, `reason`, and `available` for stock).
 */
export interface Saved {
  id: number;
  invoiceNumber: string;
  /** True when an Idempotency-Key matched an earlier sale: nothing new was saved. */
  replayed?: boolean;
}

/** The endpoint an Idempotency-Key belongs to (R2.5a). */
const CHECKOUT_ENDPOINT = 'POST /api/invoices';

async function replayed(q: Executor, invoiceId: number): Promise<Saved> {
  const invoice = await repo.invoices.findById(q, invoiceId);
  return { id: invoiceId, invoiceNumber: invoice?.invoice_number ?? '', replayed: true };
}

const CASH_CUSTOMER = 'عميل نقدي / Cash Customer';

export const lists = {
  invoices: () => repo.invoices.list(kysely),
  heldCarts: () => repo.heldCarts.list(kysely),
};

// ------------------------------------------------------------------ checkout

/**
 * Checked in the legacy order: document type, discount permission, cart,
 * customer, B2B, lines. With an Idempotency-Key (R2.5a), a request already
 * saved under that key returns the first invoice and saves nothing.
 */
export async function checkout(raw: Raw, actor: Actor, idempotencyKey: string | null = null): Promise<Saved> {
  const scope: IdempotencyScope | null = idempotencyKey
    ? { userId: actor.user.id, key: idempotencyKey, endpoint: CHECKOUT_ENDPOINT, hash: requestHash(raw) }
    : null;
  if (scope) {
    await purgeExpiredKeys(kysely);
    const earlier = await savedResourceId(kysely, scope);
    if (earlier !== undefined) return replayed(kysely, earlier);
  }

  // Sales invoices only (R1.5, SEC-09); credit notes go through creditNote().
  if (raw.invoice_type_code !== undefined && raw.invoice_type_code !== DOCUMENT_TYPES.SALES_INVOICE) {
    throw new AppError(400, 'INVALID_DOCUMENT_TYPE', 'Only sales invoices can be issued here.');
  }
  const header = valueOrThrow(parseCheckoutHeader(raw));
  if (header.discount_total > 0 && !actor.user.permissions.includes('pos.discount')) {
    throw new ForbiddenError('DISCOUNT_NOT_ALLOWED', 'You do not have permission to apply discounts.');
  }
  if (header.items.length === 0) throw new ValidationError('items', 'REQUIRED', CART_EMPTY_ERROR);

  // An unknown customer is an error (it used to fall back to the cash customer).
  let customerName = CASH_CUSTOMER;
  let customerVat = '';
  if (header.customer_id !== null) {
    const customer = await customers.findById(kysely, header.customer_id);
    if (!customer) throw new AppError(400, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    customerName = customer.name_ar;
    customerVat = customer.vat_number.trim();
  }
  // A standard tax invoice (B2B) needs a registered customer with a valid VAT number (D12).
  if (header.invoice_subtype === INVOICE_KINDS.TAX) {
    if (header.customer_id === null) {
      throw new AppError(400, 'CUSTOMER_REQUIRED', 'A tax invoice (B2B) requires a registered customer.');
    }
    if (!isValidVatNumber(customerVat)) {
      throw new AppError(
        400,
        'CUSTOMER_VAT_INVALID',
        'A tax invoice (B2B) requires the customer to have a valid 15-digit VAT number.'
      );
    }
  }

  const sell = () =>
    withTransaction(async (trx) => {
      // First the key (R3.3): of two identical requests sent together, the
      // second waits here and then finds the first one's invoice.
      if (scope) await claimKey(trx, scope);
      // No sale without an open shift (owner, 2026-12-16, decision 3). Its row
      // stays locked until this sale is saved, so the close counts it or the
      // sale is refused: never lost between the two.
      const shift = await requireOpenShift(trx);
      const createdAt = new Date().toISOString();
      const invoiceNumber = await nextDocumentNumber(trx, 'INV');

      // Every product of the cart locked in id order before any is read (R3.3):
      // two sales of the last unit cannot both take it.
      const locked = await lockProducts(
        trx,
        header.items.flatMap((entry) => {
          const parsed = parseSaleLine(entry);
          return parsed.ok ? [parsed.value.product_id] : [];
        })
      );

    // Line by line, as before: prices and VAT from the database, stock taken now.
    const lines: Array<Omit<repo.NewInvoiceItem, 'invoice_id'>> = [];
    for (const [index, entry] of header.items.entries()) {
      const line = index + 1;
      const parsed = parseSaleLine(entry);
      if (!parsed.ok) {
        const problem = parsed.problems[0];
        throw new AppError(400, 'INVALID_QTY', 'INVALID_QTY', { line, field: problem.field, reason: problem.reason });
      }
      const { product_id, qty } = parsed.value;
      const product = locked.get(product_id);
      if (!product || product.active !== 1) {
        throw new AppError(400, 'PRODUCT_NOT_FOUND', 'PRODUCT_NOT_FOUND', { line, field: 'product_id' });
      }
      // A raw material is bought and counted, never sold (owner, 2026-12-01).
      if (!isSellable(product)) {
        throw new AppError(400, 'PRODUCT_NOT_SELLABLE', `PRODUCT_NOT_SELLABLE:${product.name_ar}`, {
          line,
          field: 'product_id',
          product_id: product.id,
        });
      }
      // A dish holds no stock: it is sold without a balance or a movement (R5
      // will take its recipe's ingredients off stock here, short ones blocking the sale).
      if (holdsStock(product)) {
        if (product.stock_qty < qty) {
          throw new AppError(400, 'INSUFFICIENT_STOCK', `INSUFFICIENT_STOCK:${product.name_ar}`, {
            line,
            field: 'qty',
            product_id: product.id,
            available: product.stock_qty,
          });
        }
        await issueStock(trx, { product_id: product.id, qty }, invoiceNumber, 'بيع عبر نقطة البيع', createdAt, actor.user.id);
      }

      // The sell price includes VAT (D5): the customer pays price × qty, VAT taken out of it.
      const amounts = saleLineAmounts(product.sell_price, qty, product.tax_rate);
      if (amounts.total > INPUT_LIMITS.maxDocumentAmount) throw amountTooLarge({ line, field: 'qty' });
      // The sold quantity is now off this row's balance (read it again if listed twice).
      locked.set(product.id, { ...product, stock_qty: product.stock_qty - qty });
      lines.push({
        product_id: product.id,
        sku: product.sku,
        name_ar: product.name_ar,
        name_en: product.name_en,
        unit_ar: product.unit_ar,
        qty,
        // VAT included (since 2026-11-30), so the receipt reads price × qty = line total.
        unit_price: product.sell_price,
        discount: 0,
        tax_rate: product.tax_rate,
        tax_category: product.tax_category,
        line_subtotal: amounts.subtotal,
        line_vat: amounts.vat,
        line_total: amounts.total,
        // The cost at the moment of sale (R3.3, H9): profit stays right when costs change later.
        unit_cost: product.cost_price ?? 0,
      });
    }

    // The discount comes off what the customer pays (owner 2026-11-30).
    const totals = saleTotals(
      lines.map((l) => ({ subtotal: l.line_subtotal, vat: l.line_vat, total: l.line_total })),
      header.discount_total
    );
    if (totals.total > INPUT_LIMITS.maxDocumentAmount) throw amountTooLarge({ field: 'items' });
    const paid = paymentAmounts(header.payment_method, header.split_cash, totals.total);
    if (!paid) throw new AppError(400, 'INVALID_SPLIT', SPLIT_ERROR, { field: 'cash_amount', grand_total: totals.total });

    const id = await repo.invoices.insert(trx, {
      // Random, unguessable id for the public invoice link and the receipt QR (D1).
      uuid: crypto.randomUUID(),
      invoice_number: invoiceNumber,
      invoice_type_code: DOCUMENT_TYPES.SALES_INVOICE,
      invoice_subtype: header.invoice_subtype,
      payment_method: header.payment_method,
      ...paid,
      order_type: header.order_type,
      customer_id: header.customer_id,
      customer_name: customerName,
      customer_vat: customerVat,
      subtotal: totals.subtotal,
      discount_total: totals.discount,
      vat_total: totals.vat,
      grand_total: totals.total,
      related_invoice_number: null,
      created_at: createdAt,
      // The day the shift was opened, also after midnight (owner, 2026-12-23).
      business_date: shift.business_date,
      created_by: actor.user.id,
      shift_id: shift.id,
      ...(await currentSeller(trx)),
    });
    for (const line of lines) await repo.invoices.insertItem(trx, { ...line, invoice_id: id });
    if (scope) await settleKey(trx, scope, id);
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.SALE,
        entityId: id,
        entityRef: invoiceNumber,
        details: {
          grand_total: totals.total,
          discount_total: totals.discount,
          payment_method: header.payment_method,
          order_type: header.order_type,
          invoice_subtype: header.invoice_subtype,
          customer_id: header.customer_id,
          lines: lines.length,
        },
      },
      createdAt
    );
    return { id, invoiceNumber };
  });

  try {
    return await sell();
  } catch (err) {
    if (!scope || !(err instanceof IdempotencyKeyTaken)) throw err;
    // The same sale, saved a moment ago by the request we waited for.
    const earlier = await savedResourceId(kysely, scope);
    if (earlier !== undefined) return replayed(kysely, earlier);
    return sell();
  }
}

// --------------------------------------------------------------- credit note

/**
 * Reverses a whole sales invoice, once (R1.11). D5 (owner): it reverses revenue
 * and VAT only and never puts stock back: a returned dish cannot become raw
 * ingredients again. A sealed item that really goes back on the shelf is
 * recorded by hand as a 'return' stock movement (inventory.adjust).
 */
export async function creditNote(sourceId: number, actor: Actor): Promise<Saved> {
  return withTransaction(async (trx) => {
    // A credit note gives money back from the drawer: refused without an open
    // shift, and counted in it whichever shift sold the invoice (owner,
    // 2026-12-16, decision 5). Locked first, as in a sale.
    const shift = await requireOpenShift(trx);
    // Locked (R3.3): two credit notes for the same invoice wait for each other.
    const source = await repo.invoices.findById(trx, sourceId, { forUpdate: true });
    if (!source) throw new NotFoundError('INVOICE_NOT_FOUND', 'Original invoice not found.');
    if (source.invoice_type_code !== DOCUMENT_TYPES.SALES_INVOICE) {
      throw new AppError(400, 'NOT_A_SALES_INVOICE', 'Credit note can only be issued for a sales invoice.');
    }
    // Inside the transaction: of two requests at the same moment, one wins.
    const existing = await repo.invoices.creditNoteFor(trx, source.invoice_number, { forUpdate: true });
    if (existing) {
      throw new AppError(400, 'ALREADY_RETURNED', `Invoice already returned via ${existing}.`, {
        credit_note_number: existing,
      });
    }

    // With each line's cost at the original sale: the return reverses that cost.
    const items = await repo.invoices.itemsWithCost(trx, sourceId);
    // Credit notes have their own sequence (R1.8).
    const invoiceNumber = await nextDocumentNumber(trx, 'CN');
    const { id: _sourceId, ...copy } = source;
    const createdAt = new Date().toISOString();
    const id = await repo.invoices.insert(trx, {
      ...copy,
      uuid: crypto.randomUUID(),
      invoice_number: invoiceNumber,
      invoice_type_code: DOCUMENT_TYPES.CREDIT_NOTE,
      related_invoice_number: source.invoice_number,
      created_at: createdAt,
      // Owner's option (a): a return counts on the day it is issued, which is
      // the day of the shift that gave the money back (owner, 2026-12-23).
      business_date: shift.business_date,
      created_by: actor.user.id,
      shift_id: shift.id,
      // A new document, issued now: the restaurant as it is today (R3.4).
      ...(await currentSeller(trx)),
    });
    for (const { id: _itemId, invoice_id: _invoiceId, ...item } of items) {
      await repo.invoices.insertItem(trx, { ...item, invoice_id: id });
    }
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.CREDIT_NOTE,
        entityId: id,
        entityRef: invoiceNumber,
        details: { related_invoice_number: source.invoice_number, grand_total: source.grand_total },
      },
      createdAt
    );
    return { id, invoiceNumber };
  });
}

// --------------------------------------------------------------- held carts

/** Returns the held cart's id (v1, R2.5c; the current route ignores it). */
export async function holdCart(raw: Raw): Promise<number> {
  const cart = valueOrThrow(parseHeldCart(raw));
  return withTransaction((trx) => repo.heldCarts.insert(trx, cart, new Date().toISOString()));
}

export async function releaseCart(id: number): Promise<void> {
  await withTransaction((trx) => repo.heldCarts.delete(trx, id));
}

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  /**
   * A page of the documents a filter keeps, and how many it keeps; each sale
   * says which credit note returned it (owner, 2026-12-05). A page that is
   * not full tells the total by itself: a search for one invoice then reads
   * the table once, not a second time to count (3 s saved over a million).
   */
  page: async (page: PageRequest, filter: InvoiceFilter = {}): Promise<{ rows: LedgerInvoice[]; total: number }> => {
    const rows = await repo.invoices.list(kysely, page.pageSize, page.offset, filter);
    const partial = rows.length > 0 && rows.length < page.pageSize;
    const empty = rows.length === 0 && page.offset === 0;
    const total = partial ? page.offset + rows.length : empty ? 0 : await repo.invoices.count(kysely, filter);
    const sales = rows.filter((r) => r.invoice_type_code === DOCUMENT_TYPES.SALES_INVOICE).map((r) => r.invoice_number);
    const returned = await repo.invoices.creditNotesFor(kysely, sales);
    return { rows: rows.map((r) => ({ ...r, returned_by: returned.get(r.invoice_number) ?? null })), total };
  },
  one: (id: number) => repo.invoices.findWithItems(kysely, id),
  /**
   * The ledger's CSV file (R6.4): every document the filter keeps, oldest
   * first, up to INVOICE_EXPORT_LIMIT; counted again only when the file is
   * full, so the screen can say how many were left out.
   */
  forExport: async (filter: InvoiceFilter = {}): Promise<InvoiceExport> => {
    const rows = await repo.invoices.exportRows(kysely, filter, INVOICE_EXPORT_LIMIT);
    const rowCount = rows.length < INVOICE_EXPORT_LIMIT ? rows.length : await repo.invoices.count(kysely, filter);
    return { rows, row_count: rowCount, limit: INVOICE_EXPORT_LIMIT };
  },

  /**
   * The sales screen's figures (owner, 2026-12-15, options 3a 4a): every
   * document the ledger's filters keep, a credit note taken off, rounded once.
   * The profit is each line's cost when sold, read only for a user who may
   * see costs (null otherwise).
   */
  summary: async (filter: InvoiceFilter, withCost: boolean): Promise<InvoiceSummary> => {
    const [sums, costs] = await Promise.all([repo.invoices.sumsByType(kysely, filter), withCost ? repo.invoices.costsByType(kysely, filter) : null]);
    const none = { count: 0, total: 0, vat: 0, net: 0, cash: 0, card: 0 };
    const sale = sums.find((s) => s.type === DOCUMENT_TYPES.SALES_INVOICE) ?? none;
    const credit = sums.find((s) => s.type === DOCUMENT_TYPES.CREDIT_NOTE) ?? none;
    const netRevenue = roundMoney(sale.net - credit.net);
    const profit = costs ? roundMoney(sale.net - credit.net - ((costs.get(DOCUMENT_TYPES.SALES_INVOICE) ?? 0) - (costs.get(DOCUMENT_TYPES.CREDIT_NOTE) ?? 0))) : null;
    return {
      sales_count: sale.count,
      returns_count: credit.count,
      net_sales: roundMoney(sale.total - credit.total),
      returns_total: roundMoney(credit.total),
      net_vat: roundMoney(sale.vat - credit.vat),
      cash_total: Math.max(0, roundMoney(sale.cash - credit.cash)),
      card_total: Math.max(0, roundMoney(sale.card - credit.card)),
      net_revenue: netRevenue,
      gross_profit: profit,
      profit_margin: profit === null ? null : marginOf(profit, netRevenue),
    };
  },

  /** The analytics tab, for the same filters: each business day, newest first, and the products by net revenue. */
  analytics: async (filter: InvoiceFilter, withCost: boolean): Promise<InvoiceAnalytics> => {
    const [dayRows, productRows] = await Promise.all([repo.invoices.daysByType(kysely, filter), repo.invoices.productsByType(kysely, filter)]);
    const days = new Map<string, InvoiceDayFigures>();
    for (const r of dayRows) {
      const sign = r.type === DOCUMENT_TYPES.CREDIT_NOTE ? -1 : 1;
      const day = days.get(r.date) ?? { date: r.date, sales_count: 0, returns_count: 0, net_sales: 0, net_vat: 0 };
      if (sign > 0) day.sales_count += r.count;
      else day.returns_count += r.count;
      day.net_sales += sign * r.total;
      day.net_vat += sign * r.vat;
      days.set(r.date, day);
    }
    const products = new Map<number, { product_id: number; sku: string; name_ar: string; name_en: string; qty: number; net: number; cost: number }>();
    for (const r of productRows) {
      const sign = r.type === DOCUMENT_TYPES.CREDIT_NOTE ? -1 : 1;
      const row = products.get(r.product_id) ?? { product_id: r.product_id, sku: r.sku, name_ar: r.name_ar, name_en: r.name_en, qty: 0, net: 0, cost: 0 };
      row.qty += sign * r.qty;
      row.net += sign * r.net;
      row.cost += sign * r.cost;
      products.set(r.product_id, row);
    }
    return {
      days: [...days.values()].map((d) => ({ ...d, net_sales: roundMoney(d.net_sales), net_vat: roundMoney(d.net_vat) })),
      products: [...products.values()]
        .sort((a, b) => b.net - a.net || a.product_id - b.product_id)
        .map((p): InvoiceProductFigures => {
          const revenue = roundMoney(p.net);
          const profit = roundMoney(p.net - p.cost);
          return {
            product_id: p.product_id,
            sku: p.sku,
            name_ar: p.name_ar,
            name_en: p.name_en,
            net_qty: Number(p.qty.toFixed(3)),
            net_revenue: revenue,
            net_cost: withCost ? roundMoney(p.cost) : null,
            profit: withCost ? profit : null,
            margin: withCost ? marginOf(profit, revenue) : null,
          };
        }),
    };
  },

  /** Each customer's documents, all of them (option 4a): its sales, and what it bought less what it returned. */
  byCustomer: async (): Promise<CustomerSalesTotals[]> => {
    const totals = new Map<number, CustomerSalesTotals>();
    for (const r of await repo.invoices.customerSums(kysely)) {
      const row = totals.get(r.customer_id) ?? { customer_id: r.customer_id, sales_count: 0, net_total: 0 };
      if (r.type === DOCUMENT_TYPES.CREDIT_NOTE) row.net_total -= r.total;
      else {
        row.sales_count += r.count;
        row.net_total += r.total;
      }
      totals.set(r.customer_id, row);
    }
    return [...totals.values()].sort((a, b) => a.customer_id - b.customer_id).map((c) => ({ ...c, net_total: roundMoney(c.net_total) }));
  },
};

/** The profit over the sales before VAT, in percent with one decimal; 0 when those are not above 0. */
function marginOf(profit: number, revenue: number): number {
  return revenue > 0 ? Number(((profit / revenue) * 100).toFixed(1)) : 0;
}
