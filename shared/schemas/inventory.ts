import { z } from 'zod';
import { PRODUCT_KINDS, PRODUCT_KIND_VALUES, WASTE_REASONS, isWasteReason } from '../constants';
import { hasAtMost3Decimals } from '../units';
import type { ProductKind, WasteReason } from '../types';
import {
  INPUT_LIMITS,
  amountField,
  inFormat,
  isBlankNumber,
  isMissing,
  problemsOf,
  quantityField,
  requiredTextField,
  rule,
  textField,
  toNumberInput,
  wholeNumberField,
  type FieldProblem,
  type Parsed,
  type Raw,
} from './common';

/**
 * Inventory input rules (R2.4a): products, opening stock, categories and stock
 * movements. Same rules and reason codes as R1.10/R1.11c; used by the server
 * module and the CSV import (one validation for both).
 *
 * Each parse returns either the clean value or every problem (one per field):
 * the API reports the first, the CSV import shows them all.
 */
export type { Parsed };

const fail = (problems: FieldProblem[]): { ok: false; problems: FieldProblem[] } => ({ ok: false, problems });

// ----------------------------------------------------------------- products

/** What an existing product contributes when a field is not sent (PUT). */
export interface ProductDefaults {
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  cost_price?: number;
  sell_price: number;
  tax_rate: number;
  tax_category: string;
  min_stock_alert: number;
  expiry_date: string | null;
  kind?: ProductKind;
}

