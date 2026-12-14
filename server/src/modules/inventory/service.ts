import { AUDIT_ACTIONS, MOVEMENT_TYPES, PRODUCT_IMAGE_MAX_BYTES, holdsStock, isPurchasable } from '../../../../shared/constants.ts';
import { averageCost, costWithout, roundMoney, roundQty } from '../../../../shared/money.ts';
import type { Category, Product, ProductKind, ProductUnit, Unit } from '../../../../shared/types.ts';
import { quantityFits, resolvePurchaseUnit } from '../../../../shared/units.ts';
import { parsePurchaseUnits, parseUnit, parseUnitNames, toProductUnit, type PurchaseUnitInput } from '../../../../shared/schemas/units.ts';
import {
  parseBaseUnitId,
  parseCategory,
  parseCategoryOrder,
  parseCategoryRef,
  parseMovement,
  parseOpeningStock,
  parseProduct,
  parseProductOrder,
  parseWaste,
  type CategoryRef,
} from '../../../../shared/schemas/inventory.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import { isDuplicateKey, isRowReferenced } from '../../db/errors.ts';
import { kysely } from '../../db/kysely.ts';
import { nextDocumentNumber } from '../../db/sequences.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { parseImage } from '../../shared/images.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import * as repo from './repository.ts';
import { unitForText } from './units.ts';

/**
 * Inventory rules (R2.4a): products, categories and stock movements. Same
 * behaviour as the legacy routes they replace (R1.10, R1.11c); every write
 * runs in withTransaction(), with only database work inside.
 */
type Raw = Record<string, unknown>;

/** The first problem of a parse, as a 400 VALIDATION_FAILED (shared by the modules since R2.4b). */
export { valueOrThrow };

const skuExists = () => new ConflictError('SKU_EXISTS', 'SKU/Barcode already exists.', { field: 'sku' });
const productNotFound = () => new NotFoundError('PRODUCT_NOT_FOUND', 'Product not found.');
const productHasRecords = () =>
  new ConflictError('PRODUCT_HAS_RECORDS', 'The product has sales, purchases or stock movements: deactivate it instead of deleting it.');
/** An ingredient of a recipe (owner, 2026-12-13, stage B): taken out of the recipe first. */
const productInRecipe = () =>
  new ConflictError('PRODUCT_IN_RECIPE', 'The product is an ingredient of a recipe: remove it from the recipe before deleting it.');
const categoryNotFound = () => new NotFoundError('CATEGORY_NOT_FOUND', 'Category not found.');
/**
 * A dish holds no stock (owner, 2026-12-01): it is never bought, counted or
 * adjusted. `line` names the document line when there is one.
 */
export const productNotStocked = (line?: number) =>
  new AppError(400, 'PRODUCT_NOT_STOCKED', 'This product is a dish: it holds no stock.', {
    ...(line === undefined ? {} : { line }),
    field: 'product_id',
  });
/**
 * A prepared product is made in the restaurant, never bought (owner,
 * 2026-12-13, stage B): its ingredients are, and production adds it.
 */
export const productNotPurchasable = (line?: number) =>
  new AppError(400, 'PRODUCT_NOT_PURCHASABLE', 'This product is prepared in the restaurant: production adds it, it is never bought.', {
    ...(line === undefined ? {} : { line }),
    field: 'product_id',
  });
// Two requests saving the same SKU at once: the unique index decides (R3.3: MySQL's key name).
const isUniqueViolation = (err: unknown) => isDuplicateKey(err, 'uq_products_sku');
const timestamp = () => new Date().toISOString();

/**
 * The category a product is saved under: the one chosen by id, one found or
 * created by Arabic name, the product's current one, or "عام / General".
 */
async function resolveCategory(
  q: repo.Executor,
  ref: CategoryRef,
  existing?: Product
): Promise<{ category: Category; created: boolean }> {
  if (ref && 'id' in ref) {
    const category = await repo.categories.findById(q, ref.id);
    if (!category) throw new ValidationError('category_id', 'NOT_FOUND', 'Category not found.');
    return { category, created: false };
  }
  if (ref) return repo.categories.findOrCreate(q, ref.name_ar, ref.name_en);
  if (existing?.category_id) {
    const current = await repo.categories.findById(q, existing.category_id);
    if (current) return { category: current, created: false };
  }
  if (existing?.category_ar) return repo.categories.findOrCreate(q, existing.category_ar, existing.category_en);
  return repo.categories.findOrCreate(q, 'عام', 'General');
}

// ------------------------------------------------------------------- units

const unitNotFound = () => new NotFoundError('UNIT_NOT_FOUND', 'Unit not found.');
const unitExists = () => new ConflictError('UNIT_EXISTS', 'A unit with this name already exists.', { field: 'name_ar' });
/**
 * Decision 2 (owner, 2026-12-13): a product's stock, history and costs are in
 * its base unit, so the unit changes only while it has no records. Otherwise:
 * disable it and add the product again in the right unit.
 */
const productUnitLocked = () =>
  new ConflictError('PRODUCT_UNIT_LOCKED', 'The product has records: its base unit cannot change. Disable it and add it again in the right unit.', {
    field: 'base_unit_id',
  });

/**
 * The unit a product is kept in: the one chosen by id, the one its unit text
 * names (older clients and the CSV file send text), or, on an update that
 * sends neither, its current one.
 */
