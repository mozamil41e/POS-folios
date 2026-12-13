import { roundCost, roundQty } from './money';

/**
 * Units of measure (owner, 2026-12-13, the restaurant manager's spec, stage A).
 * Shared by the server and the forms, so a purchase line shows what the
 * server will add to stock before it is saved.
 *
 * Every product keeps its stock in one base unit (products.base_unit_id). It
 * may be bought in other units (product_units), each converted to the base
 * unit by a factor, or by the actual quantity entered when it is received (a
 * carton of meat weighs what it weighs). Sales stay in the base unit
 * (decision 6).
 *
 * A unit has a dimension. Count, mass and volume units have a fixed size in
 * their dimension's smallest unit (g = 1, kg = 1000; ml = 1, L = 1000; piece
 * = 1), so two of the same dimension convert by themselves. A package
 * (carton, box, pack, or a unit the restaurant adds) has no fixed size: what
 * it holds is set per product.
 */

export const UNIT_DIMENSIONS = ['count', 'mass', 'volume', 'package'] as const;
export type UnitDimension = (typeof UNIT_DIMENSIONS)[number];

export interface Unit {
  id: number;
  /** A standard unit's fixed code (piece, kg, ...); null for one the restaurant added. Names may change, codes never. */
  code: string | null;
  name_ar: string;
  name_en: string;
  dimension: UnitDimension;
  /** Its size in the dimension's smallest unit; null for a package. */
  base_size: number | null;
  created_at: string;
}

/** A unit a product is bought in, besides its base unit. */
export interface ProductUnit {
  unit_id: number;
  /** Base units in one of it; null when the quantity is entered on receipt. */
  factor: number | null;
  /** 1: the actual quantity (a carton's weight) is entered on every receipt. */
  weighed: number;
  /** 1: the purchase form starts on it. At most one per product. */
  is_default: number;
}

/** What a unit needs to convert (a stored unit, or one in a form). */
export type UnitShape = Pick<Unit, 'id' | 'dimension' | 'base_size'>;

/** The units every database starts with (migration 011), in this order. */
export const STANDARD_UNITS: ReadonlyArray<{
  code: string;
  name_ar: string;
  name_en: string;
  dimension: UnitDimension;
  base_size: number | null;
  /** Other ways the same unit was typed as free text before units existed. */
  aliases: readonly string[];
}> = [
  { code: 'piece', name_ar: 'حبة', name_en: 'Piece', dimension: 'count', base_size: 1, aliases: ['حبه', 'قطعة', 'قطعه', 'pcs', 'pc', 'piece', 'pieces'] },
  { code: 'unit', name_ar: 'وحدة', name_en: 'Unit', dimension: 'count', base_size: 1, aliases: ['وحده', 'unit', 'units'] },
  { code: 'carton', name_ar: 'كرتونة', name_en: 'Carton', dimension: 'package', base_size: null, aliases: ['كرتونه', 'كرتون', 'carton', 'ctn'] },
  { code: 'box', name_ar: 'صندوق', name_en: 'Box', dimension: 'package', base_size: null, aliases: ['box'] },
  { code: 'pack', name_ar: 'عبوة', name_en: 'Pack', dimension: 'package', base_size: null, aliases: ['عبوه', 'علبة', 'علبه', 'باكت', 'pack'] },
  { code: 'kg', name_ar: 'كجم', name_en: 'kg', dimension: 'mass', base_size: 1000, aliases: ['كيلو', 'كيلوجرام', 'كيلو جرام', 'كغ', 'kg', 'kilo', 'kilogram'] },
  { code: 'g', name_ar: 'جم', name_en: 'g', dimension: 'mass', base_size: 1, aliases: ['جرام', 'غرام', 'غ', 'g', 'gram', 'gm'] },
  { code: 'l', name_ar: 'لتر', name_en: 'L', dimension: 'volume', base_size: 1000, aliases: ['l', 'liter', 'litre', 'ltr'] },
  { code: 'ml', name_ar: 'مل', name_en: 'ml', dimension: 'volume', base_size: 1, aliases: ['ملي', 'ml', 'مل لتر'] },
];

const textKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

/** The code of the standard unit a unit text names (its name or one of its aliases), if any. */
export function standardUnitCode(text: string): string | undefined {
  const key = textKey(text);
  if (!key) return undefined;
  const found = STANDARD_UNITS.find(
    (u) => textKey(u.name_ar) === key || textKey(u.name_en) === key || u.aliases.some((a) => textKey(a) === key)
  );
  return found?.code;
}

/** Weights and volumes take up to 3 decimals (7.25 kg); pieces and packages are whole. */
export const allowsFraction = (unit: Pick<Unit, 'dimension'>): boolean => unit.dimension === 'mass' || unit.dimension === 'volume';

/** At most 3 decimals: what DECIMAL(14,3) keeps. */
export const hasAtMost3Decimals = (value: number): boolean => roundQty(value) === Number(value.toPrecision(15));

/** Whether a quantity in this unit is acceptable: whole, or up to 3 decimals for a weight or a volume. */
export function quantityFits(qty: number, unit: Pick<Unit, 'dimension'>): boolean {
  return allowsFraction(unit) ? hasAtMost3Decimals(qty) : Number.isInteger(qty);
}

/**
 * The factor between two units that convert by themselves: the same unit
 * (1), or two of one fixed dimension (kg → g = 1000). Null otherwise: a
 * package, or another dimension, needs a factor set for the product.
 */
export function fixedFactor(unit: UnitShape, base: UnitShape): number | null {
  if (unit.id === base.id) return 1;
  if (unit.dimension === 'package' || unit.dimension !== base.dimension) return null;
  if (!unit.base_size || !base.base_size) return null;
  return roundCost(unit.base_size / base.base_size);
}

export type PurchaseUnitProblem = 'IS_BASE_UNIT' | 'FACTOR_REQUIRED';

/**
 * A purchase unit for a product with this base unit, as it will be stored. A
 * unit that converts by itself takes its fixed factor (what was sent is not
 * used); any other needs a factor above 0, or the actual quantity on receipt
 * (`weighed`). That refuses, for instance, kilograms for a product counted in
 * pieces until a piece's weight is known: the spec's incompatible units.
 */
export function resolvePurchaseUnit(
  unit: UnitShape,
  base: UnitShape,
  sent: { factor: number | null; weighed: boolean }
): { ok: true; factor: number | null; weighed: boolean } | { ok: false; reason: PurchaseUnitProblem } {
  if (unit.id === base.id) return { ok: false, reason: 'IS_BASE_UNIT' };
  const fixed = fixedFactor(unit, base);
  if (fixed !== null) return { ok: true, factor: fixed, weighed: false };
  if (sent.weighed) return { ok: true, factor: null, weighed: true };
  if (sent.factor !== null && sent.factor > 0) return { ok: true, factor: roundCost(sent.factor), weighed: false };
  return { ok: false, reason: 'FACTOR_REQUIRED' };
}

/**
 * The units the actual quantity of a weighed line may be entered in: the base
 * unit, and those of its fixed dimension (a weight in kg or g for meat kept in g).
 */
export function actualUnitsFor<U extends UnitShape>(base: U, units: readonly U[]): U[] {
  if (base.dimension === 'package') return [base];
  return [base, ...units.filter((u) => u.id !== base.id && fixedFactor(u, base) !== null)];
}

/** A quantity in a unit, in base units (3 decimals). */
export const toBaseQty = (qty: number, factor: number): number => roundQty(qty * factor);

/** The most a line may add to stock in base units (a thousand tonnes in grams): far below DECIMAL(14,3). */
export const MAX_BASE_QTY = 1_000_000_000;

export interface ReceivedQuantity {
  /** The unit it was bought in (the base unit when none was chosen). */
  unit: Unit;
  /** Base units in one of it: fixed, or the actual quantity over the quantity bought. */
  factor: number;
  /** What enters stock, in the base unit. */
  baseQty: number;
}