export interface ProductInput {
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  cost_price: number;
  sell_price: number;
  tax_rate: number;
  tax_category: 'S' | 'Z' | 'E';
  min_stock_alert: number;
  expiry_date: string | null;
  kind: ProductKind;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * The product's fields for a kind (owner, 2026-12-01): a raw material is
 * never sold, so its sell price may be 0; everything sold costs above 0.
 * Field order = the order problems are reported in. The owner's formats
 * (2026-12-06): Arabic name and unit with Arabic letters, English ones and the
 * SKU without (the SKU also without spaces); `kept` (the stored product) is
 * not judged again.
 */
const productFieldsFor = (kind: ProductKind, kept?: Partial<ProductDefaults>) =>
  z.object({
  name_ar: requiredTextField('name_ar', INPUT_LIMITS.name).superRefine(inFormat('name_ar', 'arabic', kept?.name_ar)),
  sku: requiredTextField('sku', INPUT_LIMITS.sku).superRefine(inFormat('sku', 'sku', kept?.sku)),
  name_en: textField('name_en', INPUT_LIMITS.name).superRefine(inFormat('name_en', 'english', kept?.name_en)),
  unit_ar: textField('unit_ar', INPUT_LIMITS.unit).superRefine(inFormat('unit_ar', 'arabic', kept?.unit_ar)),
  unit_en: textField('unit_en', INPUT_LIMITS.unit).superRefine(inFormat('unit_en', 'english', kept?.unit_en)),
  cost_price: amountField('cost_price', false),
  sell_price: amountField('sell_price', kind !== PRODUCT_KINDS.RAW),
  tax_rate: z.preprocess(
    toNumberInput,
    z
      .number({ error: 'tax_rate must be a number.' })
      .refine((v) => v === 15 || v === 0, rule('INVALID_TAX', 'VAT rate must be 15 or 0.'))
  ),
  min_stock_alert: wholeNumberField('min_stock_alert'),
  expiry_date: z
    .union([z.string(), z.null()])
    .refine((v) => v === null || isRealDate(v), rule('INVALID_DATE', 'Expiry date must be a valid YYYY-MM-DD date.')),
  });

/** The fields of a product that is sold (the API documentation's shape; `kind` is described beside it). */
export const productFields = productFieldsFor(PRODUCT_KINDS.STOCKED);

const isProductKind = (value: string): value is ProductKind => (PRODUCT_KIND_VALUES as readonly string[]).includes(value);

/**
 * A new product, or an update of `existing`: fields not sent keep their value
 * (text: undefined/null; numbers: also ''). KSA VAT: 15% (S), or 0% (Z or E).
 */
export function parseProduct(raw: Raw, existing?: ProductDefaults): Parsed<ProductInput> {
  const text = (key: keyof ProductDefaults, fallback: string) => (isMissing(raw[key]) ? fallback : raw[key]);
  const number = (key: keyof ProductDefaults, fallback: number) => (isBlankNumber(raw[key]) ? fallback : raw[key]);

  // The kind first: it decides the price rule. Not sent: the current one, or a stocked product.
  const sentKind = isMissing(raw.kind) || raw.kind === '' ? null : String(raw.kind).trim();
  const kindProblem = sentKind !== null && !isProductKind(sentKind);
  const kind: ProductKind = sentKind !== null && isProductKind(sentKind) ? sentKind : (existing?.kind ?? PRODUCT_KINDS.STOCKED);

  let expiry: unknown;
  if (raw.expiry_date === undefined) expiry = existing ? existing.expiry_date || null : null;
  else if (raw.expiry_date === null || raw.expiry_date === '') expiry = null;
  else expiry = String(raw.expiry_date).trim();

  const parsed = productFieldsFor(kind, existing).safeParse({
    name_ar: text('name_ar', existing?.name_ar ?? ''),
    sku: text('sku', existing?.sku ?? ''),
    name_en: text('name_en', existing?.name_en ?? ''),
    unit_ar: text('unit_ar', existing?.unit_ar ?? 'حبة'),
    unit_en: text('unit_en', existing?.unit_en ?? 'Pcs'),
    cost_price: number('cost_price', existing?.cost_price ?? 0),
    sell_price: number('sell_price', existing?.sell_price ?? 0),
    tax_rate: number('tax_rate', existing?.tax_rate ?? 15),
    // A dish holds no stock, so it has nothing to warn about.
    min_stock_alert: number('min_stock_alert', existing?.min_stock_alert ?? (kind === PRODUCT_KINDS.DISH ? 0 : 10)),
    expiry_date: expiry,
  });
  const problems = parsed.success ? [] : problemsOf(parsed.error);

  // Tax category follows the rate when not sent (or when the rate changed).
  const taxRate = parsed.success ? parsed.data.tax_rate : Number(toNumberInput(raw.tax_rate ?? existing?.tax_rate ?? 15));
  const sent = isMissing(raw.tax_category) || raw.tax_category === '' ? null : String(raw.tax_category);
  const fallback = existing && existing.tax_rate === taxRate ? existing.tax_category : taxRate === 15 ? 'S' : 'Z';
  const taxCategory = sent ?? fallback;
  const taxOk = taxRate === 15 ? taxCategory === 'S' : taxCategory === 'Z' || taxCategory === 'E';
  if (!problems.some((p) => p.field === 'tax_rate') && !taxOk) {
    problems.push({ field: 'tax_category', reason: 'INVALID_TAX', message: 'Tax category S needs 15%; Z or E need 0%.' });
  }
  if (kindProblem) problems.push({ field: 'kind', reason: 'INVALID_CHOICE', message: 'kind must be stocked, dish or raw.' });
  if (!parsed.success || problems.length > 0) return fail(problems);

  const v = parsed.data;
  return {
    ok: true,
    value: {
      sku: v.sku,
      name_ar: v.name_ar,
      name_en: v.name_en || v.name_ar,
      unit_ar: v.unit_ar || 'حبة',
      unit_en: v.unit_en || 'Pcs',
      cost_price: v.cost_price,
      sell_price: v.sell_price,
      tax_rate: v.tax_rate,
      tax_category: taxCategory as 'S' | 'Z' | 'E',
      min_stock_alert: v.min_stock_alert,
      expiry_date: v.expiry_date,
      kind,
    },
  };
}

/**
 * The base unit chosen for a product (owner, 2026-12-13): a unit id, or null
 * when not sent (the unit text names it, or an update keeps its unit).
 */
export function parseBaseUnitId(raw: Raw): Parsed<number | null> {
  if (isMissing(raw.base_unit_id) || raw.base_unit_id === '') return { ok: true, value: null };
  const id = Number(toNumberInput(raw.base_unit_id));
  if (!Number.isInteger(id) || id <= 0) {
    return fail([{ field: 'base_unit_id', reason: 'INVALID_NUMBER', message: 'base_unit_id must be a unit id.' }]);
  }
  return { ok: true, value: id };
}

/**
 * Opening stock of a new product, in its base unit: 0 when not sent, at most 3
 * decimals (whole for pieces and packages: the module checks once it knows the
 * unit); none for a dish, which holds no stock.
 */
export function parseOpeningStock(raw: Raw, kind: ProductKind = PRODUCT_KINDS.STOCKED): Parsed<number> {
  const parsed = z
    .object({ stock_qty: quantityField('stock_qty') })
    .safeParse({ stock_qty: isBlankNumber(raw.stock_qty) ? 0 : raw.stock_qty });
  if (!parsed.success) return fail(problemsOf(parsed.error));
  const qty = parsed.data.stock_qty as number;
  if (qty !== 0 && kind === PRODUCT_KINDS.DISH) {
    return fail([{ field: 'stock_qty', reason: 'NOT_STOCKED', message: 'A dish holds no stock.' }]);
  }
  return { ok: true, value: qty };
}

// --------------------------------------------------------------- categories

/** How a product names its category: by id (the UI's list) or by Arabic name (older clients, CSV). */
export type CategoryRef = { id: number } | { name_ar: string; name_en: string } | null;

export function parseCategoryRef(raw: Raw): Parsed<CategoryRef> {
  if (!isMissing(raw.category_id) && raw.category_id !== '') {
    const id = Number(raw.category_id);
    if (!Number.isInteger(id) || id <= 0) {
      return fail([{ field: 'category_id', reason: 'INVALID_NUMBER', message: 'category_id must be a category id.' }]);
    }
    return { ok: true, value: { id } };
  }
  const names = z
    .object({
      category_ar: textField('category_ar', INPUT_LIMITS.category).superRefine(inFormat('category_ar', 'arabic')),
      category_en: textField('category_en', INPUT_LIMITS.category).superRefine(inFormat('category_en', 'english')),
    })
    .safeParse({ category_ar: raw.category_ar, category_en: raw.category_en });
  if (!names.success) return fail(problemsOf(names.error));
  if (!names.data.category_ar) return { ok: true, value: null };
  return { ok: true, value: { name_ar: names.data.category_ar, name_en: names.data.category_en } };
}

export interface CategoryInput {
  name_ar: string;
  name_en: string;
}

const collapseSpaces = (s: string) => s.replace(/\s+/g, ' ');

/** New category, or an update of `existing` (fields not sent keep their value). */
export function parseCategory(raw: Raw, existing?: CategoryInput): Parsed<CategoryInput> {
  const parsed = z
    .object({
      name_ar: requiredTextField('name_ar', INPUT_LIMITS.category).superRefine(inFormat('name_ar', 'arabic', existing?.name_ar)),
      name_en: textField('name_en', INPUT_LIMITS.category).superRefine(inFormat('name_en', 'english', existing?.name_en)),
    })
    .safeParse({
      name_ar: isMissing(raw.name_ar) ? (existing?.name_ar ?? '') : raw.name_ar,
      name_en: isMissing(raw.name_en) ? (existing?.name_en ?? '') : raw.name_en,
    });
  if (!parsed.success) return fail(problemsOf(parsed.error));
  const nameAr = collapseSpaces(parsed.data.name_ar);
  return { ok: true, value: { name_ar: nameAr, name_en: collapseSpaces(parsed.data.name_en) || nameAr } };
}

/** The new order of the POS category tabs: every category id, once. */
export function parseCategoryOrder(raw: Raw): Parsed<number[]> {
  const ids = raw.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > INPUT_LIMITS.maxCategories) {
    return fail([{ field: 'ids', reason: 'REQUIRED', message: 'ids must list the categories in their new order.' }]);
  }
  if (!ids.every((id) => Number.isInteger(id) && (id as number) > 0) || new Set(ids).size !== ids.length) {
    return fail([{ field: 'ids', reason: 'INVALID_CHOICE', message: 'ids must be distinct category ids.' }]);
  }
  return { ok: true, value: ids as number[] };
}