async function resolveBaseUnit(
  q: repo.Executor,
  chosen: number | null,
  text: { unit_ar: string; unit_en: string; sent: boolean },
  existing?: Product
): Promise<{ unit: Unit; created: boolean }> {
  if (chosen !== null) {
    const unit = await repo.units.findById(q, chosen);
    if (!unit) throw new ValidationError('base_unit_id', 'NOT_FOUND', 'Unit not found.');
    return { unit, created: false };
  }
  if (existing?.base_unit_id && !text.sent) {
    const current = await repo.units.findById(q, existing.base_unit_id);
    if (current) return { unit: current, created: false };
  }
  return unitForText(q, text.unit_ar, text.unit_en, timestamp());
}

/**
 * A product's purchase units as they will be stored, each checked against its
 * base unit (shared/units.ts): a unit that converts by itself takes its fixed
 * factor; any other needs a factor or the actual quantity on receipt. A dish
 * and a prepared product are never bought, so they have none.
 */
async function checkPurchaseUnits(
  q: repo.Executor,
  sent: readonly PurchaseUnitInput[],
  base: Unit,
  kind: ProductKind
): Promise<ProductUnit[]> {
  if (sent.length > 0 && !isPurchasable({ kind })) {
    if (!holdsStock({ kind })) throw new ValidationError('purchase_units', 'NOT_STOCKED', 'A dish is never bought.');
    throw new ValidationError('purchase_units', 'NOT_PURCHASABLE', 'A prepared product is never bought: production adds it.');
  }
  const units = await repo.units.byIds(
    q,
    sent.map((s) => s.unit_id)
  );
  const out: ProductUnit[] = [];
  for (const [index, entry] of sent.entries()) {
    const unit = units.get(entry.unit_id);
    if (!unit) throw new ValidationError(`purchase_units.${index}.unit_id`, 'NOT_FOUND', 'Unit not found.');
    const resolved = resolvePurchaseUnit(unit, base, { factor: entry.factor, weighed: entry.weighed });
    if (!resolved.ok) {
      const field = resolved.reason === 'IS_BASE_UNIT' ? 'unit_id' : 'factor';
      throw new ValidationError(`purchase_units.${index}.${field}`, resolved.reason, `The purchase unit ${unit.name_en || unit.name_ar}: ${resolved.reason}.`);
    }
    out.push(toProductUnit({ unit_id: unit.id, factor: resolved.factor, weighed: resolved.weighed, is_default: entry.is_default }));
  }
  return out;
}

/** The stored purchase units as the parse gives them, to check them again against a new base unit. */
const asInput = (rows: readonly ProductUnit[]): PurchaseUnitInput[] =>
  rows.map((r) => ({ unit_id: r.unit_id, factor: r.factor, weighed: r.weighed === 1, is_default: r.is_default === 1 }));

/** A product's copy of its unit's names, for the receipt (an English name falls back to the Arabic one). */
const unitNames = (unit: Unit) => ({ unit_ar: unit.name_ar, unit_en: unit.name_en || unit.name_ar });

/** Whole in pieces and packages, up to 3 decimals in a weight or a volume. */
function checkQuantity(field: string, qty: number, unit: Unit): void {
  if (!quantityFits(Math.abs(qty), unit)) {
    throw new ValidationError(field, 'NOT_INTEGER', `${field} must be a whole number of ${unit.name_en || unit.name_ar}.`);
  }
}

/** The product's base unit (every product has one since migration 011). */
async function baseUnitOf(q: repo.Executor, product: Product): Promise<Unit> {
  const unit = product.base_unit_id ? await repo.units.findById(q, product.base_unit_id) : undefined;
  if (!unit) throw unitNotFound();
  return unit;
}

export async function createUnit(raw: Raw, actor: Actor): Promise<Unit> {
  const input = valueOrThrow(parseUnit(raw));
  if (await repo.units.findByName(kysely, input.name_ar)) throw unitExists();
  try {
    return await withTransaction(async (trx) => {
      const id = await repo.units.insert(trx, { ...input, code: null, created_at: timestamp() });
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.UNIT_CREATE,
        entityId: id,
        entityRef: input.name_ar,
        details: { name_ar: input.name_ar, name_en: input.name_en, dimension: input.dimension, base_size: input.base_size },
      });
      return (await repo.units.findById(trx, id)) as Unit;
    });
  } catch (err) {
    if (isDuplicateKey(err, 'uq_units_name_ar')) throw unitExists();
    throw err;
  }
}

/** A unit's names (its dimension and size never change); the products kept in it take the new names. */
export async function updateUnit(id: number, raw: Raw, actor: Actor): Promise<Unit> {
  const existing = await repo.units.findById(kysely, id);
  if (!existing) throw unitNotFound();
  const input = valueOrThrow(parseUnitNames(raw, existing));
  const other = await repo.units.findByName(kysely, input.name_ar);
  if (other && other.id !== id) throw unitExists();
  try {
    return await withTransaction(async (trx) => {
      const changes = changesBetween(existing, input, ['name_ar', 'name_en']);
      if (Object.keys(changes).length > 0) {
        const at = timestamp();
        await repo.units.rename(trx, id, input.name_ar, input.name_en);
        await repo.units.renameOnProducts(trx, id, input.name_ar, input.name_en || input.name_ar, at);
        await recordAudit(trx, actor, { action: AUDIT_ACTIONS.UNIT_UPDATE, entityId: id, entityRef: input.name_ar, details: { changes } }, at);
      }
      return (await repo.units.findById(trx, id)) as Unit;
    });
  } catch (err) {
    if (isDuplicateKey(err, 'uq_units_name_ar')) throw unitExists();
    throw err;
  }
}

