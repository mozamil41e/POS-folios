import { batchCost, isPartOfPiece, needsFor } from '../../../shared/production';
import { roundCost } from '../../../shared/money';
import type { Language, Product, Recipe, Unit } from '../../../shared/types';
import { baseUnitOf, productUnitName } from '../../units';

/**
 * What the production screen shows before a batch or a recipe is saved
 * (owner, 2026-12-13, stage B): the same rules as the server
 * (shared/production.ts) on the stock and costs the screen holds. The server
 * decides, on the rows it has locked.
 */

/** A product's name in the user's language; an English name left empty shows the Arabic one. */
export const nameOf = (p: Pick<Product, 'name_ar' | 'name_en'>, lang: Language): string => (lang === 'en' && p.name_en ? p.name_en : p.name_ar);

/** A quantity as the screens write it: up to 3 decimals, Latin digits (as the amounts). */
export const qtyText = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 3 });

/** A cost per unit: up to 4 decimals (3.395 a skewer), with the currency. */
export function unitCostText(amount: number, lang: Language): string {
  const formatted = amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return lang === 'ar' ? `${formatted} ر.س` : `${formatted} SAR`;
}

export interface NeedRow {
  product: Product | undefined;
  componentId: number;
  name: string;
  unit: string;
  needed: number;
  available: number;
  short: boolean;
  /** Part of a piece or a package (decision B2): refused. */
  part: boolean;
  /** The ingredient's cost per base unit today; undefined when this user may not see costs. */
  unitCost: number | undefined;
  lineCost: number | undefined;
}

export interface BatchPreview {
  rows: NeedRow[];
  short: boolean;
  part: boolean;
  /** An ingredient with no cost: the batch would cost less than it really does. */
  zeroCost: boolean;
  total: number | undefined;
  unitCost: number | undefined;
}

/** What a batch of `qty` would take, from the recipe and the products the screen holds. */
export function previewBatch(recipe: Recipe, qty: number, products: readonly Product[], units: readonly Unit[], lang: Language, showCost: boolean): BatchPreview {
  const byId = new Map(products.map((p) => [p.id, p]));
  const needs = needsFor(recipe.lines, recipe.yield_qty, qty);
  const rows = needs.map((need): NeedRow => {
    const product = byId.get(need.component_id);
    const unit = product ? baseUnitOf(product, units) : undefined;
    const available = product?.stock_qty ?? 0;
    const unitCost = showCost ? (product?.cost_price ?? 0) : undefined;
    return {
      product,
      componentId: need.component_id,
      name: product ? nameOf(product, lang) : `#${need.component_id}`,
      unit: product ? productUnitName(product, units, lang) : '',
      needed: need.qty,
      available,
      short: need.qty > available,
      part: unit !== undefined && isPartOfPiece(need.qty, unit),
      unitCost,
      lineCost: unitCost === undefined ? undefined : roundCost(need.qty * unitCost),
    };
  });
  const cost = showCost ? batchCost(rows.map((r) => ({ qty: r.needed, unit_cost: r.unitCost ?? 0 })), qty) : undefined;
  return {
    rows,
    short: rows.some((r) => r.short),
    part: rows.some((r) => r.part),
    zeroCost: showCost && rows.some((r) => !(Number(r.unitCost) > 0)),
    total: cost?.total,
    unitCost: cost?.unitCost,
  };
}

/** What one unit of a recipe's product costs today, from its ingredients' costs. */
export function recipeUnitCost(lines: ReadonlyArray<{ component_id: number; qty: number }>, yieldQty: number, products: readonly Product[]): number {
  const byId = new Map(products.map((p) => [p.id, p]));
  return batchCost(lines.map((l) => ({ qty: l.qty, unit_cost: byId.get(l.component_id)?.cost_price ?? 0 })), yieldQty).unitCost;
}
