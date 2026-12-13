import { z } from 'zod';
import { hasAtMost3Decimals } from '../units';
import {
  INPUT_LIMITS,
  isBlankNumber,
  isMissing,
  problemsOf,
  rule,
  textField,
  toNumberInput,
  type FieldProblem,
  type Parsed,
  type Raw,
} from './common';

/**
 * Recipes and production batches (owner, 2026-12-13, stage B). The rules that
 * need the stored products and units (is the ingredient stocked? does its unit
 * convert?) are applied by the production module.
 */

/** At most this many ingredients in one recipe. */
export const RECIPE_MAX_LINES = 50;

export interface RecipeLineInput {
  component_id: number;
  /** In `unit_id`, or in the ingredient's base unit when no unit is sent. */
  qty: number;
  unit_id: number | null;
}

export interface RecipeInput {
  yield_qty: number;
  notes: string;
  lines: RecipeLineInput[];
}

export interface ProductionInput {
  product_id: number;
  qty: number;
  notes: string;
}

const fail = (problems: FieldProblem[]): { ok: false; problems: FieldProblem[] } => ({ ok: false, problems });

/** Above 0, at most 3 decimals, at most 1,000,000; whether it must be whole depends on its unit (checked by the module). */
const positiveQty = (field: string) =>
  z.preprocess(
    toNumberInput,
    z
      .number({ error: `${field} must be a number.` })
      .refine((v) => Number.isFinite(v) && v > 0, rule('MUST_BE_POSITIVE', `${field} must be greater than 0.`))
      .refine((v) => hasAtMost3Decimals(v), rule('TOO_MANY_DECIMALS', `${field} has more than 3 decimals.`))
      .refine((v) => v <= INPUT_LIMITS.maxQty, rule('TOO_LARGE', `${field} is too large.`))
  );

/** A positive whole id, or 0 (refused) when it is not one. */
const toId = (value: unknown): number => {
  const n = Number(toNumberInput(value));
  return Number.isInteger(n) && n > 0 ? n : 0;
};

const headerFields = z.object({
  yield_qty: positiveQty('yield_qty'),
  notes: textField('notes', INPUT_LIMITS.notes),
});

/**
 * A recipe as sent: how many of the product one round makes (1 when not
 * sent: a recipe per skewer) and its ingredients, each once, with a quantity
 * above 0 in the unit sent (or the ingredient's base unit). Problems name the
 * line: lines.2.qty.
 */
export function parseRecipe(raw: Raw): Parsed<RecipeInput> {
  const header = headerFields.safeParse({
    yield_qty: isBlankNumber(raw.yield_qty) ? 1 : raw.yield_qty,
    notes: isMissing(raw.notes) ? '' : raw.notes,
  });
  if (!header.success) return fail(problemsOf(header.error));
  if (!Array.isArray(raw.lines) || raw.lines.length === 0) {
    return fail([{ field: 'lines', reason: 'REQUIRED', message: 'A recipe needs at least one ingredient.' }]);
  }
  if (raw.lines.length > RECIPE_MAX_LINES) {
    return fail([{ field: 'lines', reason: 'TOO_LARGE', message: `A recipe has at most ${RECIPE_MAX_LINES} ingredients.` }]);
  }
  const lines: RecipeLineInput[] = [];
  const seen = new Set<number>();
  for (const [index, entry] of raw.lines.entries()) {
    const item: Record<string, unknown> = entry !== null && typeof entry === 'object' ? { ...entry } : {};
    const field = (name: string) => `lines.${index}.${name}`;
    const componentId = toId(item.component_id);
    if (componentId === 0) return fail([{ field: field('component_id'), reason: 'REQUIRED', message: 'Each line needs an ingredient.' }]);
    if (seen.has(componentId)) return fail([{ field: field('component_id'), reason: 'DUPLICATE', message: 'An ingredient is listed twice.' }]);
    seen.add(componentId);
    const qty = positiveQty(field('qty')).safeParse(item.qty ?? Number.NaN);
    if (!qty.success) return fail([{ ...problemsOf(qty.error)[0], field: field('qty') }]);
    const unitId = isBlankNumber(item.unit_id) ? null : toId(item.unit_id);
    if (unitId === 0) return fail([{ field: field('unit_id'), reason: 'NOT_FOUND', message: 'Unknown unit.' }]);
    lines.push({ component_id: componentId, qty: qty.data, unit_id: unitId });
  }
  return { ok: true, value: { yield_qty: header.data.yield_qty, notes: header.data.notes, lines } };
}

const batchFields = z.object({
  qty: positiveQty('qty'),
  notes: textField('notes', INPUT_LIMITS.notes),
});

/** A production batch as sent: the prepared product, how many to make, and a note. */
export function parseProduction(raw: Raw): Parsed<ProductionInput> {
  const productId = toId(raw.product_id);
  const parsed = batchFields.safeParse({ qty: raw.qty ?? Number.NaN, notes: isMissing(raw.notes) ? '' : raw.notes });
  const problems = [
    ...(productId === 0 ? [{ field: 'product_id', reason: 'REQUIRED' as const, message: 'product_id is required.' }] : []),
    ...(parsed.success ? [] : problemsOf(parsed.error)),
  ];
  if (problems.length > 0 || !parsed.success) return fail(problems);
  return { ok: true, value: { product_id: productId, qty: parsed.data.qty, notes: parsed.data.notes } };
}
