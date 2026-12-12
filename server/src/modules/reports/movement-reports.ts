import { riyadhDayEndUtc, riyadhDayStartUtc } from '../../../../shared/dates.ts';
import { roundMoney, sumMoney } from '../../../../shared/money.ts';
import { REPORT_ROW_LIMIT, type ReportQuery } from '../../../../shared/schemas/reports.ts';
import type { MovementReportName, MovementReports, StockMovement } from '../../../../shared/types.ts';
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

const MOVEMENT_TYPES: ReadonlyArray<StockMovement['type']> = ['sale', 'purchase', 'return', 'adjustment', 'purchase_void'];
/** Stored types are always valid (CHECK constraint); the fallback only satisfies the types. */
const movementType = (value: string): StockMovement['type'] => MOVEMENT_TYPES.find((t) => t === value) ?? 'adjustment';

async function stockMovements(query: ReportQuery): Promise<MovementReports['stock-movements']> {
  const { fromUtc, toUtc } = window(query);
  const filter = query.productId === undefined ? {} : { productId: query.productId };
  const [docs, sums] = await Promise.all([
    reports.movementDocuments(kysely, fromUtc, toUtc, filter, REPORT_ROW_LIMIT),
    reports.movementSums(kysely, fromUtc, toUtc, filter),
  ]);
  return {
    rows: docs.map(({ cost_price: _cost, type, ...m }) => ({ ...m, type: movementType(type) })),
    row_count: sums.count,
    totals: { count: sums.count, qty_in: roundQty(sums.qtyIn), qty_out: roundQty(sums.qtyOut) },
  };
}

/** Write-offs valued at the product's cost price today: movements keep no cost of their own (as the screen always counted). */
async function wastage(query: ReportQuery, withCost: boolean): Promise<MovementReports['wastage']> {
  const { fromUtc, toUtc } = window(query);
  const filter = { writeOffs: true };
  const [docs, sums, products] = await Promise.all([
    reports.movementDocuments(kysely, fromUtc, toUtc, filter, REPORT_ROW_LIMIT),
    reports.movementSums(kysely, fromUtc, toUtc, filter),
    withCost ? reports.stockedProducts(kysely) : Promise.resolve([]),
  ]);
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
        qty,
        unit_cost: withCost ? m.cost_price : null,
        loss: withCost ? roundMoney(qty * m.cost_price) : null,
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
  };
}

/** Each report by the name in its path (GET /api/v1/reports/<name>). */
export const movementReports: { [K in MovementReportName]: (query: ReportQuery, withCost: boolean) => Promise<MovementReports[K]> } = {
  'stock-movements': stockMovements,
  wastage,
};

/** The paths, in the screen's order. */
export const MOVEMENT_REPORT_NAMES: readonly MovementReportName[] = ['stock-movements', 'wastage'];
