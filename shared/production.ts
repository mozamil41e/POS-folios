import { roundCost, roundQty } from './money';
import { quantityFits, type Unit } from './units';

/**
 * Production (owner, 2026-12-13, the restaurant manager's spec, stage B).
 * Shared by the server and the production screen, so the screen shows what a
 * batch will take and cost before it is confirmed; the server decides, on
 * the stock and costs it has locked.
 *
 * A batch takes exactly what the recipe says (decision B1): each
 * ingredient's quantity × the quantity made ÷ the recipe's yield, in the
 * ingredient's base unit. 20 skewers of a one-skewer recipe of 120 g of meat
 * take 2400 g.
 */

export interface IngredientNeed {
  component_id: number;
  /** In the ingredient's base unit, 3 decimals. */
  qty: number;
}

/** What a batch of `qty` takes of each ingredient of a recipe that makes `yieldQty`. */
export function needsFor(
  lines: ReadonlyArray<{ component_id: number; qty: number }>,
  yieldQty: number,
  qty: number
): IngredientNeed[] {
  return lines.map((line) => ({ component_id: line.component_id, qty: roundQty((line.qty * qty) / yieldQty) }));
}

/**
 * Whether a need cannot be taken from an ingredient kept in this unit: part of
 * a piece or a package (decision B2). A recipe of 3 skewers to one bread asks
 * 0.667 of a bread for 2 skewers; the batch is refused rather than rounded.
 */
export const isPartOfPiece = (qty: number, unit: Pick<Unit, 'dimension'>): boolean => !quantityFits(qty, unit);

export interface Shortage {
  component_id: number;
  needed: number;
  available: number;
}

/** Every ingredient the stock cannot cover, in recipe order (the manager's test 6: all of them, not the first). */
export function shortagesOf(needs: readonly IngredientNeed[], available: (componentId: number) => number): Shortage[] {
  return needs.flatMap((need) => {
    const stock = available(need.component_id);
    return need.qty > stock ? [{ component_id: need.component_id, needed: need.qty, available: stock }] : [];
  });
}

export interface BatchCost {
  /** Each ingredient's quantity at its cost, in the order given. */
  lineCosts: number[];
  total: number;
  /** Per unit made: what the product's moving average takes in. */
  unitCost: number;
}

/**
 * What a batch cost: each ingredient at its cost per base unit when used (its
 * moving average, decision 1), added up once and rounded to 6 decimals.
 * 2400 g at 0.02, 900 g at 0.01, 100 ml at 0.009 and 40 breads at 0.25 are
 * 67.9 for 20 skewers: 3.395 each.
 */
export function batchCost(lines: ReadonlyArray<{ qty: number; unit_cost: number }>, made: number): BatchCost {
  const total = roundCost(lines.reduce((sum, line) => sum + line.qty * line.unit_cost, 0));
  return {
    lineCosts: lines.map((line) => roundCost(line.qty * line.unit_cost)),
    total,
    unitCost: made > 0 ? roundCost(total / made) : 0,
  };
}
