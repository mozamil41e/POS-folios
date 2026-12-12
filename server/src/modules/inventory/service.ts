import { AUDIT_ACTIONS, MOVEMENT_TYPES, PRODUCT_IMAGE_MAX_BYTES, holdsStock } from '../../../../shared/constants.ts';
import type { Category, Product } from '../../../../shared/types.ts';
import {
  parseCategory,
  parseCategoryOrder,
  parseCategoryRef,
  parseMovement,
  parseOpeningStock,
  parseProduct,
  parseProductOrder,
  type CategoryRef,
} from '../../../../shared/schemas/inventory.ts';
import type { PageRequest } from '../../../../shared/schemas/pagination.ts';
import { isDuplicateKey, isRowReferenced } from '../../db/errors.ts';
import { kysely } from '../../db/kysely.ts';
import { withTransaction } from '../../db/transaction.ts';
import { AppError, ConflictError, NotFoundError, ValidationError } from '../../shared/errors.ts';
import { parseImage } from '../../shared/images.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { changesBetween, recordAudit, type Actor } from '../audit/service.ts';
import * as repo from './repository.ts';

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

/** The product fields an update can change, for its audit row (R3.4). */
const PRODUCT_FIELDS = [
  'sku',
  'name_ar',
  'name_en',
  'category_id',
  'category_ar',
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
  if (await repo.products.skuTaken(kysely, input.sku)) throw skuExists();

  const stamp = timestamp();
  try {
    return await withTransaction(async (trx) => {
      // A category created by name is rolled back together with a failed product.
      const { category, created } = await resolveCategory(trx, ref);
      const id = await repo.products.insert(trx, {
        ...input,
        category_id: category.id,
        category_ar: category.name_ar,
        category_en: category.name_en,
        stock_qty: stockQty,
        active: 1,
        created_at: stamp,
        updated_at: stamp,
      });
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
  if (await repo.products.skuTaken(kysely, input.sku, id)) throw skuExists();

  try {
    await withTransaction(async (trx) => {
      const { category } = await resolveCategory(trx, ref, existing);
      const values = {
        ...input,
        category_id: category.id,
        category_ar: category.name_ar,
        category_en: category.name_en,
        updated_at: timestamp(),
      };
      await repo.products.update(trx, id, values);
      const changes = changesBetween(existing, values, PRODUCT_FIELDS);
      if (Object.keys(changes).length > 0) {
        await recordAudit(trx, actor, {
          action: AUDIT_ACTIONS.PRODUCT_UPDATE,
          entityId: id,
          entityRef: `${input.sku} · ${input.name_ar}`,
          details: { changes },
        });
      }
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw skuExists();
    throw err;
  }
}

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
 * 409 PRODUCT_HAS_RECORDS: disable it instead. Unknown ids change nothing, as before.
 */
export async function deleteProduct(id: number, actor: Actor): Promise<void> {
  try {
    await withTransaction(async (trx) => {
      // Locked: a sale, a purchase or a movement of it waits, so none slips in before the delete.
      const product = await repo.products.findById(trx, id, { forUpdate: true });
      if (!product) return;
      if (await repo.products.hasRecords(trx, id)) throw productHasRecords();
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
    const delta = movement.type === 'purchase' || movement.type === 'return' ? Math.abs(movement.qty) : movement.qty;
    const balance = product.stock_qty + delta;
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
  qty: number;
  unit_cost: number;
}

/**
 * Stock bought from a supplier (R2.4b, purchases): adds each line to the
 * balance, makes its cost the product's cost price (moving average comes in
 * R5) and writes one 'purchase' movement per line. The balance is read again
 * for every line, so a product listed twice adds up (the legacy route lost
 * the first line). Pass the purchase's transaction.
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
    // The purchases module refuses a dish first, naming the line; this is the last guard.
    if (!holdsStock(product)) throw productNotStocked();
    const balance = product.stock_qty + line.qty;
    await repo.products.update(trx, product.id, { stock_qty: balance, cost_price: line.unit_cost, updated_at: at });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PURCHASE,
      qty_delta: line.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
    });
  }
}

export interface ReturnedLine {
  product_id: number;
  qty: number;
  /** The cost price to put back, or null to keep the product's cost as it is. */
  restore_cost: number | null;
}

/**
 * Stock a voided purchase takes back out (owner, 2026-12-12, option 2a): each
 * line comes off the balance with one 'purchase_void' movement (not a
 * write-off), and the product's cost goes back when the purchases module says
 * so. Stock never goes below zero: what was already sold or used cannot be
 * taken back, so the void is refused (INSUFFICIENT_STOCK, naming the product).
 * The balance is read again for every line, so a product listed twice adds
 * up. Pass the void's transaction, with the products already locked in id order.
 */
export async function returnStockToSupplier(
  trx: repo.Executor,
  lines: readonly ReturnedLine[],
  referenceNo: string,
  notes: string,
  at: string,
  createdBy: number
): Promise<void> {
  for (const line of lines) {
    const product = await repo.products.findById(trx, line.product_id, { forUpdate: true });
    if (!product) throw productNotFound();
    if (!holdsStock(product)) throw productNotStocked();
    const balance = product.stock_qty - line.qty;
    if (balance < 0) {
      throw new AppError(400, 'INSUFFICIENT_STOCK', `Not enough stock: only ${product.stock_qty} available.`, {
        field: 'qty',
        product_id: product.id,
        sku: product.sku,
        available: product.stock_qty,
        needed: line.qty,
      });
    }
    await repo.products.update(trx, product.id, {
      stock_qty: balance,
      ...(line.restore_cost === null ? {} : { cost_price: line.restore_cost }),
      updated_at: at,
    });
    await repo.movements.insert(trx, {
      product_id: product.id,
      type: MOVEMENT_TYPES.PURCHASE_VOID,
      qty_delta: -line.qty,
      balance_after: balance,
      reference_no: referenceNo,
      notes,
      created_at: at,
      created_by: createdBy,
    });
  }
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
  const balance = product.stock_qty - line.qty;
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
  });
  return balance;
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

export const lists = {
  products: () => repo.products.listActive(kysely),
  categories: () => repo.categories.list(kysely),
  movements: () => repo.movements.recent(kysely, 80),
  product: (id: number) => repo.products.findById(kysely, id),
};

/** API v1 reads (R2.5b): one page of a list, its total, one item. */
export const reads = {
  products: (page: PageRequest) => repo.products.listActive(kysely, page.pageSize, page.offset),
  productCount: () => repo.products.countActive(kysely),
  /** Active products only, like the list. */
  product: (id: number) => repo.products.findActiveById(kysely, id),
  /** The disabled ones (owner, 2026-12-12): GET /api/v1/products?active=0. */
  inactiveProducts: (page: PageRequest) => repo.products.listInactive(kysely, page.pageSize, page.offset),
  inactiveCount: () => repo.products.countInactive(kysely),
  movements: (page: PageRequest) => repo.movements.recent(kysely, page.pageSize, page.offset),
  movementCount: () => repo.movements.count(kysely),
  movement: (id: number) => repo.movements.findById(kysely, id),
  category: (id: number) => repo.categories.findById(kysely, id),
};