/** The product fields an update can change, for its audit row (R3.4). */
const PRODUCT_FIELDS = [
  'sku',
  'name_ar',
  'name_en',
  'category_id',
  'category_ar',
  'base_unit_id',
  'unit_ar',
  'unit_en',
  'cost_price',
  'sell_price',
  'tax_rate',
  'tax_category',
  'min_stock_alert',
  'expiry_date',
  'kind',
] as const;

// ------------------------------------------------------------------ products

export async function createProduct(raw: Raw, actor: Actor): Promise<number> {
  const input = valueOrThrow(parseProduct(raw));
  const stockQty = valueOrThrow(parseOpeningStock(raw, input.kind));
  const ref = valueOrThrow(parseCategoryRef(raw));
  const baseUnitId = valueOrThrow(parseBaseUnitId(raw));
  const purchaseUnits = valueOrThrow(parsePurchaseUnits(raw)) ?? [];
  if (await repo.products.skuTaken(kysely, input.sku)) throw skuExists();

  const stamp = timestamp();
  try {
    return await withTransaction(async (trx) => {
      // A category or a unit created by name is rolled back together with a failed product.
      const { category, created } = await resolveCategory(trx, ref);
      const base = await resolveBaseUnit(trx, baseUnitId, { unit_ar: input.unit_ar, unit_en: input.unit_en, sent: true });
      checkQuantity('stock_qty', stockQty, base.unit);
      const units = await checkPurchaseUnits(trx, purchaseUnits, base.unit, input.kind);
      const id = await repo.products.insert(trx, {
        ...input,
        ...unitNames(base.unit),
        base_unit_id: base.unit.id,
        category_id: category.id,
        category_ar: category.name_ar,
        category_en: category.name_en,
        stock_qty: stockQty,
        active: 1,
        created_at: stamp,
        updated_at: stamp,
      });
      await repo.productUnits.replace(trx, id, units);
      if (stockQty > 0) {
        await repo.movements.insert(trx, {
          product_id: id,
          type: 'purchase',
          qty_delta: stockQty,
          balance_after: stockQty,
          reference_no: 'NEW-SKU',
          notes: 'إضافة صنف جديد للمخزون',
          created_at: stamp,
          created_by: actor.user.id,
          unit_cost: input.cost_price,
        });
      }
      await recordAudit(
        trx,
        actor,
        {
          action: AUDIT_ACTIONS.PRODUCT_CREATE,
          entityId: id,
          entityRef: `${input.sku} · ${input.name_ar}`,
          details: {
            sku: input.sku,
            name_ar: input.name_ar,
            category_ar: category.name_ar,
            ...(created ? { category_created: true } : {}),
            unit_ar: base.unit.name_ar,
            ...(base.created ? { unit_created: true } : {}),
            ...(units.length > 0 ? { purchase_units: units } : {}),
            sell_price: input.sell_price,
            cost_price: input.cost_price,
            tax_rate: input.tax_rate,
            kind: input.kind,
            opening_stock: stockQty,
          },
        },
        stamp
      );
      return id;
    });
  } catch (err) {
    // Two requests creating the same SKU at once: the UNIQUE index decides.
    if (isUniqueViolation(err)) throw skuExists();
    throw err;
  }
}

