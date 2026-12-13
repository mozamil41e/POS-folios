import type { ProductionBatch, ProductionLine, Recipe, RecipeLine } from '../../../../shared/types.ts';
import type { Executor } from '../../db/kysely.ts';

/**
 * Recipes and production batches data access (owner, 2026-12-13, stage B).
 * Named columns, never SELECT *; the lines of a list come in one query.
 * Batches are never deleted: they are voided, keeping who, when and why.
 */
const BATCH_COLUMNS = [
  'id',
  'batch_number',
  'product_id',
  'sku',
  'name_ar',
  'name_en',
  'unit_ar',
  'unit_en',
  'qty',
  'yield_qty',
  'unit_cost',
  'total_cost',
  'notes',
  'business_date',
  'created_at',
  'created_by',
  'status',
  'void_reason',
  'voided_at',
  'voided_by',
] as const;

const LINE_COLUMNS = ['batch_id', 'component_id', 'sku', 'name_ar', 'name_en', 'unit_ar', 'unit_en', 'qty', 'unit_cost', 'line_cost'] as const;

/** `{ forUpdate: true }` inside a transaction when the row decides a write (R3.3). */
export interface ReadOptions {
  forUpdate?: boolean;
}

/** Who made and who voided them, by their current names: one query for all the rows. */
async function namesOf(q: Executor, rows: ReadonlyArray<{ created_by: number; voided_by: number | null }>): Promise<Map<number, string>> {
  const ids = [...new Set(rows.flatMap((r) => [r.created_by, ...(r.voided_by ? [r.voided_by] : [])]))];
  if (ids.length === 0) return new Map();
  const users = await q.selectFrom('users').select(['id', 'full_name']).where('id', 'in', ids).execute();
  return new Map(users.map((u) => [u.id, u.full_name]));
}

type BatchRow = Omit<ProductionBatch, 'lines' | 'status' | 'created_by_name' | 'voided_by_name' | 'created_by'> & {
  status: string;
  created_by: number;
};

/** The batches with their lines and names, in the order given. */
async function withLines(q: Executor, rows: readonly BatchRow[]): Promise<ProductionBatch[]> {
  if (rows.length === 0) return [];
  const lines = await q
    .selectFrom('production_lines')
    .select(LINE_COLUMNS)
    .where(
      'batch_id',
      'in',
      rows.map((r) => r.id)
    )
    .orderBy('id', 'asc')
    .execute();
  const byBatch = new Map<number, ProductionLine[]>();
  for (const { batch_id, ...line } of lines) {
    const list = byBatch.get(batch_id) ?? [];
    list.push(line);
    byBatch.set(batch_id, list);
  }
  const names = await namesOf(q, rows);
  return rows.map((row) => ({
    ...row,
    status: row.status === 'void' ? ('void' as const) : ('active' as const),
    created_by_name: names.get(row.created_by) ?? null,
    voided_by_name: row.voided_by ? (names.get(row.voided_by) ?? null) : null,
    lines: byBatch.get(row.id) ?? [],
  }));
}

export interface NewBatch {
  batch_number: string;
  product_id: number;
  sku: string;
  name_ar: string;
  name_en: string;
  unit_ar: string;
  unit_en: string;
  qty: number;
  yield_qty: number;
  unit_cost: number;
  total_cost: number;
  notes: string;
  business_date: string;
  created_at: string;
  created_by: number;
}

export type NewBatchLine = Required<ProductionLine> & { batch_id: number };

