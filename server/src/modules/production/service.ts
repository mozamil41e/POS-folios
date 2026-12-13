import { AUDIT_ACTIONS, holdsStock, isPrepared } from '../../../../shared/constants.ts';
import { riyadhDate } from '../../../../shared/dates.ts';
import { canViewCost } from '../../../../shared/permissions.ts';
import { batchCost, isPartOfPiece, needsFor, shortagesOf } from '../../../../shared/production.ts';
import { parseProduction, parseRecipe } from '../../../../shared/schemas/production.ts';
import { parseVoidReason } from '../../../../shared/schemas/vouchers.ts';
import type { Raw } from '../../../../shared/schemas/common.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import type { AuthUser, Product, ProductionBatch, Recipe, RecipeLine, Unit } from '../../../../shared/types.ts';
import { fixedFactor, quantityFits, toBaseQty } from '../../../../shared/units.ts';
import { kysely } from '../../db/kysely.ts';
import { nextDocumentNumber } from '../../db/sequences.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { recordAudit, type Actor } from '../audit/service.ts';
import { lockProducts, receiveProduction, reverseProduction, takeForProduction, unitsById } from '../inventory/service.ts';
import * as repo from './repository.ts';

/**
 * Recipes and production (owner, 2026-12-13, the restaurant manager's spec,
 * stage B). A prepared product (skewers) is made ahead from its recipe: a
 * batch takes exactly the recipe's ingredients (decision B1) and adds what it
 * made, at what they cost, in one transaction. Every ingredient is checked
 * before any is taken, and a short one stops the whole batch, naming every
 * ingredient that is short (the manager's test 6). Selling it later takes
 * only its own stock: the ingredients left when it was made. A batch is
 * voided whole while what it made is still in stock (decision 4a).
 * Stock is written only by the inventory module.
 */

const invalidId = () => new AppError(400, 'INVALID_ID', 'Invalid id.');
const productNotFound = () => new NotFoundError('PRODUCT_NOT_FOUND', 'Product not found.');
const productNotPrepared = () =>
  new ConflictError('PRODUCT_NOT_PREPARED', 'Only a prepared product has a recipe and is made by production.', { field: 'product_id' });
const recipeRequired = () => new ConflictError('RECIPE_REQUIRED', 'The product has no recipe yet: write its recipe first.', { field: 'product_id' });
const batchNotFound = () => new NotFoundError('PRODUCTION_BATCH_NOT_FOUND', 'Production batch not found.');
const batchIsVoid = () => new ConflictError('PRODUCTION_VOID', 'This production batch is void.');

/** An ingredient as an error names it. */
const named = (product: Product) => ({
  product_id: product.id,
  sku: product.sku,
  name_ar: product.name_ar,
  name_en: product.name_en,
  unit_ar: product.unit_ar,
  unit_en: product.unit_en,
});

/** Line `index` of a recipe, as a field name. */
const lineField = (index: number, name: string) => `lines.${index}.${name}`;

/** A batch as this reader may see it: without costs for whoever may not see them (D11). */
export function scopedBatch(batch: ProductionBatch, user: AuthUser): ProductionBatch {
  if (canViewCost(user)) return batch;
  const { unit_cost: _unitCost, total_cost: _totalCost, ...rest } = batch;
  return { ...rest, lines: batch.lines.map(({ unit_cost: _cost, line_cost: _lineCost, ...line }) => line) };
}

export const reads = {
  recipes: () => repo.recipes.all(kysely),
  page: (page: PageRequest) => repo.batches.page(kysely, page.pageSize, page.offset),
  count: () => repo.batches.count(kysely),
  one: (id: number) => repo.batches.findById(kysely, id),
};

/**
 * Each line in its ingredient's base unit: a unit of the same dimension
 * converts by itself (0.12 kg → 120 g); any other is refused, as the
 * manager's spec asks (no kilograms of a product counted in pieces).
 */
function linesInBaseUnits(
  lines: ReadonlyArray<{ component_id: number; qty: number; unit_id: number | null }>,
  productId: number,
  locked: Map<number, Product>,
  units: Map<number, Unit>
): RecipeLine[] {
  return lines.map((line, index) => {
    const component = locked.get(line.component_id);
    if (!component || component.active !== 1) {
      throw new ValidationError(lineField(index, 'component_id'), 'NOT_FOUND', 'Ingredient not found.');
    }
    if (component.id === productId) {
      throw new ValidationError(lineField(index, 'component_id'), 'SELF_REFERENCE', 'A recipe cannot list its own product.');
    }
    // A dish holds no stock: its own ingredients are what a recipe lists.
    if (!holdsStock(component)) throw new ValidationError(lineField(index, 'component_id'), 'NOT_STOCKED', 'A dish holds no stock.');
    const base = units.get(component.base_unit_id ?? 0);
    if (!base) throw new ValidationError(lineField(index, 'component_id'), 'NOT_FOUND', 'The ingredient has no unit.');
    const unit = line.unit_id === null ? base : units.get(line.unit_id);
    if (!unit) throw new ValidationError(lineField(index, 'unit_id'), 'NOT_FOUND', 'Unit not found.');
    const factor = fixedFactor(unit, base);
    if (factor === null) {
      throw new ValidationError(lineField(index, 'unit_id'), 'UNIT_INCOMPATIBLE', `${unit.name_en || unit.name_ar} does not convert to ${base.name_en || base.name_ar}.`);
    }
    const qty = toBaseQty(line.qty, factor);
    if (!(qty > 0)) throw new ValidationError(lineField(index, 'qty'), 'MUST_BE_POSITIVE', 'The quantity is too small for the unit kept.');
    return { component_id: component.id, qty, unit_id: unit.id, unit_qty: line.qty };
  });
}