/** Fields not sent keep their value; stock changes only through movements. */
export async function updateProduct(id: number, raw: Raw, actor: Actor): Promise<void> {
  const existing = await repo.products.findById(kysely, id);
  if (!existing) throw productNotFound();
  const input = valueOrThrow(parseProduct(raw, existing));
  const ref = valueOrThrow(parseCategoryRef(raw));
  const baseUnitId = valueOrThrow(parseBaseUnitId(raw));
  const sentUnits = valueOrThrow(parsePurchaseUnits(raw));
  if (await repo.products.skuTaken(kysely, input.sku, id)) throw skuExists();
  const textSent = !isMissingText(raw.unit_ar) || !isMissingText(raw.unit_en);

  try {
    await withTransaction(async (trx) => {
      // Locked: a sale, a purchase or a movement of it waits, so none slips in while its unit changes.
      const current = await repo.products.findById(trx, id, { forUpdate: true });
      if (!current) throw productNotFound();
      const { category } = await resolveCategory(trx, ref, existing);
      const base = await resolveBaseUnit(trx, baseUnitId, { unit_ar: input.unit_ar, unit_en: input.unit_en, sent: textSent }, current);
      const unitChanged = base.unit.id !== current.base_unit_id;
      if (unitChanged && (await repo.products.hasRecords(trx, id))) throw productUnitLocked();
      const stored = (await repo.productUnits.byProduct(trx, [id])).get(id) ?? [];
      // Not sent: the stored ones stay; a dish or a prepared product keeps none. When the base unit changed, a
      // factor counted the old one (36 pieces, 1000 g), so none carries over: a unit that
      // converts by itself is worked out again, one received by weight stays so, and any
      // other must be sent again with its factor for the new unit (FACTOR_REQUIRED).
      let units: ProductUnit[] | null = null;
      if (!isPurchasable(input)) units = sentUnits && sentUnits.length > 0 ? await checkPurchaseUnits(trx, sentUnits, base.unit, input.kind) : [];
      else if (sentUnits !== null) units = await checkPurchaseUnits(trx, sentUnits, base.unit, input.kind);
      else if (unitChanged) {
        const again = asInput(stored)
          .filter((u) => u.unit_id !== base.unit.id)
          .map((u) => ({ ...u, factor: null }));
        units = await checkPurchaseUnits(trx, again, base.unit, input.kind);
      }
      const values = {
        ...input,
        ...unitNames(base.unit),
        base_unit_id: base.unit.id,
        category_id: category.id,
        category_ar: category.name_ar,
        category_en: category.name_en,
        updated_at: timestamp(),
      };
      await repo.products.update(trx, id, values);
      const unitsChanged = units !== null && JSON.stringify(units) !== JSON.stringify(stored);
      if (units !== null && unitsChanged) await repo.productUnits.replace(trx, id, units);
      const changes = {
        ...changesBetween(existing, values, PRODUCT_FIELDS),
        ...(unitsChanged ? { purchase_units: { from: stored, to: units } } : {}),
      };
      if (Object.keys(changes).length > 0) {
        await recordAudit(trx, actor, {
          action: AUDIT_ACTIONS.PRODUCT_UPDATE,
          entityId: id,
          entityRef: `${input.sku} · ${input.name_ar}`,
          details: { changes, ...(base.created ? { unit_created: true } : {}) },
        });
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw skuExists();
    throw err;
  }
}

/** A unit field counts as sent when it is there at all (an empty text names the piece, as before). */
const isMissingText = (value: unknown) => value === undefined || value === null;

/**
 * Disables or enables a product (owner, 2026-12-12). Disabled, it leaves the
 * till, the sale and purchase forms and the stock reports; its invoices,
 * purchases and movements keep it, and its SKU stays taken. Enabled, it comes
 * back as it was (its category found or made again by name, should it have
 * been deleted meanwhile). A product already so changes nothing.
 */
export async function setProductActive(id: number, active: boolean, actor: Actor): Promise<void> {
  await withTransaction(async (trx) => {
    const product = await repo.products.findById(trx, id, { forUpdate: true });
    if (!product) throw productNotFound();
    if ((product.active === 1) === active) return;
    let categoryCreated = false;
    const values: Parameters<typeof repo.products.update>[2] = { active: active ? 1 : 0, updated_at: timestamp() };
    if (active && !product.category_id) {
      const { category, created } = await resolveCategory(trx, null, product);
      Object.assign(values, { category_id: category.id, category_ar: category.name_ar, category_en: category.name_en });
      categoryCreated = created;
    }
    await repo.products.update(trx, id, values);
    await recordAudit(trx, actor, {
      action: active ? AUDIT_ACTIONS.PRODUCT_ACTIVATE : AUDIT_ACTIONS.PRODUCT_DEACTIVATE,
      entityId: id,
      entityRef: `${product.sku} · ${product.name_ar}`,
      details: { stock_qty: product.stock_qty, ...(categoryCreated ? { category_created: true } : {}) },
    });
  });
}

/**
 * A product's picture (owner, 2026-12-12): checked as every picture is (a
 * PNG, JPEG or WebP data URL whose bytes match, at most
 * PRODUCT_IMAGE_MAX_BYTES), then stored with the time that versions its link.
 * The audit says that it changed and how big it is, never the image.
 */
export async function setProductImage(id: number, raw: Raw, actor: Actor): Promise<void> {
  const image = parseImage(raw, PRODUCT_IMAGE_MAX_BYTES);
  await withTransaction(async (trx) => {
    const product = await repo.products.findById(trx, id, { forUpdate: true });
    if (!product) throw productNotFound();
    await repo.images.save(trx, id, image, timestamp());
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.PRODUCT_UPDATE,
      entityId: id,
      entityRef: `${product.sku} · ${product.name_ar}`,
      details: { image: 'updated', bytes: image.data.length },
    });
  });
}

/** Removes the picture; nothing changes (and nothing is logged) when there is none. */
export async function removeProductImage(id: number, actor: Actor): Promise<void> {
  await withTransaction(async (trx) => {
    const product = await repo.products.findById(trx, id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!product.image_updated_at) return;
    await repo.images.remove(trx, id);
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.PRODUCT_UPDATE,
      entityId: id,
      entityRef: `${product.sku} · ${product.name_ar}`,
      details: { image: 'removed' },
    });
  });
}

/** The picture for GET /api/v1/products/:id/image; undefined when there is none. */
export const readProductImage = (id: number) => repo.images.find(kysely, id);

/**
 * Deletes a product for good (owner, 2026-12-12), only when nothing points at
 * it: no sale, purchase or stock movement (an opening stock is one). Otherwise
 * 409 PRODUCT_HAS_RECORDS: disable it instead. An ingredient of a recipe is
 * taken out of it first (409 PRODUCT_IN_RECIPE). Unknown ids change nothing, as before.
 */
