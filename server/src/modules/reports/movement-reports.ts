import { ALL_MOVEMENT_TYPES, WASTE_REASONS, isWasteReason } from '../../../../shared/constants.ts';
import { riyadhDayEndUtc, riyadhDayStartUtc } from '../../../../shared/dates.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import { REPORT_ROW_LIMIT, type ReportQuery } from '../../../../shared/schemas/reports.ts';
import type { MovementReportName, MovementReports, StockMovement, WastageByReason, WasteReason } from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { reports } from './repository.ts';

/**
 * The reports screen's stock movement reports (R6.1d, owner 2026-12-05),
 * computed from every movement of the period (a movement counts on its
 * Riyadh day) instead of the latest 80 the workspace loads. Quantities keep
 * three decimals; money is rounded once, here.
 */

/** The Riyadh days' bounds as UTC moments; a missing end means no bound. */
const window = (query: ReportQuery) => ({
  fromUtc: query.from ? riyadhDayStartUtc(query.from) : null,
  toUtc: query.to ? riyadhDayEndUtc(query.to) : null,
});

const roundQty = (value: number) => Math.round(value * 1000) / 1000;

/**
 * Stored types are always valid (CHECK constraint); the fallback only
 * satisfies the types. Every type is listed (until 2026-12-14 the production
 * types fell back and showed as adjustments).
 */
const movementType = (value: string): StockMovement['type'] => ALL_MOVEMENT_TYPES.find((t) => t === value) ?? 'adjustment';

const wasteReason = (value: string | null): WasteReason | null => (isWasteReason(value) ? value : null);

/** The reasons in WASTE_REASONS order, the adjustments (no reason) last. */
const reasonOrder = (reason: WasteReason | null) => (reason === null ? WASTE_REASONS.length : WASTE_REASONS.indexOf(reason));

/**
 * Every movement of the period (of one product when asked), with the balance
 * before it (the balance after less what it moved), the unit, the cost it
 * kept (stage D, 2026-12-14: null for one from before migration 012 and for
 * a user who may not see costs) and who made it.
 */
async function stockMovements(query: ReportQuery, withCost: boolean): Promise<MovementReports['stock-movements']> {
  const { fromUtc, toUtc } = window(query);
  const filter = query.productId === undefined ? {} : { productId: query.productId };
  const [docs, sums] = await Promise.all([
    reports.movementDocuments(kysely, fromUtc, toUtc, filter, REPORT_ROW_LIMIT),
    reports.movementSums(kysely, fromUtc, toUtc, filter),
  ]);
  return {
    rows: docs.map(({ cost: _cost, waste_reason: _reason, kept_cost: keptCost, type, ...m }) => ({
      ...m,
      type: movementType(type),
      balance_before: roundQty(m.balance_after - m.qty_delta),
      unit_cost: withCost ? keptCost : null,
    })),
    row_count: sums.count,
    totals: { count: sums.count, qty_in: roundQty(sums.qtyIn), qty_out: roundQty(sums.qtyOut) },
  };
}

/**
 * Stock lost (stage C, 2026-12-14): waste with its reason, and the
 * adjustments that took stock out (decision C3a), each valued at the cost it
 * kept (the product's cost today for one from before migration 012, which
 * kept none), with the loss per reason.
 */
async function wastage(query: ReportQuery, withCost: boolean): Promise<MovementReports['wastage']> {
  const { fromUtc, toUtc } = window(query);
  const filter = { writeOffs: true };
  const [docs, sums, reasons, products] = await Promise.all([
    reports.movementDocuments(kysely, fromUtc, toUtc, filter, REPORT_ROW_LIMIT),
    reports.movementSums(kysely, fromUtc, toUtc, filter),
    reports.wasteByReason(kysely, fromUtc, toUtc),
    withCost ? reports.stockedProducts(kysely) : Promise.resolve([]),
  ]);
  const byReason: WastageByReason[] = reasons
    .map((r) => ({ reason: wasteReason(r.reason), count: r.count, loss: withCost ? roundMoney(r.loss) : null }))
    .sort((a, b) => reasonOrder(a.reason) - reasonOrder(b.reason));
  return {
    rows: docs.map((m) => {
      const qty = roundQty(-m.qty_delta);
      return {
        id: m.id,
        created_at: m.created_at,
        product_id: m.product_id,
        sku: m.sku,
        name_ar: m.name_ar,
        name_en: m.name_en,
        type: m.type === 'waste' ? 'waste' : 'adjustment',
        reason: wasteReason(m.waste_reason),
        qty,
        unit_cost: withCost ? m.cost : null,
        loss: withCost ? roundMoney(qty * m.cost) : null,
        reference_no: m.reference_no,
        notes: m.notes,
      };
    }),
    row_count: sums.count,
    totals: {
      qty: roundQty(sums.qtyOut),
      loss: withCost ? roundMoney(sums.outCost) : null,
      stock_value: withCost ? sumMoney(products.map((p) => p.cost_price * Math.max(0, p.stock_qty))) : null,
    },
    by_reason: byReason,
  };
}

/** Each report by the name in its path (GET /api/v1/reports/<name>). */
export const movementReports: { [K in MovementReportName]: (query: ReportQuery, withCost: boolean) => Promise<MovementReports[K]> } = {
  'stock-movements': stockMovements,
  wastage,
};

/** The paths, in the screen's order. */
export const MOVEMENT_REPORT_NAMES: readonly MovementReportName[] = ['stock-movements', 'wastage'];