const sameRecipe = (a: Pick<Recipe, 'yield_qty' | 'notes' | 'lines'>, b: Pick<Recipe, 'yield_qty' | 'notes' | 'lines'>) =>
  JSON.stringify([a.yield_qty, a.notes, a.lines]) === JSON.stringify([b.yield_qty, b.notes, b.lines]);

/**
 * Writes a prepared product's recipe whole (PUT): how many one round makes,
 * and its ingredients. Batches made before keep their own copy.
 */
export async function saveRecipe(productId: number, raw: Raw, actor: Actor): Promise<Recipe> {
  if (!Number.isInteger(productId) || productId <= 0) throw invalidId();
  const input = valueOrThrow(parseRecipe(raw));
  const at = new Date().toISOString();

  await withTransaction(async (trx) => {
    // The product and its ingredients locked in id order (R3.3): a batch of it waits until the recipe is written.
    const locked = await lockProducts(trx, [productId, ...input.lines.map((l) => l.component_id)]);
    const product = locked.get(productId);
    if (!product) throw productNotFound();
    if (!isPrepared(product)) throw productNotPrepared();
    const units = await unitsById(trx);
    const base = units.get(product.base_unit_id ?? 0);
    if (base && !quantityFits(input.yield_qty, base)) {
      throw new ValidationError('yield_qty', 'NOT_INTEGER', `yield_qty must be a whole number of ${base.name_en || base.name_ar}.`);
    }
    const lines = linesInBaseUnits(input.lines, productId, locked, units);
    const before = await repo.recipes.forProduct(trx, productId, { forUpdate: true });
    const after = { yield_qty: input.yield_qty, notes: input.notes, lines };
    // Nothing changed, nothing written (as every update since R3.4).
    if (before && sameRecipe(before, after)) return;
    const recipeId = await repo.recipes.save(trx, productId, after, at);
    const summary = (r: Pick<Recipe, 'yield_qty' | 'lines'>) => ({
      yield_qty: r.yield_qty,
      lines: r.lines.map((l) => ({ component_id: l.component_id, qty: l.qty })),
    });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.RECIPE_UPDATE,
        entityId: recipeId,
        entityRef: `${product.sku} · ${product.name_ar}`,
        details: { product_id: productId, ...summary(after), ...(before ? { before: summary(before) } : {}) },
      },
      at
    );
  });
  const saved = await repo.recipes.forProduct(kysely, productId);
  if (!saved) throw productNotFound();
  return saved;
}

/** Notes on a batch's movements: what was made, and the batch's own note. */
const movementNotes = (product: Product, notes: string) => `إنتاج ${product.name_ar}${notes ? ` · ${notes}` : ''}`.slice(0, 300);

/**
 * Makes a batch of a prepared product: its recipe's ingredients leave stock
 * and what it made comes in at their cost, under one number (PRD-2026-00001).
 * Refused whole, with nothing taken and no number used, when an ingredient
 * is short (PRODUCTION_SHORTAGE lists every one) or would be taken in part of
 * a piece (decision B2). Returns the new batch's id.
 */
