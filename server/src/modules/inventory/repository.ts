import { sql, type Insertable, type Kysely, type Updateable } from 'kysely';
import type { Category, Product, StockMovement } from '../../../../shared/types.ts';
import { isDuplicateKey } from '../../db/errors.ts';
import type { Database, ProductsTable } from '../../db/schema.ts';

/**
 * Inventory data access (R2.4a): products, categories and stock movements
 * through Kysely. Every function takes the executor, so a service passes the
 * transaction (`trx`) when the writes must succeed or fail together.
 * The only place in the module that knows SQL.
 */
export type Executor = Kysely<Database>;

const now = () => new Date().toISOString();

/** Normalised name used for uniqueness: trimmed, single spaces, lower case. */
export function categoryKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * `{ forUpdate: true }`: read with FOR UPDATE inside a transaction, when the
 * row decides a write (stock): the row is locked until commit and read as
 * last committed, not as the transaction's first snapshot (R3.3).
 */
export interface ReadOptions {
  forUpdate?: boolean;
}

// ------------------------------------------------------------------ products

export const products = {
  async findById(q: Executor, id: number, options: ReadOptions = {}): Promise<Product | undefined> {
    return (await q
      .selectFrom('products')
      .selectAll()
      .where('id', '=', id)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst()) as Product | undefined;
  },

  async findActiveById(q: Executor, id: number, options: ReadOptions = {}): Promise<Product | undefined> {
    return (await q
      .selectFrom('products')
      .selectAll()
      .where('id', '=', id)
      .where('active', '=', 1)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst()) as Product | undefined;
  },

  /**
   * Locks these products (active or not) for the rest of the transaction, in
   * ascending id order: two sales of the same products always take the locks
   * in the same order, so they wait for each other instead of deadlocking.
   */
  async lock(q: Executor, ids: readonly number[]): Promise<Map<number, Product>> {
    const unique = [...new Set(ids.filter((id) => Number.isInteger(id)))].sort((a, b) => a - b);
    if (unique.length === 0) return new Map();
    const rows = (await q
      .selectFrom('products')
      .selectAll()
      .where('id', 'in', unique)
      .orderBy('id', 'asc')
      .forUpdate()
      .execute()) as Product[];
    return new Map(rows.map((p) => [p.id, p]));
  },

  async skuTaken(q: Executor, sku: string, exceptId = 0): Promise<boolean> {
    const row = await q.selectFrom('products').select('id').where('sku', '=', sku).where('id', '!=', exceptId).executeTakeFirst();
    return Boolean(row);
  },

  /** Which of these SKUs already exist (active or hidden: the column is unique). */
  async existingSkus(q: Executor, skus: readonly string[]): Promise<Set<string>> {
    if (skus.length === 0) return new Set();
    const rows = await q.selectFrom('products').select('sku').where('sku', 'in', [...skus]).execute();
    return new Set(rows.map((r) => r.sku));
  },

  /**
   * A new product goes last on the till (owner, 2026-12-12). Not locked: two
   * products added at once may share a place, and ties go by id.
   */
  async insert(q: Executor, values: Insertable<ProductsTable>): Promise<number> {
    const last = await q
      .selectFrom('products')
      .select((eb) => eb.fn.coalesce(eb.fn.max('sort_order'), eb.val(0)).as('max'))
      .executeTakeFirst();
    const result = await q
      .insertInto('products')
      .values({ sort_order: Number(last?.max ?? 0) + 1, ...values })
      .executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  /** The active products' ids; `{ forUpdate: true }` locks them (the till's order is saved against them). */
  async activeIds(q: Executor, options: ReadOptions = {}): Promise<number[]> {
    const rows = await q
      .selectFrom('products')
      .select('id')
      .where('active', '=', 1)
      .orderBy('id', 'asc')
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .execute();
    return rows.map((r) => Number(r.id));
  },

  /** Each product takes its place in `ids` (1 first), a few hundred per statement. */
  async reorder(q: Executor, ids: readonly number[]): Promise<void> {
    for (let start = 0; start < ids.length; start += 500) {
      const chunk = ids.slice(start, start + 500);
      const places = sql.join(
        chunk.map((id, i) => sql`WHEN ${id} THEN ${start + i + 1}`),
        sql` `
      );
      await q
        .updateTable('products')
        .set({ sort_order: sql<number>`CASE id ${places} END` })
        .where('id', 'in', chunk)
        .execute();
    }
  },

  async update(q: Executor, id: number, values: Updateable<ProductsTable>): Promise<void> {
    await q.updateTable('products').set(values).where('id', '=', id).execute();
  },

  /**
   * Whether a sale, a purchase or a stock movement (an opening stock is one)
   * points at the product: then it is never deleted, only disabled (owner, 2026-12-12).
   */
  async hasRecords(q: Executor, id: number): Promise<boolean> {
    const movement = await q.selectFrom('stock_movements').select('id').where('product_id', '=', id).limit(1).executeTakeFirst();
    if (movement) return true;
    const sold = await q.selectFrom('invoice_items').select('id').where('product_id', '=', id).limit(1).executeTakeFirst();
    if (sold) return true;
    const bought = await q.selectFrom('purchase_items').select('id').where('product_id', '=', id).limit(1).executeTakeFirst();
    return Boolean(bought);
  },

  /** Deletes the row for good: only after hasRecords said no (the foreign keys refuse it otherwise). */
  async remove(q: Executor, id: number): Promise<void> {
    await q.deleteFrom('products').where('id', '=', id).execute();
  },

  async setStock(q: Executor, id: number, stockQty: number): Promise<void> {
    await q.updateTable('products').set({ stock_qty: stockQty, updated_at: now() }).where('id', '=', id).execute();
  },

  async listActive(q: Executor, limit?: number, offset = 0): Promise<Product[]> {
    let query = q.selectFrom('products').selectAll().where('active', '=', 1).orderBy('id', 'asc');
    if (limit !== undefined) query = query.limit(limit).offset(offset);
    return (await query.execute()) as Product[];
  },

  async countActive(q: Executor): Promise<number> {
    const row = await q.selectFrom('products').select((eb) => eb.fn.countAll<number>().as('n')).where('active', '=', 1).executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  /** The disabled products (owner, 2026-12-12), oldest first, for the inventory screen to bring back or delete. */
  async listInactive(q: Executor, limit?: number, offset = 0): Promise<Product[]> {
    let query = q.selectFrom('products').selectAll().where('active', '=', 0).orderBy('id', 'asc');
    if (limit !== undefined) query = query.limit(limit).offset(offset);
    return (await query.execute()) as Product[];
  },

  async countInactive(q: Executor): Promise<number> {
    const row = await q.selectFrom('products').select((eb) => eb.fn.countAll<number>().as('n')).where('active', '=', 0).executeTakeFirst();
    return Number(row?.n ?? 0);
  },
};

// ---------------------------------------------------------- product images

/** A product's picture (owner, 2026-12-12), kept apart so product reads never carry its bytes. */
export interface StoredImage {
  data: Buffer;
  type: string;
}

export const images = {
  async find(q: Executor, productId: number): Promise<StoredImage | undefined> {
    const row = await q.selectFrom('product_images').select(['data', 'image_type']).where('product_id', '=', productId).executeTakeFirst();
    return row && { data: row.data, type: row.image_type };
  },

  /** Stores or replaces the picture, and puts its time on the product (the version in its link). */
  async save(q: Executor, productId: number, image: StoredImage, at: string): Promise<void> {
    await q
      .insertInto('product_images')
      .values({ product_id: productId, image_type: image.type, data: image.data, updated_at: at })
      .onDuplicateKeyUpdate({ image_type: image.type, data: image.data, updated_at: at })
      .execute();
    await q.updateTable('products').set({ image_updated_at: at }).where('id', '=', productId).execute();
  },

  async remove(q: Executor, productId: number): Promise<void> {
    await q.deleteFrom('product_images').where('product_id', '=', productId).execute();
    await q.updateTable('products').set({ image_updated_at: null }).where('id', '=', productId).execute();
  },
};

// --------------------------------------------------------- stock movements

export interface NewMovement {
  product_id: number;
  type: StockMovement['type'];
  qty_delta: number;
  balance_after: number;
  reference_no: string;
  notes: string;
  created_at: string;
  /** Who recorded it (R3.4): the cashier of a sale, the buyer of a purchase, the one who adjusted. */
  created_by: number;
}

export const movements = {
  async insert(q: Executor, movement: NewMovement): Promise<number> {
    const result = await q.insertInto('stock_movements').values(movement).executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  /** One movement with its product's names (as in recent()). */
  async findById(q: Executor, id: number): Promise<StockMovement | undefined> {
    return (await q
      .selectFrom('stock_movements as sm')
      .innerJoin('products as p', 'p.id', 'sm.product_id')
      .selectAll('sm')
      .select(['p.name_ar as product_name_ar', 'p.name_en as product_name_en', 'p.sku as sku'])
      .where('sm.id', '=', id)
      .executeTakeFirst()) as StockMovement | undefined;
  },

  async recent(q: Executor, limit = 80, offset = 0): Promise<StockMovement[]> {
    return (await q
      .selectFrom('stock_movements as sm')
      .innerJoin('products as p', 'p.id', 'sm.product_id')
      .selectAll('sm')
      .select(['p.name_ar as product_name_ar', 'p.name_en as product_name_en', 'p.sku as sku'])
      .orderBy('sm.id', 'desc')
      .limit(limit)
      .offset(offset)
      .execute()) as StockMovement[];
  },

  /** Movements that have their product (the same join as recent()). */
  async count(q: Executor): Promise<number> {
    const row = await q
      .selectFrom('stock_movements as sm')
      .innerJoin('products as p', 'p.id', 'sm.product_id')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst();
    return Number(row?.n ?? 0);
  },
};

// --------------------------------------------------------------- categories

export const categories = {
  /** In POS tab order, with the number of active products. */
  async list(q: Executor): Promise<Category[]> {
    const rows = await q
      .selectFrom('categories as c')
      .select(['c.id', 'c.name_ar', 'c.name_en', 'c.sort_order', 'c.created_at', 'c.updated_at'])
      .select((eb) =>
        eb
          .selectFrom('products as p')
          .select(eb.fn.countAll<number>().as('n'))
          .whereRef('p.category_id', '=', 'c.id')
          .where('p.active', '=', 1)
          .as('product_count')
      )
      .orderBy('c.sort_order', 'asc')
      .orderBy('c.id', 'asc')
      .execute();
    return rows.map((r) => ({ ...r, product_count: Number(r.product_count ?? 0) }));
  },

  async findById(q: Executor, id: number): Promise<Category | undefined> {
    return (await this.list(q)).find((c) => c.id === id);
  },

  async nameTaken(q: Executor, nameAr: string, exceptId = 0): Promise<boolean> {
    const row = await q
      .selectFrom('categories')
      .select('id')
      .where('name_key', '=', categoryKey(nameAr))
      .where('id', '!=', exceptId)
      .executeTakeFirst();
    return Boolean(row);
  },

  /**
   * The category with this Arabic name, created (last in order) when missing.
   * Read with FOR UPDATE inside a transaction (latest committed); when another
   * request creates the same name at the same moment, the unique key refuses
   * the second insert and the category the first one made is used.
   */
  async findOrCreate(q: Executor, nameAr: string, nameEn = ''): Promise<{ category: Category; created: boolean }> {
    const cleanAr = nameAr.trim().replace(/\s+/g, ' ');
    const key = categoryKey(cleanAr);
    const existingId = async () =>
      (
        await q
          .selectFrom('categories')
          .select('id')
          .where('name_key', '=', key)
          .$if(q.isTransaction, (qb) => qb.forUpdate())
          .executeTakeFirst()
      )?.id;
    const found = await existingId();
    if (found !== undefined) return { category: await this.findByIdOrThrow(q, found), created: false };
    const next = await q
      .selectFrom('categories')
      .select((eb) => eb.fn.coalesce(eb.fn.max('sort_order'), eb.val(0)).as('max'))
      .executeTakeFirst();
    const stamp = now();
    try {
      const result = await q
        .insertInto('categories')
        .values({
          name_ar: cleanAr,
          name_en: nameEn.trim() || cleanAr,
          name_key: key,
          sort_order: Number(next?.max ?? 0) + 1,
          created_at: stamp,
          updated_at: stamp,
        })
        .executeTakeFirstOrThrow();
      return { category: await this.findByIdOrThrow(q, Number(result.insertId)), created: true };
    } catch (err) {
      const raced = isDuplicateKey(err, 'uq_categories_name_key') ? await existingId() : undefined;
      if (raced === undefined) throw err;
      return { category: await this.findByIdOrThrow(q, raced), created: false };
    }
  },

  async findByIdOrThrow(q: Executor, id: number): Promise<Category> {
    const category = await this.findById(q, id);
    if (!category) throw new Error(`Category ${id} vanished inside its own transaction.`);
    return category;
  },

  /** A rename reaches every product of the category (their display copy). */
  async rename(q: Executor, id: number, nameAr: string, nameEn: string): Promise<void> {
    const stamp = now();
    await q
      .updateTable('categories')
      .set({ name_ar: nameAr, name_en: nameEn, name_key: categoryKey(nameAr), updated_at: stamp })
      .where('id', '=', id)
      .execute();
    await q
      .updateTable('products')
      .set({ category_ar: nameAr, category_en: nameEn, updated_at: stamp })
      .where('category_id', '=', id)
      .execute();
  },

  async reorder(q: Executor, ids: readonly number[]): Promise<void> {
    for (const [index, id] of ids.entries()) {
      await q.updateTable('categories').set({ sort_order: index + 1 }).where('id', '=', id).execute();
    }
  },

  /** Hidden (deleted) products keep the old name as text; their link is cleared. */
  async delete(q: Executor, id: number): Promise<void> {
    await q.updateTable('products').set({ category_id: null }).where('category_id', '=', id).execute();
    await q.deleteFrom('categories').where('id', '=', id).execute();
  },
};
