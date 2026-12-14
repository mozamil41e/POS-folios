import { MOVEMENT_TYPES, PRODUCT_KINDS, PRODUCT_KIND_VALUES } from '../../../../shared/constants.ts';
import { riyadhDayEndUtc, riyadhDayStartUtc } from '../../../../shared/dates.ts';
import { roundCost, roundMoney, roundQty, sumMoney } from '../../../../shared/money.ts';
import { batchCost } from '../../../../shared/production.ts';
import { REPORT_ROW_LIMIT, type ReportQuery } from '../../../../shared/schemas/reports.ts';
import type { PreparedProductRow, ProductKind, ProductionCostRow, ProductionReportName, ProductionReports } from '../../../../shared/types.ts';
import { kysely } from '../../db/kysely.ts';
import { ForbiddenError } from '../../shared/errors.ts';
import { bounds, capped } from './period.ts';
import { reports } from './repository.ts';

/**
 * The inventory and production reports (owner, 2026-12-14, the restaurant
 * manager's spec, stage D; decisions D1 D2 D3 all (a)), computed from every
 * document of the period. Movements count on their Riyadh day, batches and
 * purchases on their business day. Quantities are in each product's base
 * unit and keep three decimals; money is rounded once, here.
 */

/** The Riyadh days' bounds as UTC moments; a missing end means no bound. */
const window = (query: ReportQuery) => ({
  fromUtc: query.from ? riyadhDayStartUtc(query.from) : null,
  toUtc: query.to ? riyadhDayEndUtc(query.to) : null,
});

/** The production cost report is costs only: refused to a user who may not see them (as the financial statements). */
function needsCost(withCost: boolean): void {
  if (!withCost) throw new ForbiddenError('FORBIDDEN', 'You do not have permission to perform this action.');
}

/** Stored kinds are always valid (CHECK constraint); the fallback only satisfies the types. */
const productKind = (value: string): ProductKind => PRODUCT_KIND_VALUES.find((k) => k === value) ?? PRODUCT_KINDS.STOCKED;

/**
 * Each prepared product over the period (decision D2a): its balance at the
 * start and at the end, each the balance after its last movement before that
 * moment, and what moved it between them, by movement type. A product taken
 * out of use is listed only when it moved in the period or holds stock.
 */
async function preparedProducts(query: ReportQuery): Promise<ProductionReports['prepared-products']> {
  const { fromUtc, toUtc } = window(query);
  const kind = PRODUCT_KINDS.PREPARED;
  const [products, opening, closing, moved] = await Promise.all([
    reports.productsOfKind(kysely, kind),
    fromUtc === null ? Promise.resolve(new Map<number, number>()) : reports.balancesBefore(kysely, fromUtc, kind),
    reports.balancesBefore(kysely, toUtc, kind),
    reports.movementsByType(kysely, fromUtc, toUtc, { kind }),
  ]);

  const rows: PreparedProductRow[] = [];
  for (const p of products) {
    const figures = { produced: 0, sold: 0, wasted: 0, used: 0, other: 0 };
    let movedInPeriod = false;
    for (const m of moved) {
      if (m.product_id !== p.id) continue;
      movedInPeriod = true;
      const net = m.qty_in - m.qty_out;
      switch (m.type) {
        case MOVEMENT_TYPES.PRODUCTION_IN:
          figures.produced += net;
          break;
        case MOVEMENT_TYPES.PRODUCTION_VOID:
          // A void takes back what its batch made, and gives back what it used.
          figures.produced -= m.qty_out;
          figures.used -= m.qty_in;
          break;
        case MOVEMENT_TYPES.SALE:
        case MOVEMENT_TYPES.RETURN:
          figures.sold -= net;
          break;
        case MOVEMENT_TYPES.WASTE:
          figures.wasted -= net;
          break;
        case MOVEMENT_TYPES.PRODUCTION_OUT:
          figures.used -= net;
          break;
        default:
          figures.other += net;
      }
    }
    const start = opening.get(p.id) ?? 0;
    const end = closing.get(p.id) ?? 0;
    if (!p.active && !movedInPeriod && start === 0 && end === 0) continue;
    rows.push({
      product_id: p.id,
      sku: p.sku,
      name_ar: p.name_ar,
      name_en: p.name_en,
      unit_ar: p.unit_ar,
      unit_en: p.unit_en,
      opening: roundQty(start),
      produced: roundQty(figures.produced),
      sold: roundQty(figures.sold),
      wasted: roundQty(figures.wasted),
      used: roundQty(figures.used),
      other: roundQty(figures.other),
      closing: roundQty(end),
    });
  }
  return {
    ...capped(rows),
    totals: {
      products: rows.length,
      produced: rows.filter((r) => r.produced > 0).length,
      out_of_stock: rows.filter((r) => r.closing <= 0).length,
      wasted: rows.filter((r) => r.wasted > 0).length,
    },
  };
}