export async function createBatch(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseProduction(raw));
  const made = new Date();
  const at = made.toISOString();

  return withTransaction(async (trx) => {
    // The recipe locked first: a change to it waits, so the batch keeps the recipe it read.
    const recipe = await repo.recipes.forProduct(trx, input.product_id, { forUpdate: true });
    // The product and its ingredients locked in id order (R3.3), as a sale or a purchase locks them.
    const locked = await lockProducts(trx, [input.product_id, ...(recipe?.lines ?? []).map((l) => l.component_id)]);
    const product = locked.get(input.product_id);
    if (!product || product.active !== 1) throw productNotFound();
    if (!isPrepared(product)) throw productNotPrepared();
    if (!recipe || recipe.lines.length === 0) throw recipeRequired();
    const units = await unitsById(trx);
    const base = units.get(product.base_unit_id ?? 0);
    if (base && !quantityFits(input.qty, base)) {
      throw new ValidationError('qty', 'NOT_INTEGER', `qty must be a whole number of ${base.name_en || base.name_ar}.`);
    }

    const needs = needsFor(recipe.lines, recipe.yield_qty, input.qty);
    const ingredient = (id: number) => {
      const found = locked.get(id);
      if (!found) throw productNotFound();
      return found;
    };
    const parts = needs.filter((need) => {
      const unit = units.get(ingredient(need.component_id).base_unit_id ?? 0);
      return unit !== undefined && isPartOfPiece(need.qty, unit);
    });
    if (parts.length > 0) {
      throw new AppError(400, 'PRODUCTION_PART_OF_PIECE', 'The quantity needs part of an ingredient counted in whole units: make a quantity that takes whole ones.', {
        field: 'qty',
        parts: parts.map((need) => ({ ...named(ingredient(need.component_id)), needed: need.qty })),
      });
    }
    const shortages = shortagesOf(needs, (id) => ingredient(id).stock_qty);
    if (shortages.length > 0) {
      throw new ConflictError('PRODUCTION_SHORTAGE', 'Not enough of some ingredients: nothing was taken.', {
        shortages: shortages.map((s) => ({ ...named(ingredient(s.component_id)), needed: s.needed, available: s.available })),
      });
    }

    // Numbered only once it will be made: a refused batch uses no number.
    const batchNumber = await nextDocumentNumber(trx, 'PRD');
    const notes = movementNotes(product, input.notes);
    const costs = await takeForProduction(
      trx,
      needs.map((n) => ({ product_id: n.component_id, qty: n.qty })),
      batchNumber,
      notes,
      at,
      actor.user.id
    );
    const cost = batchCost(
      needs.map((n, index) => ({ qty: n.qty, unit_cost: costs[index] })),
      input.qty
    );
    await receiveProduction(trx, { product_id: product.id, qty: input.qty, unit_cost: cost.unitCost }, batchNumber, notes, at, actor.user.id);

    const batchId = await repo.batches.insert(trx, {
      batch_number: batchNumber,
      product_id: product.id,
      sku: product.sku,
      // A copy of the product and the recipe as they were when it was made.
      name_ar: product.name_ar,
      name_en: product.name_en,
      unit_ar: product.unit_ar,
      unit_en: product.unit_en,
      qty: input.qty,
      yield_qty: recipe.yield_qty,
      unit_cost: cost.unitCost,
      total_cost: cost.total,
      notes: input.notes,
      business_date: riyadhDate(made),
      created_at: at,
      created_by: actor.user.id,
    });
    await repo.batches.insertLines(
      trx,
      needs.map((need, index) => {
        const component = ingredient(need.component_id);
        return {
          batch_id: batchId,
          component_id: component.id,
          sku: component.sku,
          name_ar: component.name_ar,
          name_en: component.name_en,
          unit_ar: component.unit_ar,
          unit_en: component.unit_en,
          qty: need.qty,
          unit_cost: costs[index],
          line_cost: cost.lineCosts[index],
        };
      })
    );
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.PRODUCTION_CREATE,
        entityId: batchId,
        entityRef: batchNumber,
        details: {
          product_id: product.id,
          sku: product.sku,
          qty: input.qty,
          unit_cost: cost.unitCost,
          total_cost: cost.total,
          lines: needs.map((n) => ({ component_id: n.component_id, qty: n.qty })),
        },
      },
      at
    );
    return batchId;
  });
}

/**
 * Voids a whole batch with its reason (decision 4a): what it made leaves
 * stock and its ingredients come back, at the costs the batch kept. Refused
 * when part of what it made was sold or used since (INSUFFICIENT_STOCK).
 */
export async function voidBatch(id: number, raw: Raw, actor: Actor): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw invalidId();
  const reason = parseVoidReason(raw);
  if (!reason.ok) throw new AppError(400, 'VOID_REASON_REQUIRED', 'A reason of 3 to 300 characters is required to void a production batch.', { field: 'reason' });

  await withTransaction(async (trx) => {
    // Locked (R3.3): of two voids at the same moment, one wins.
    const batch = await repo.batches.findById(trx, id, { forUpdate: true });
    if (!batch) throw batchNotFound();
    if (batch.status === 'void') throw batchIsVoid();
    await lockProducts(trx, [batch.product_id, ...batch.lines.map((l) => l.component_id)]);
    const at = new Date().toISOString();
    const costs = await reverseProduction(
      trx,
      { product_id: batch.product_id, qty: batch.qty, unit_cost: batch.unit_cost ?? 0 },
      batch.lines.map((l) => ({ product_id: l.component_id, qty: l.qty, unit_cost: l.unit_cost ?? 0 })),
      batch.batch_number,
      `إلغاء دفعة إنتاج ${batch.name_ar}`.slice(0, 300),
      at,
      actor.user.id
    );
    await repo.batches.void(trx, id, reason.value, at, actor.user.id);
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.PRODUCTION_VOID,
        entityId: id,
        entityRef: batch.batch_number,
        details: {
          reason: reason.value,
          product_id: batch.product_id,
          sku: batch.sku,
          qty: batch.qty,
          lines: batch.lines.length,
          ...(costs.length > 0 ? { costs_restored: costs } : {}),
        },
      },
      at
    );
  });
}