export async function deleteProduct(id: number, actor: Actor): Promise<void> {
  try {
    await withTransaction(async (trx) => {
      // Locked: a sale, a purchase or a movement of it waits, so none slips in before the delete.
      const product = await repo.products.findById(trx, id, { forUpdate: true });
      if (!product) return;
      if (await repo.products.hasRecords(trx, id)) throw productHasRecords();
      if (await repo.products.inRecipe(trx, id)) throw productInRecipe();
      await repo.products.remove(trx, id);
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.PRODUCT_DELETE,
        entityId: id,
        entityRef: `${product.sku} · ${product.name_ar}`,
        details: { stock_qty: product.stock_qty, was_active: product.active === 1 },
      });
    });
  } catch (err) {
    // The foreign keys refuse it too (RESTRICT), as a backstop.
    if (isRowReferenced(err)) throw productHasRecords();
    throw err;
  }
}

// --------------------------------------------------------- stock movements

/**
 * DB-11, owner's option (a): stock never goes below zero, so the ledger
 * equals the balance. Returns the new movement's id (v1, R2.5c).
 */
export async function recordMovement(raw: Raw, actor: Actor): Promise<number> {
  const movement = valueOrThrow(parseMovement(raw));
  if (!Number.isInteger(movement.product_id)) throw productNotFound();

  return withTransaction(async (trx) => {
    const product = await repo.products.findActiveById(trx, movement.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!holdsStock(product)) throw productNotStocked();
    checkQuantity('qty', movement.qty, await baseUnitOf(trx, product));
    const delta = movement.type === 'purchase' || movement.type === 'return' ? Math.abs(movement.qty) : movement.qty;
    const balance = roundQty(product.stock_qty + delta);
    if (balance < 0) {
      throw new AppError(400, 'INSUFFICIENT_STOCK', `Not enough stock: only ${product.stock_qty} available.`, {
        field: 'qty',
        available: product.stock_qty,
      });
    }
    await repo.products.setStock(trx, product.id, balance);
    const at = timestamp();
    const movementId = await repo.movements.insert(trx, {
      product_id: product.id,
      type: movement.type,
      qty_delta: delta,
      balance_after: balance,
      reference_no: movement.reference_no,
      notes: movement.notes,
      created_at: at,
      created_by: actor.user.id,
      // A count or a manual receipt moves stock at the cost it has; the average does not change.
      unit_cost: product.cost_price ?? 0,
    });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.STOCK_MOVEMENT,
        entityId: movementId,
        entityRef: `${product.sku} · ${product.name_ar}`,
        details: {
          product_id: product.id,
          type: movement.type,
          qty_delta: delta,
          balance_before: product.stock_qty,
          balance_after: balance,
          reference_no: movement.reference_no,
          notes: movement.notes,
        },
      },
      at
    );
    return movementId;
  });
}

/**
 * Stock thrown away (owner, 2026-12-14, stage C; decisions 5a, C1a, C2a): the
 * whole quantity leaves at once with one 'waste' movement, numbered WST-, its
 * reason, and the product's cost now (its moving average, which waste does
 * not change), so the loss stays what it was that day. Never more than the
 * balance; never voided (a mistake is put right by a count adjustment).
 * Returns the new movement's id.
 */
export async function recordWaste(raw: Raw, actor: Actor): Promise<number> {
  const waste = valueOrThrow(parseWaste(raw));

  return withTransaction(async (trx) => {
    const product = await repo.products.findActiveById(trx, waste.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!holdsStock(product)) throw productNotStocked();
    checkQuantity('qty', waste.qty, await baseUnitOf(trx, product));
    const balance = roundQty(product.stock_qty - waste.qty);
    if (balance < 0) throw notEnoughOf(product, waste.qty);
    // The number is taken only once the waste will be recorded: a refusal leaves no gap.
    const referenceNo = await nextDocumentNumber(trx, 'WST');
    const unitCost = product.cost_price ?? 0;
    await repo.products.setStock(trx, product.id, balance);
    const at = timestamp();
    const movementId = await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.WASTE,
      qty_delta: -waste.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes: waste.notes,
      created_at: at,
      created_by: actor.user.id,
      unit_cost: unitCost,
      waste_reason: waste.reason,
    });
    await recordAudit(
      trx,
      actor,
      {
        action: AUDIT_ACTIONS.STOCK_WASTE,
        entityId: movementId,
        entityRef: `${referenceNo} · ${product.sku} · ${product.name_ar}`,
        details: {
          product_id: product.id,
          qty: waste.qty,
          reason: waste.reason,
          notes: waste.notes,
          balance_before: product.stock_qty,
          balance_after: balance,
          unit_cost: unitCost,
          loss: roundMoney(waste.qty * unitCost),
        },
      },
      at
    );
    return movementId;
  });
}

// ------------------------------------------- stock received (other modules)

/** An active product, for modules that sell or buy it (purchases, R2.4b); locked inside a transaction (R3.3). */
export const findActiveProduct = (q: repo.Executor, id: number) =>
  repo.products.findActiveById(q, id, { forUpdate: q.isTransaction });

/**
 * Locks the products of a sale or purchase in ascending id order (R3.3)
 * before any of them is read for its stock: two documents with the same
 * products then wait for each other instead of deadlocking.
 */
export const lockProducts = (trx: repo.Executor, ids: readonly number[]) => repo.products.lock(trx, ids);

export interface ReceivedLine {
  product_id: number;
  /** In the product's base unit. */
  qty: number;
  /** Per base unit, before VAT. */
  unit_cost: number;
}