/** Every purchase line as the supplier invoiced it (decision D1a), of one product when asked. */
async function purchaseItems(query: ReportQuery): Promise<ProductionReports['purchase-items']> {
  const { from, to } = bounds(query);
  const [rows, sums] = await Promise.all([
    reports.purchaseLines(kysely, from, to, query.productId, REPORT_ROW_LIMIT),
    reports.purchaseLineSums(kysely, from, to, query.productId),
  ]);
  return {
    rows,
    row_count: sums.count,
    totals: { lines: sums.count, subtotal: roundMoney(sums.subtotal), vat: roundMoney(sums.vat), total: roundMoney(sums.total) },
  };
}

/** What production used of each ingredient, at the cost each movement kept; the largest cost first. */
async function rawConsumption(query: ReportQuery, withCost: boolean): Promise<ProductionReports['raw-consumption']> {
  const { fromUtc, toUtc } = window(query);
  const used = await reports.consumption(kysely, fromUtc, toUtc);
  const rows = used
    .map((u) => ({
      product_id: u.product_id,
      sku: u.sku,
      name_ar: u.name_ar,
      name_en: u.name_en,
      unit_ar: u.unit_ar,
      unit_en: u.unit_en,
      kind: productKind(u.kind),
      used: roundQty(u.used),
      returned: roundQty(u.returned),
      net: roundQty(u.used - u.returned),
      cost: withCost ? roundMoney(u.used_cost - u.returned_cost) : null,
    }))
    .sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || a.product_id - b.product_id);
  return {
    ...capped(rows),
    totals: { products: rows.length, cost: withCost ? sumMoney(rows.map((r) => r.cost ?? 0)) : null },
  };
}

/** The active batches per business day and product: how many, what they made, what it cost. */
async function dailyProduction(query: ReportQuery, withCost: boolean): Promise<ProductionReports['daily-production']> {
  const { from, to } = bounds(query);
  const days = await reports.batchesByDay(kysely, from, to);
  const rows = days.map((d) => ({ ...d, qty: roundQty(d.qty), total_cost: withCost ? roundMoney(d.total_cost) : null }));
  return {
    ...capped(rows),
    totals: {
      batches: rows.reduce((sum, r) => sum + r.batches, 0),
      days: new Set(rows.map((r) => r.business_date)).size,
      total_cost: withCost ? sumMoney(days.map((d) => d.total_cost)) : null,
    },
  };
}

/**
 * Each active batch's cost per unit beside its recipe's at today's costs
 * (decision D3a): the recipe as it is now, each ingredient at its cost now,
 * as the production screen estimates a batch before it is made.
 */
async function productionCost(query: ReportQuery, withCost: boolean): Promise<ProductionReports['production-cost']> {
  needsCost(withCost);
  const { from, to } = bounds(query);
  const batches = await reports.batches(kysely, from, to);
  const recipes = await reports.recipeCosts(kysely, [...new Set(batches.map((b) => b.product_id))]);
  const estimates = new Map([...recipes].map(([productId, r]) => [productId, batchCost(r.lines, r.yield_qty).unitCost]));

  let estimateCost = 0;
  let difference = 0;
  const rows = batches.map((b): ProductionCostRow => {
    const estimate = estimates.get(b.product_id) ?? null;
    const diff = estimate === null ? null : roundCost(b.unit_cost - estimate);
    if (estimate !== null) {
      estimateCost += estimate * b.qty;
      difference += b.total_cost - estimate * b.qty;
    }
    return {
      ...b,
      qty: roundQty(b.qty),
      estimate_unit_cost: estimate,
      difference: diff,
      difference_pct: diff === null || estimate === null || estimate <= 0 ? null : Math.round((diff / estimate) * 10_000) / 100,
    };
  });
  return {
    ...capped(rows),
    totals: {
      batches: rows.length,
      total_cost: sumMoney(batches.map((b) => b.total_cost)),
      estimate_cost: roundMoney(estimateCost),
      difference: roundMoney(difference),
    },
  };
}

/** Each report by the name in its path (GET /api/v1/reports/<name>). */
export const productionReports: { [K in ProductionReportName]: (query: ReportQuery, withCost: boolean) => Promise<ProductionReports[K]> } = {
  'prepared-products': preparedProducts,
  'purchase-items': purchaseItems,
  'raw-consumption': rawConsumption,
  'daily-production': dailyProduction,
  'production-cost': productionCost,
};

/** The paths, in the screen's order. */
export const PRODUCTION_REPORT_NAMES: readonly ProductionReportName[] = ['prepared-products', 'raw-consumption', 'daily-production', 'production-cost', 'purchase-items'];
