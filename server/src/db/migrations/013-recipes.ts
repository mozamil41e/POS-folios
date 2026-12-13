import { sql, type Kysely } from 'kysely';

/**
 * Prepared products and their recipes (owner, 2026-12-13, the restaurant
 * manager's spec, stage B).
 * - products.kind takes 'prepared': made in the restaurant from its recipe,
 *   kept in stock and sold from it, never bought. No product changes kind.
 * - recipes: one per prepared product, with how many one round makes
 *   (yield_qty). Owned by the product (CASCADE): a product deleted for good
 *   (it never had a record) takes its recipe.
 * - recipe_lines: the ingredients, each in its own base unit (qty), and as
 *   written (unit_id, unit_qty: 0.12 kg of meat kept in g). An ingredient in a
 *   recipe cannot be deleted (RESTRICT; the inventory module says why first).
 * A batch keeps its own copy of the recipe (migration 014), so editing one
 * never touches what was made before.
 *
 * Nothing is removed or rewritten (not `destructive`). MySQL runs DDL outside
 * transactions: each step checks whether it is done, so a start that failed
 * half-way can run the migration again from the top.
 */

const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
const KIND_CHECK = 'chk_products_kind';
const KINDS_BEFORE = "'stocked', 'dish', 'raw'";

async function hasTable(db: Kysely<unknown>, table: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

/** A CHECK constraint's rule as the server stores it, or undefined when there is none. */
async function checkClause(db: Kysely<unknown>, name: string): Promise<string | undefined> {
  const { rows } = await sql<{ clause: string }>`
    SELECT CHECK_CLAUSE AS clause FROM information_schema.CHECK_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return rows[0]?.clause;
}

/** Replaces the product kinds rule (both engines need the old one dropped first). */
async function setKinds(db: Kysely<unknown>, kinds: string): Promise<void> {
  if ((await checkClause(db, KIND_CHECK)) !== undefined) {
    await sql.raw(`ALTER TABLE products DROP CONSTRAINT ${KIND_CHECK}`).execute(db);
  }
  await sql.raw(`ALTER TABLE products ADD CONSTRAINT ${KIND_CHECK} CHECK (kind IN (${kinds}))`).execute(db);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  // Already done when the stored rule names the new kind (each engine writes the rule its own way).
  if (!(await checkClause(db, KIND_CHECK))?.includes('prepared')) {
    await setKinds(db, `${KINDS_BEFORE}, 'prepared'`);
  }
  if (!(await hasTable(db, 'recipes'))) {
    await sql
      .raw(
        `CREATE TABLE recipes (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          product_id BIGINT UNSIGNED NOT NULL,
          yield_qty DECIMAL(14,3) NOT NULL DEFAULT 1,
          notes VARCHAR(300) NOT NULL DEFAULT '',
          created_at DATETIME(3) NOT NULL,
          updated_at DATETIME(3) NOT NULL,
          PRIMARY KEY (id),
          UNIQUE KEY uq_recipes_product (product_id),
          CONSTRAINT fk_recipes_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
          CONSTRAINT chk_recipes_yield CHECK (yield_qty > 0)
        ) ${TABLE}`
      )
      .execute(db);
  }
  if (!(await hasTable(db, 'recipe_lines'))) {
    await sql
      .raw(
        `CREATE TABLE recipe_lines (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          recipe_id BIGINT UNSIGNED NOT NULL,
          component_id BIGINT UNSIGNED NOT NULL,
          qty DECIMAL(14,3) NOT NULL,
          unit_id BIGINT UNSIGNED NOT NULL,
          unit_qty DECIMAL(14,3) NOT NULL,
          sort_order INT UNSIGNED NOT NULL DEFAULT 0,
          PRIMARY KEY (id),
          UNIQUE KEY uq_recipe_lines (recipe_id, component_id),
          KEY idx_recipe_lines_component (component_id),
          KEY idx_recipe_lines_unit (unit_id),
          CONSTRAINT fk_recipe_lines_recipe FOREIGN KEY (recipe_id) REFERENCES recipes (id) ON DELETE CASCADE,
          CONSTRAINT fk_recipe_lines_component FOREIGN KEY (component_id) REFERENCES products (id) ON DELETE RESTRICT,
          CONSTRAINT fk_recipe_lines_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE RESTRICT,
          CONSTRAINT chk_recipe_lines_qty CHECK (qty > 0 AND unit_qty > 0)
        ) ${TABLE}`
      )
      .execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // The old rule cannot hold while a prepared product exists: down refuses, before changing anything, rather than lose it.
  const { rows } = await sql<{ n: number }>`SELECT COUNT(*) AS n FROM products WHERE kind = 'prepared'`.execute(db);
  if (Number(rows[0]?.n ?? 0) > 0) throw new Error('013-recipes: prepared products exist; they would break the old kinds rule.');
  if (await hasTable(db, 'recipe_lines')) await sql.raw('DROP TABLE recipe_lines').execute(db);
  if (await hasTable(db, 'recipes')) await sql.raw('DROP TABLE recipes').execute(db);
  await setKinds(db, KINDS_BEFORE);
}
