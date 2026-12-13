import { z } from 'zod';
import { UNIT_DIMENSIONS, type ProductUnit, type UnitDimension } from '../units';
import {
  INPUT_LIMITS,
  inFormat,
  isBlankNumber,
  isMissing,
  problemsOf,
  requiredTextField,
  rule,
  textField,
  toNumberInput,
  type FieldProblem,
  type Parsed,
  type Raw,
} from './common';

/**
 * Units of measure (owner, 2026-12-13, stage A): a new unit, a unit's new
 * names, and the purchase units sent with a product. The rules that need the
 * stored units (does a unit convert to the base unit?) are in shared/units.ts
 * and applied by the inventory module.
 */

const fail = (problems: FieldProblem[]): { ok: false; problems: FieldProblem[] } => ({ ok: false, problems });

const isDimension = (value: string): value is UnitDimension => (UNIT_DIMENSIONS as readonly string[]).includes(value);

/** The largest size a unit may have in its dimension's smallest unit (a tonne in grams, a cubic metre in ml). */
const MAX_UNIT_SIZE = 1_000_000;

export interface UnitNamesInput {
  name_ar: string;
  name_en: string;
}

export interface UnitInput extends UnitNamesInput {
  dimension: UnitDimension;
  base_size: number | null;
}

const namesFor = (kept?: Partial<UnitNamesInput>) =>
  z.object({
    name_ar: requiredTextField('name_ar', INPUT_LIMITS.unit).superRefine(inFormat('name_ar', 'arabic', kept?.name_ar)),
    name_en: textField('name_en', INPUT_LIMITS.unit).superRefine(inFormat('name_en', 'english', kept?.name_en)),
  });

/** The fields of a new unit (the API documentation's shape). */
export const unitFields = namesFor().extend({
  dimension: z.enum(UNIT_DIMENSIONS),
  base_size: z.number().nullable(),
});

/** A unit's names (PATCH): what is not sent stays. Its dimension and size never change once made. */
export function parseUnitNames(raw: Raw, existing?: UnitNamesInput): Parsed<UnitNamesInput> {
  const text = (key: keyof UnitNamesInput) => (isMissing(raw[key]) ? (existing?.[key] ?? '') : raw[key]);
  const parsed = namesFor(existing).safeParse({ name_ar: text('name_ar'), name_en: text('name_en') });
  if (!parsed.success) return fail(problemsOf(parsed.error));
  return { ok: true, value: parsed.data };
}

/**
 * A new unit: its names, its dimension (count, mass, volume or package) and,
 * unless it is a package, its size in the dimension's smallest unit (a dozen
 * = 12 pieces, a tonne = 1,000,000 g). A package's size is set per product.
 */
export function parseUnit(raw: Raw): Parsed<UnitInput> {
  const names = parseUnitNames(raw);
  const problems = names.ok ? [] : [...names.problems];
  const sentDimension = isMissing(raw.dimension) ? '' : String(raw.dimension).trim();
  const dimension = isDimension(sentDimension) ? sentDimension : null;
  if (dimension === null) {
    problems.push({ field: 'dimension', reason: sentDimension ? 'INVALID_CHOICE' : 'REQUIRED', message: 'dimension must be count, mass, volume or package.' });
  }
  let size: number | null = null;
  if (dimension !== null && dimension !== 'package') {
    const parsed = z
      .object({
        base_size: z.preprocess(
          toNumberInput,
          z
            .number({ error: 'base_size must be a number.' })
            .refine((v) => v > 0, rule('MUST_BE_POSITIVE', 'base_size must be greater than 0.'))
            .refine((v) => v <= MAX_UNIT_SIZE, rule('TOO_LARGE', 'base_size is too large.'))
        ),
      })
      .safeParse({ base_size: isBlankNumber(raw.base_size) ? Number.NaN : raw.base_size });
    if (parsed.success) size = parsed.data.base_size;
    else problems.push(...problemsOf(parsed.error));
  }
  if (!names.ok || problems.length > 0 || dimension === null) return fail(problems);
  return { ok: true, value: { ...names.value, dimension, base_size: size } };
}

// ------------------------------------------------------------ product units

/** A purchase unit as sent with a product: its factor is checked against the base unit by the inventory module. */
export interface PurchaseUnitInput {
  unit_id: number;
  factor: number | null;
  weighed: boolean;
  is_default: boolean;
}

const flag = (value: unknown) => value === true || value === 1 || value === '1' || value === 'true';

/**
 * The purchase units sent with a product (`purchase_units`), or null when the
 * field was not sent (an update keeps the stored ones). Each needs a unit id,
 * once; a factor, when sent, above 0 with at most 6 decimals; at most one is
 * the default. Problems name the entry: purchase_units.2.factor.
 */
export function parsePurchaseUnits(raw: Raw): Parsed<PurchaseUnitInput[] | null> {
  if (isMissing(raw.purchase_units)) return { ok: true, value: null };
  if (!Array.isArray(raw.purchase_units)) {
    return fail([{ field: 'purchase_units', reason: 'INVALID_CHOICE', message: 'purchase_units must be a list.' }]);
  }
  if (raw.purchase_units.length > 20) {
    return fail([{ field: 'purchase_units', reason: 'TOO_LARGE', message: 'A product has at most 20 purchase units.' }]);
  }
  const value: PurchaseUnitInput[] = [];
  const seen = new Set<number>();
  for (const [index, entry] of raw.purchase_units.entries()) {
    const item: Record<string, unknown> = entry !== null && typeof entry === 'object' ? { ...entry } : {};
    const field = (name: string) => `purchase_units.${index}.${name}`;
    const unitId = Number(toNumberInput(item.unit_id));
    if (!Number.isInteger(unitId) || unitId <= 0) {
      return fail([{ field: field('unit_id'), reason: 'REQUIRED', message: 'Each purchase unit needs a unit.' }]);
    }
    if (seen.has(unitId)) {
      return fail([{ field: field('unit_id'), reason: 'DUPLICATE', message: 'A unit is listed twice.' }]);
    }
    seen.add(unitId);
    let factor: number | null = null;
    if (!isBlankNumber(item.factor)) {
      const parsed = Number(toNumberInput(item.factor));
      if (!Number.isFinite(parsed)) return fail([{ field: field('factor'), reason: 'INVALID_NUMBER', message: 'factor must be a number.' }]);
      if (!(parsed > 0)) return fail([{ field: field('factor'), reason: 'MUST_BE_POSITIVE', message: 'factor must be greater than 0.' }]);
      if (parsed > INPUT_LIMITS.maxQty) return fail([{ field: field('factor'), reason: 'TOO_LARGE', message: 'factor is too large.' }]);
      factor = parsed;
    }
    value.push({ unit_id: unitId, factor, weighed: flag(item.weighed), is_default: flag(item.is_default) });
  }
  if (value.filter((u) => u.is_default).length > 1) {
    return fail([{ field: 'purchase_units', reason: 'INVALID_CHOICE', message: 'Only one purchase unit can be the default.' }]);
  }
  return { ok: true, value };
}

/** A stored purchase unit as the form and the API show it. */
export const toProductUnit = (input: { unit_id: number; factor: number | null; weighed: boolean; is_default: boolean }): ProductUnit => ({
  unit_id: input.unit_id,
  factor: input.factor,
  weighed: input.weighed ? 1 : 0,
  is_default: input.is_default ? 1 : 0,
});