export type ReceivedProblem = {
  field: 'unit_id' | 'qty' | 'actual_qty' | 'actual_unit_id';
  reason: 'UNIT_NOT_ALLOWED' | 'NOT_INTEGER' | 'ACTUAL_QTY_REQUIRED' | 'UNIT_INCOMPATIBLE' | 'MUST_BE_POSITIVE' | 'TOO_LARGE';
};

/**
 * What a purchase line adds to stock (owner, 2026-12-13): `qty` of the unit
 * it was bought in, converted to the product's base unit by the unit's
 * factor, or by the actual quantity received (`actual_qty` in
 * `actual_unit_id`, the base unit when none) for a unit received by weight. The
 * base unit itself is always allowed; another unit only when it is one of the
 * product's purchase units. Pieces and packages stay whole, on both sides.
 * The server decides with this; the purchase form shows the same figures.
 */
export function receivedQuantity(
  line: { unit_id: number | null; qty: number; actual_qty: number | null; actual_unit_id: number | null },
  base: Unit,
  purchaseUnits: readonly ProductUnit[],
  units: ReadonlyMap<number, Unit>
): { ok: true; value: ReceivedQuantity } | { ok: false; problem: ReceivedProblem } {
  const fail = (field: ReceivedProblem['field'], reason: ReceivedProblem['reason']) => ({ ok: false as const, problem: { field, reason } });
  const unitId = line.unit_id ?? base.id;
  if (unitId === base.id) {
    if (!quantityFits(line.qty, base)) return fail('qty', 'NOT_INTEGER');
    if (line.qty > MAX_BASE_QTY) return fail('qty', 'TOO_LARGE');
    return { ok: true, value: { unit: base, factor: 1, baseQty: roundQty(line.qty) } };
  }
  const bought = purchaseUnits.find((u) => u.unit_id === unitId);
  const unit = units.get(unitId);
  if (!bought || !unit) return fail('unit_id', 'UNIT_NOT_ALLOWED');
  if (!quantityFits(line.qty, unit)) return fail('qty', 'NOT_INTEGER');

  let baseQty: number;
  if (bought.weighed === 1) {
    if (line.actual_qty === null) return fail('actual_qty', 'ACTUAL_QTY_REQUIRED');
    const actualUnit = units.get(line.actual_unit_id ?? base.id);
    const factor = actualUnit ? fixedFactor(actualUnit, base) : null;
    if (!actualUnit || factor === null) return fail('actual_unit_id', 'UNIT_INCOMPATIBLE');
    baseQty = toBaseQty(line.actual_qty, factor);
    if (!quantityFits(baseQty, base)) return fail('actual_qty', 'NOT_INTEGER');
  } else {
    baseQty = toBaseQty(line.qty, bought.factor ?? 0);
    if (!quantityFits(baseQty, base)) return fail('qty', 'NOT_INTEGER');
  }
  if (!(baseQty > 0)) return fail(bought.weighed === 1 ? 'actual_qty' : 'qty', 'MUST_BE_POSITIVE');
  if (baseQty > MAX_BASE_QTY) return fail(bought.weighed === 1 ? 'actual_qty' : 'qty', 'TOO_LARGE');
  return { ok: true, value: { unit, factor: roundCost(baseQty / line.qty), baseQty } };
}

/**
 * A line's cost per base unit, before VAT: what the line cost before VAT over
 * what entered stock. Prices typed before VAT keep their exact figure (the
 * price over the factor); prices typed with VAT start from the line's net
 * amount, as before units (owner, 2026-12-12).
 */
export function baseUnitCost(unitPrice: number, qty: number, baseQty: number, lineNet: number, pricesIncludeVat: boolean): number {
  if (!(baseQty > 0)) return 0;
  return roundCost((pricesIncludeVat ? lineNet : unitPrice * qty) / baseQty);
}