/**
 * Stock bought from a supplier (R2.4b, purchases): adds each line to the
 * balance and writes one 'purchase' movement per line, with the line's cost.
 * The product's cost becomes the weighted moving average of what it held and
 * what came in (owner, 2026-12-13, decision 1; it was the last price paid).
 * The balance is read again for every line, so a product listed twice adds
 * up (the legacy route lost the first line). Pass the purchase's transaction.
 */
export async function receiveStock(
  trx: repo.Executor,
  lines: readonly ReceivedLine[],
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<void> {
  // Locked in id order first (R3.3), so two purchases never deadlock.
  await repo.products.lock(
    trx,
    lines.map((l) => l.product_id)
  );
  for (const line of lines) {
    const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    // The purchases module refuses a dish or a prepared product first, naming the line; this is the last guard.
    if (!holdsStock(product)) throw productNotStocked();
    if (!isPurchasable(product)) throw productNotPurchasable();
    const balance = roundQty(product.stock_qty + line.qty);
    const cost = averageCost(product.stock_qty, product.cost_price ?? 0, line.qty, line.unit_cost);
    await repo.products.update(trx, product.id, { stock_qty: balance, cost_price: cost, updated_at: at });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PURCHASE,
      qty_delta: line.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
      unit_cost: line.unit_cost,
    });
  }
}

export interface ReturnedLine {
  product_id: number;
  /** In the product's base unit, as the purchase line keeps it. */
  qty: number;
  /** The line's cost per base unit: its share leaves the average. */
  unit_cost: number;
}

/** A product whose cost changed when a voided purchase's stock left. */
export interface CostChange {
  product_id: number;
  from: number;
  to: number;
}

/**
 * Stock a voided purchase takes back out (owner, 2026-12-12, option 2a): each
 * line comes off the balance with one 'purchase_void' movement (not a
 * write-off), and its share leaves the product's average cost (owner,
 * 2026-12-13, decision 1: the average as if it had not been bought, with what
 * is left). Stock never goes below zero: what was already sold or used cannot
 * be taken back, so the void is refused (INSUFFICIENT_STOCK, naming the
 * product). The balance is read again for every line, so a product listed
 * twice adds up. Pass the void's transaction, with the products already
 * locked in id order. Returns the costs that changed.
 */
export async function returnStockToSupplier(
  trx: repo.Executor,
  lines: readonly ReturnedLine[],
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<CostChange[]> {
  const changes: CostChange[] = [];
  for (const line of lines) {
    const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!holdsStock(product)) throw productNotStocked();
    const balance = roundQty(product.stock_qty - line.qty);
    if (balance < 0) {
      throw new AppError(400, 'INSUFFICIENT_STOCK', `Not enough stock: only ${product.stock_qty} available.`, {
        field: 'qty',
        product_id: product.id,
        sku: product.sku,
        available: product.stock_qty,
        needed: line.qty,
      });
    }
    const held = product.cost_price ?? 0;
    const cost = costWithout(product.stock_qty, held, line.qty, line.unit_cost);
    if (cost !== held) changes.push({ product_id: product.id, from: held, to: cost });
    await repo.products.update(trx, product.id, { stock_qty: balance, cost_price: cost, updated_at: at });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PURCHASE_VOID,
      qty_delta: -line.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
      unit_cost: line.unit_cost,
    });
  }
  return changes;
}

/**
 * Stock sold (R2.4b, sales): takes `qty` off the current balance and writes
 * one 'sale' movement. Stock never goes below zero (DB-11); the sales module
 * checks first to name the line, this is the last guard. Pass the sale's
 * transaction. Returns the new balance.
 */
export async function issueStock(
  trx: repo.Executor,
  line: { product_id: number; qty: number },
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<number> {
  const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
  if (!product) throw productNotFound();
  // The sales module sells a dish without calling this; a dish has no balance to take from.
  if (!holdsStock(product)) throw productNotStocked();
  const balance = roundQty(product.stock_qty - line.qty);
  if (balance < 0) {
    throw new AppError(400, 'INSUFFICIENT_STOCK', `Not enough stock: only ${product.stock_qty} available.`, {
      field: 'qty',
      available: product.stock_qty,
    });
  }
  await repo.products.update(trx, product.id, { stock_qty: balance, updated_at: at });
  await repo.movements.insert(trx, {
    product_id: product.id,
    type: MOVEMENT_TYPES.SALE,
    qty_delta: -line.qty,
    balance_after: balance,
    reference_no: referenceNo,
    notes,
    created_at: at,
    created_by: createdBy,
    // The cost it left at, as the invoice line keeps it.
    unit_cost: product.cost_price ?? 0,
  });
  return balance;
}

// --------------------------------------------------------------- production

/** Stock that cannot cover a quantity, naming the product (as a purchase void does). */
const notEnoughOf = (product: Product, needed: number) =>
  new AppError(400, 'INSUFFICIENT_STOCK', `Not enough stock: only ${product.stock_qty} available.`, {
    field: 'qty',
    product_id: product.id,
    sku: product.sku,
    available: product.stock_qty,
    needed,
  });

/** In the product's base unit. */
export interface ProductionStockLine {
  product_id: number;
  qty: number;
}

/**
 * The ingredients a production batch takes (owner, 2026-12-13, stage B): each
 * leaves its balance at its cost now (its moving average, which a use does not
 * change), with one 'production_out' movement. The production module checks
 * every ingredient first and refuses the whole batch (the manager's test 6);
 * this is the last guard against going below zero. Pass the batch's
 * transaction, with the products locked in id order. Returns each
 * ingredient's cost per base unit, in the order given.
 */
export async function takeForProduction(
  trx: repo.Executor,
  lines: readonly ProductionStockLine[],
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<number[]> {
  const costs: number[] = [];
  for (const line of lines) {
    const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!holdsStock(product)) throw productNotStocked();
    const balance = roundQty(product.stock_qty - line.qty);
    if (balance < 0) throw notEnoughOf(product, line.qty);
    const cost = product.cost_price ?? 0;
    await repo.products.update(trx, product.id, { stock_qty: balance, updated_at: at });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PRODUCTION_OUT,
      qty_delta: -line.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
      unit_cost: cost,
    });
    costs.push(cost);
  }
  return costs;
}

