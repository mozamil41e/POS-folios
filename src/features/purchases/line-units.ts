import type { Product, ProductUnit, Unit } from '../../../shared/types';
import { roundQty } from '../../../shared/money';
import { allowsFraction, receivedQuantity, type ReceivedProblem, type ReceivedQuantity } from '../../../shared/units';
import type { DraftLine, PurchasePayload } from './types';

/**
 * A purchase line's units (owner, 2026-12-13, stage A): the product's base
 * unit and the units it is bought in, the line's starting unit, and what it
 * adds to stock, with the rule the server applies (shared/units.ts). Its
 * price starts at 0, to be typed from the supplier's invoice (owner,
 * 2026-12-15; before, the product's cost was offered).
 */

export interface LineUnits {
  base: Unit | undefined;
  /** The base unit first, then its purchase units. */
  choices: Unit[];
  purchaseUnits: ProductUnit[];
}

export function lineUnits(product: Product | undefined, units: readonly Unit[]): LineUnits {
  const base = product ? units.find((u) => u.id === product.base_unit_id) : undefined;
  const purchaseUnits = product?.purchase_units ?? [];
  if (!base) return { base: undefined, choices: [], purchaseUnits };
  const bought = purchaseUnits.map((pu) => units.find((u) => u.id === pu.unit_id)).filter((u): u is Unit => u !== undefined);
  return { base, choices: [base, ...bought], purchaseUnits };
}

/** A new line: in the product's default purchase unit when it has one, else its base unit, priced 0. */
export function startingLine(product: Product, units: readonly Unit[]): DraftLine {
  const { base, purchaseUnits } = lineUnits(product, units);
  const preferred = base ? purchaseUnits.find((u) => u.is_default === 1 && units.some((x) => x.id === u.unit_id)) : undefined;
  const unitId = preferred ? preferred.unit_id : null;
  return {
    product_id: product.id,
    sku: product.sku,
    name_ar: product.name_ar,
    name_en: product.name_en,
    // One of its default purchase unit; in its base unit the quantity is left
    // empty (0) to be typed, never a sample 10 (owner, 2026-12-14).
    qty: preferred ? 1 : 0,
    // Typed from the supplier's invoice (owner, 2026-12-15): saving a line
    // still at 0 asks whether it came free (PurchaseFormModal).
    unit_cost: 0,
    tax_rate: product.tax_rate,
    unit_id: unitId,
    actual_qty: '',
    actual_unit_id: null,
  };
}

/** The line in another unit: its price back to 0, since the one typed was for the other unit (owner, 2026-12-15, option 2a). */
export function inUnit(line: DraftLine, product: Product | undefined, units: readonly Unit[], unitId: number): DraftLine {
  const { base } = lineUnits(product, units);
  return {
    ...line,
    unit_id: unitId === base?.id ? null : unitId,
    unit_cost: 0,
    actual_qty: '',
    actual_unit_id: null,
  };
}

/** The unit the line is bought in. */
export const unitOfLine = (line: DraftLine, lu: LineUnits): Unit | undefined =>
  line.unit_id === null ? lu.base : lu.choices.find((u) => u.id === line.unit_id);

/** Whether the line's unit is received by weight. */
export const isWeighed = (line: DraftLine, lu: LineUnits): boolean =>
  line.unit_id !== null && lu.purchaseUnits.some((u) => u.unit_id === line.unit_id && u.weighed === 1);

/** What the line adds to stock, or why it cannot; null when the units are not known (none loaded). */
export function lineReceived(
  line: DraftLine,
  lu: LineUnits,
  units: readonly Unit[]
): { ok: true; value: ReceivedQuantity } | { ok: false; problem: ReceivedProblem } | null {
  if (!lu.base) return null;
  const actual = line.actual_qty.trim() === '' ? null : Number(line.actual_qty);
  return receivedQuantity(
    { unit_id: line.unit_id, qty: line.qty, actual_qty: actual !== null && Number.isFinite(actual) ? actual : null, actual_unit_id: line.actual_unit_id },
    lu.base,
    lu.purchaseUnits,
    new Map(units.map((u) => [u.id, u]))
  );
}

/**
 * The line as sent: the unit only when it is not the base unit, the actual
 * weight only for a unit received by weight (the request is the same as
 * before units otherwise). A quantity is whole unless its unit is a weight
 * or a volume; without the units it stays whole, as before.
 */
export function itemOf(line: DraftLine, lu: LineUnits): PurchasePayload['items'][number] {
  const unit = unitOfLine(line, lu);
  const qty = unit && allowsFraction(unit) ? roundQty(Math.max(0, line.qty)) : Math.max(1, Math.floor(line.qty));
  const item: PurchasePayload['items'][number] = { product_id: line.product_id, qty, unit_cost: Math.max(0, line.unit_cost), tax_rate: line.tax_rate };
  if (line.unit_id !== null && line.unit_id !== lu.base?.id) item.unit_id = line.unit_id;
  if (isWeighed(line, lu)) {
    if (line.actual_qty.trim() !== '') item.actual_qty = Number(line.actual_qty);
    if (line.actual_unit_id !== null) item.actual_unit_id = line.actual_unit_id;
  }
  return item;
}