export const batches = {
  /** One page, newest first. */
  async page(q: Executor, limit: number, offset: number): Promise<ProductionBatch[]> {
    const rows = await q.selectFrom('production_batches').select(BATCH_COLUMNS).orderBy('id', 'desc').limit(limit).offset(offset).execute();
    return withLines(q, rows);
  },

  async count(q: Executor): Promise<number> {
    const row = await q.selectFrom('production_batches').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst();
    return Number(row?.n ?? 0);
  },

  async findById(q: Executor, id: number, options: ReadOptions = {}): Promise<ProductionBatch | undefined> {
    const row = await q
      .selectFrom('production_batches')
      .select(BATCH_COLUMNS)
      .where('id', '=', id)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? (await withLines(q, [row]))[0] : undefined;
  },

  async insert(q: Executor, values: NewBatch): Promise<number> {
    const result = await q.insertInto('production_batches').values(values).executeTakeFirstOrThrow();
    return Number(result.insertId);
  },

  async insertLines(q: Executor, lines: readonly NewBatchLine[]): Promise<void> {
    if (lines.length > 0) await q.insertInto('production_lines').values([...lines]).execute();
  },

  async void(q: Executor, id: number, reason: string, at: string, userId: number): Promise<void> {
    await q
      .updateTable('production_batches')
      .set({ status: 'void', void_reason: reason, voided_at: at, voided_by: userId })
      .where('id', '=', id)
      .execute();
  },
};

const RECIPE_COLUMNS = ['id', 'product_id', 'yield_qty', 'notes', 'updated_at'] as const;

/** The recipes with their lines, in the order given. */
async function recipesWithLines(q: Executor, rows: ReadonlyArray<Omit<Recipe, 'lines'>>): Promise<Recipe[]> {
  if (rows.length === 0) return [];
  const lines = await q
    .selectFrom('recipe_lines')
    .select(['recipe_id', 'component_id', 'qty', 'unit_id', 'unit_qty'])
    .where(
      'recipe_id',
      'in',
      rows.map((r) => r.id)
    )
    .orderBy('sort_order', 'asc')
    .orderBy('id', 'asc')
    .execute();
  const byRecipe = new Map<number, RecipeLine[]>();
  for (const { recipe_id, ...line } of lines) {
    const list = byRecipe.get(recipe_id) ?? [];
    list.push(line);
    byRecipe.set(recipe_id, list);
  }
  return rows.map((row) => ({ ...row, lines: byRecipe.get(row.id) ?? [] }));
}

export const recipes = {
  /** Every recipe, by product. */
  async all(q: Executor): Promise<Recipe[]> {
    const rows = await q.selectFrom('recipes').select(RECIPE_COLUMNS).orderBy('product_id', 'asc').execute();
    return recipesWithLines(q, rows);
  },

  async forProduct(q: Executor, productId: number, options: ReadOptions = {}): Promise<Recipe | undefined> {
    const row = await q
      .selectFrom('recipes')
      .select(RECIPE_COLUMNS)
      .where('product_id', '=', productId)
      .$if(Boolean(options.forUpdate), (qb) => qb.forUpdate())
      .executeTakeFirst();
    return row ? (await recipesWithLines(q, [row]))[0] : undefined;
  },

  /** Writes a product's recipe whole: its header, and its lines in the order given (the old ones go). */
  async save(
    q: Executor,
    productId: number,
    values: { yield_qty: number; notes: string; lines: readonly RecipeLine[] },
    at: string
  ): Promise<number> {
    const existing = await q.selectFrom('recipes').select('id').where('product_id', '=', productId).executeTakeFirst();
    let id: number;
    if (existing) {
      id = existing.id;
      await q.updateTable('recipes').set({ yield_qty: values.yield_qty, notes: values.notes, updated_at: at }).where('id', '=', id).execute();
      await q.deleteFrom('recipe_lines').where('recipe_id', '=', id).execute();
    } else {
      const result = await q
        .insertInto('recipes')
        .values({ product_id: productId, yield_qty: values.yield_qty, notes: values.notes, created_at: at, updated_at: at })
        .executeTakeFirstOrThrow();
      id = Number(result.insertId);
    }
    await q
      .insertInto('recipe_lines')
      .values(values.lines.map((line, index) => ({ recipe_id: id, ...line, sort_order: index + 1 })))
      .execute();
    return id;
  },
};