/**
 * What a production batch made comes into stock (owner, 2026-12-13, stage
 * B), at the batch's cost per unit, which joins the product's moving average
 * (decision 1), with one 'production_in' movement.
 */
export async function receiveProduction(
  trx: repo.Executor,
  line: ProductionStockLine & { unit_cost: number },
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<void> {
  const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
  if (!product) throw productNotFound();
  if (!holdsStock(product)) throw productNotStocked();
  const balance = roundQty(product.stock_qty + line.qty);
  const cost = averageCost(product.stock_qty, product.cost_price ?? 0, line.qty, line.unit_cost);
  await repo.products.update(trx, product.id, { stock_qty: balance, cost_price: cost, updated_at: at });
  await repo.movements.insert(trx, {
    product_id: product.id,
    type: MOVEMENT_TYPES.PRODUCTION_IN,
    qty_delta: line.qty,
    balance_after: balance,
    reference_no: referenceNo,
    notes,
    created_at: at,
    created_by: createdBy,
    unit_cost: line.unit_cost,
  });
}

/**
 * A voided production batch undone (owner, 2026-12-13, decision 4a), all as
 * 'production_void' movements: what it made leaves stock first, refused when
 * part of it is gone (sold or used: INSUFFICIENT_STOCK, naming the product),
 * and its share leaves the product's moving average (costWithout, as a purchase
 * void); then its ingredients come back at the cost they left at, joining
 * their averages. Pass the void's transaction, with the products locked in id
 * order. Returns the costs that changed.
 */
export async function reverseProduction(
  trx: repo.Executor,
  made: ProductionStockLine & { unit_cost: number },
  used: ReadonlyArray<ProductionStockLine & { unit_cost: number }>,
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<CostChange[]> {
  const changes: CostChange[] = [];
  const move = async (product: Product, qty: number, balance: number, cost: number, unitCost: number) => {
    const held = product.cost_price ?? 0;
    if (cost !== held) changes.push({ product_id: product.id, from: held, to: cost });
    await repo.products.update(trx, product.id, { stock_qty: balance, cost_price: cost, updated_at: at });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PRODUCTION_VOID,
      qty_delta: qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
      unit_cost: unitCost,
    });
  };

  const product = await repo.products.findById(trx, made.product_id, { forUpdate: true });
  if (!product) throw productNotFound();
  const left = roundQty(product.stock_qty - made.qty);
  if (left < 0) throw notEnoughOf(product, made.qty);
  await move(product, -made.qty, left, costWithout(product.stock_qty, product.cost_price ?? 0, made.qty, made.unit_cost), made.unit_cost);

  for (const line of used) {
    const ingredient = await repo.products.findById(trx, line.product_id, { forUpdate: true });
    if (!ingredient) throw productNotFound();
    const balance = roundQty(ingredient.stock_qty + line.qty);
    const cost = averageCost(ingredient.stock_qty, ingredient.cost_price ?? 0, line.qty, line.unit_cost);
    await move(ingredient, line.qty, balance, cost, line.unit_cost);
  }
  return changes;
}

// --------------------------------------------------------------- categories

const categoryExists = () =>
  new ConflictError('CATEGORY_EXISTS', 'A category with this name already exists.', { field: 'name_ar' });

export async function createCategory(raw: Raw, actor: Actor): Promise<Category> {
  const input = valueOrThrow(parseCategory(raw));
  if (await repo.categories.nameTaken(kysely, input.name_ar)) throw categoryExists();
  return withTransaction(async (trx) => {
    const { category, created } = await repo.categories.findOrCreate(trx, input.name_ar, input.name_en);
    if (created) {
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.CATEGORY_CREATE,
        entityId: category.id,
        entityRef: category.name_ar,
        details: { name_ar: category.name_ar, name_en: category.name_en },
      });
    }
    return category;
  });
}

/** A rename reaches every product of the category. */
export async function updateCategory(id: number, raw: Raw, actor: Actor): Promise<void> {
  const existing = await repo.categories.findById(kysely, id);
  if (!existing) throw categoryNotFound();
  const input = valueOrThrow(parseCategory(raw, existing));
  if (await repo.categories.nameTaken(kysely, input.name_ar, id)) throw categoryExists();
  await withTransaction(async (trx) => {
    await repo.categories.rename(trx, id, input.name_ar, input.name_en);
    const changes = changesBetween(existing, input, ['name_ar', 'name_en']);
    if (Object.keys(changes).length > 0) {
      await recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.CATEGORY_UPDATE,
        entityId: id,
        entityRef: input.name_ar,
        details: { changes, products: existing.product_count },
      });
    }
  });
}