/**
 * The till's order of the products (owner, 2026-12-12): every active product
 * id once, in the new order. The service checks the list against the products.
 */
export function parseProductOrder(raw: Raw): Parsed<number[]> {
  const ids: unknown = raw.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > INPUT_LIMITS.maxProducts) {
    return fail([{ field: 'ids', reason: 'REQUIRED', message: 'ids must list the products in their new order.' }]);
  }
  const value = ids.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0);
  if (value.length !== ids.length || new Set(value).size !== value.length) {
    return fail([{ field: 'ids', reason: 'INVALID_CHOICE', message: 'ids must be distinct product ids.' }]);
  }
  return { ok: true, value };
}

// ---------------------------------------------------------- stock movements

export type MovementType = 'purchase' | 'adjustment' | 'return';

export interface MovementInput {
  product_id: number;
  type: MovementType;
  qty: number;
  notes: string;
  reference_no: string;
}

export function parseMovement(raw: Raw): Parsed<MovementInput> {
  const type = String(raw.type ?? 'purchase');
  if (type !== 'purchase' && type !== 'adjustment' && type !== 'return') {
    return fail([{ field: 'type', reason: 'INVALID_CHOICE', message: 'Movement type must be purchase, adjustment or return.' }]);
  }
  const parsed = z
    .object({
      qty: z.preprocess(
        (v) => toNumberInput(isBlankNumber(v) ? 0 : v),
        z
          .number({ error: 'qty must be a number.' })
          // Whole for pieces and packages, 3 decimals for a weight or a volume: the module knows the unit.
          .refine((v) => Number.isFinite(v) && hasAtMost3Decimals(v), rule('TOO_MANY_DECIMALS', 'Quantity has more than 3 decimals.'))
          .refine((v) => v !== 0, rule('REQUIRED', 'Quantity must not be zero.'))
          .refine((v) => Math.abs(v) <= INPUT_LIMITS.maxQty, rule('TOO_LARGE', 'Quantity is too large.'))
      ),
      notes: textField('notes', INPUT_LIMITS.notes),
      reference_no: textField('reference_no', INPUT_LIMITS.reference),
    })
    .safeParse({ qty: raw.qty, notes: raw.notes, reference_no: raw.reference_no });
  if (!parsed.success) return fail(problemsOf(parsed.error));
  return {
    ok: true,
    value: {
      product_id: Number(raw.product_id),
      type,
      qty: parsed.data.qty,
      notes: parsed.data.notes,
      reference_no: parsed.data.reference_no || `STK-${Date.now().toString().slice(-6)}`,
    },
  };
}