export async function reorderCategories(raw: Raw, actor: Actor): Promise<void> {
  const ids = valueOrThrow(parseCategoryOrder(raw));
  const known = new Set((await repo.categories.list(kysely)).map((c) => c.id));
  if (ids.length !== known.size || !ids.every((id) => known.has(id))) {
    throw new ValidationError('ids', 'INVALID_CHOICE', 'ids must list every category exactly once.');
  }
  await withTransaction(async (trx) => {
    await repo.categories.reorder(trx, ids);
    await recordAudit(trx, actor, { action: AUDIT_ACTIONS.CATEGORY_REORDER, entityId: null, details: { order: ids } });
  });
}

/**
 * The till's order of the products (owner, 2026-12-12, options 1a 2a 3a):
 * one order for every device, every active product listed once. A product
 * added, disabled or enabled while the till was being arranged makes the list
 * stale: 409, and the screen asks again rather than guessing where it goes.
 */
export async function reorderProducts(raw: Raw, actor: Actor): Promise<void> {
  const ids = valueOrThrow(parseProductOrder(raw));
  await withTransaction(async (trx) => {
    // Locked: two arrangements saved at once wait for each other.
    const active = new Set(await repo.products.activeIds(trx, { forUpdate: true }));
    if (ids.length !== active.size || !ids.every((id) => active.has(id))) {
      throw new ConflictError('PRODUCT_ORDER_STALE', 'The products changed while they were being arranged: load them again.');
    }
    await repo.products.reorder(trx, ids);
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.PRODUCT_REORDER,
      entityId: null,
      details: { products: ids.length, order: ids },
    });
  });
}

/** Option (a): a category with active products cannot be deleted. */
export async function deleteCategory(id: number, actor: Actor): Promise<void> {
  const existing = await repo.categories.findById(kysely, id);
  if (!existing) throw categoryNotFound();
  if (existing.product_count > 0) {
    throw new ConflictError(
      'CATEGORY_IN_USE',
      `This category still has ${existing.product_count} product(s). Move them to another category first.`,
      { count: existing.product_count }
    );
  }
  await withTransaction(async (trx) => {
    await repo.categories.delete(trx, id);
    await recordAudit(trx, actor, {
      action: AUDIT_ACTIONS.CATEGORY_DELETE,
      entityId: id,
      entityRef: existing.name_ar,
      details: { name_ar: existing.name_ar, name_en: existing.name_en },
    });
  });
}

// ---------------------------------------------------------- response lists

/**
 * What a purchase needs to read its lines' units (owner, 2026-12-13): every
 * unit, and the purchase units of these products. Pass the purchase's
 * transaction (the products are locked: their units cannot change meanwhile).
 */
export async function purchaseUnitsFor(
  trx: repo.Executor,
  productIds: readonly number[]
): Promise<{ units: Map<number, Unit>; byProduct: Map<number, ProductUnit[]> }> {
  const units = new Map((await repo.units.list(trx)).map((u) => [u.id, u]));
  return { units, byProduct: await repo.productUnits.byProduct(trx, productIds) };
}

/** Every unit by id, read in the caller's transaction (recipes and production, owner 2026-12-13). */
export async function unitsById(q: repo.Executor): Promise<Map<number, Unit>> {
  return new Map((await repo.units.list(q)).map((u) => [u.id, u]));
}

/** Products as the screens and the API read them: each with the units it is bought in. */
async function withPurchaseUnits(products: Product[], all = false): Promise<Product[]> {
  const units = await repo.productUnits.byProduct(
    kysely,
    all ? undefined : products.map((p) => p.id)
  );
  return products.map((p) => ({ ...p, purchase_units: units.get(p.id) ?? [] }));
}

async function oneWithPurchaseUnits(product: Product | undefined): Promise<Product | undefined> {
  return product ? (await withPurchaseUnits([product]))[0] : undefined;
}

export const lists = {
  products: async () => withPurchaseUnits(await repo.products.listActive(kysely), true),
  categories: () => repo.categories.list(kysely),
  movements: () => repo.movements.recent(kysely, 80),
  product: async (id: number) => oneWithPurchaseUnits(await repo.products.findById(kysely, id)),
  /** Every unit (owner, 2026-12-13), for whoever sees products. */
  units: () => repo.units.list(kysely),
};

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  products: async (page: PageRequest) => withPurchaseUnits(await repo.products.listActive(kysely, page.pageSize, page.offset)),
  productCount: () => repo.products.countActive(kysely),
  /** Active products only, like the list. */
  product: async (id: number) => oneWithPurchaseUnits(await repo.products.findActiveById(kysely, id)),
  /** The disabled ones (owner, 2026-12-12): GET /api/v1/products?active=0. */
  inactiveProducts: async (page: PageRequest) => withPurchaseUnits(await repo.products.listInactive(kysely, page.pageSize, page.offset)),
  unit: (id: number) => repo.units.findById(kysely, id),
  inactiveCount: () => repo.products.countInactive(kysely),
  movements: (page: PageRequest) => repo.movements.recent(kysely, page.pageSize, page.offset),
  movementCount: () => repo.movements.count(kysely),
  movement: (id: number) => repo.movements.findById(kysely, id),
  category: (id: number) => repo.categories.findById(kysely, id),
};