export interface WasteInput {
  product_id: number;
  /** Above 0, in the product's base unit; whether it must be whole depends on the unit (checked by the module). */
  qty: number;
  reason: WasteReason;
  notes: string;
}

const wasteFields = z.object({
  qty: z.preprocess(
    toNumberInput,
    z
      .number({ error: 'qty must be a number.' })
      .refine((v) => Number.isFinite(v) && v > 0, rule('MUST_BE_POSITIVE', 'qty must be greater than 0.'))
      .refine((v) => hasAtMost3Decimals(v), rule('TOO_MANY_DECIMALS', 'qty has more than 3 decimals.'))
      .refine((v) => v <= INPUT_LIMITS.maxQty, rule('TOO_LARGE', 'qty is too large.'))
  ),
  notes: textField('notes', INPUT_LIMITS.notes),
});

/**
 * Stock thrown away (owner, 2026-12-14, stage C): the product, how much, one
 * of the fixed reasons (decision 5a), and a note, which "other" requires.
 */
export function parseWaste(raw: Raw): Parsed<WasteInput> {
  const productId = Number(raw.product_id);
  if (!Number.isInteger(productId) || productId <= 0) {
    return fail([{ field: 'product_id', reason: 'REQUIRED', message: 'product_id is required.' }]);
  }
  const parsed = wasteFields.safeParse({ qty: raw.qty ?? Number.NaN, notes: isMissing(raw.notes) ? '' : raw.notes });
  if (!parsed.success) return fail(problemsOf(parsed.error));
  if (isMissing(raw.reason) || raw.reason === '') {
    return fail([{ field: 'reason', reason: 'REQUIRED', message: 'A reason is required.' }]);
  }
  if (!isWasteReason(raw.reason)) {
    return fail([{ field: 'reason', reason: 'INVALID_CHOICE', message: `The reason must be one of ${WASTE_REASONS.join(', ')}.` }]);
  }
  if (raw.reason === 'other' && parsed.data.notes.trim() === '') {
    return fail([{ field: 'notes', reason: 'REQUIRED', message: 'Say what happened when the reason is other.' }]);
  }
  return { ok: true, value: { product_id: productId, qty: parsed.data.qty, reason: raw.reason, notes: parsed.data.notes } };
}
