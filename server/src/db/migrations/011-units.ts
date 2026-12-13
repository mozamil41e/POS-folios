import { sql, type Kysely } from 'kysely';

/**
 * Units of measure (owner, 2026-12-13, the restaurant manager's spec, stage A).
 * - units: the 9 standard units (piece, unit, carton, box, pack, kg, g, L,
 *   ml), each with a fixed code (its names may be changed), and later the
 *   restaurant's own (no code). A count, mass or volume unit has a fixed size
 *   in its dimension (g = 1, kg = 1000); a package has none.
 * - products.base_unit_id: the one unit each product's stock is kept in.
 * - product_units: the other units a product is bought in, each with its
 *   factor (base units in one), or entered by its actual quantity on receipt.
 *
 * Every existing product is given the unit its unit text names (decision 2):
 * "حبة" or "Pcs" the piece, "كيلو" the kg, and a text that is no standard
 * unit becomes a package unit of that name. Its stock, cost and history stay
 * exactly as they are, in the unit they always meant; its unit text is not
 * touched either. Nothing is removed or rewritten (not `destructive`), and
 * each step checks whether it is done, so a failed start can run it again.
 *
 * The standard units and their old spellings are written out here as they
 * were on the day (shared/units.ts may grow; a migration never changes).
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

const STANDARD: ReadonlyArray<{ code: string; ar: string; en: string; dimension: string; size: number | null; aliases: string[] }> = [
  { code: 'piece', ar: 'حبة', en: 'Piece', dimension: 'count', size: 1, aliases: ['حبه', 'قطعة', 'قطعه', 'pcs', 'pc', 'piece', 'pieces'] },
  { code: 'unit', ar: 'وحدة', en: 'Unit', dimension: 'count', size: 1, aliases: ['وحده', 'unit', 'units'] },
  { code: 'carton', ar: 'كرتونة', en: 'Carton', dimension: 'package', size: null, aliases: ['كرتونه', 'كرتون', 'carton', 'ctn'] },
  { code: 'box', ar: 'صندوق', en: 'Box', dimension: 'package', size: null, aliases: ['box'] },
  { code: 'pack', ar: 'عبوة', en: 'Pack', dimension: 'package', size: null, aliases: ['عبوه', 'علبة', 'علبه', 'باكت', 'pack'] },
  { code: 'kg', ar: 'كجم', en: 'kg', dimension: 'mass', size: 1000, aliases: ['كيلو', 'كيلوجرام', 'كيلو جرام', 'كغ', 'kg', 'kilo', 'kilogram'] },
  { code: 'g', ar: 'جم', en: 'g', dimension: 'mass', size: 1, aliases: ['جرام', 'غرام', 'غ', 'g', 'gram', 'gm'] },
  { code: 'l', ar: 'لتر', en: 'L', dimension: 'volume', size: 1000, aliases: ['l', 'liter', 'litre', 'ltr'] },
  { code: 'ml', ar: 'مل', en: 'ml', dimension: 'volume', size: 1, aliases: ['ملي', 'ml', 'مل لتر'] },
];

const textKey = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

async function hasTable(db: Kysely<unknown>, table: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function column(db: Kysely<unknown>, table: string, name: string): Promise<{ nullable: boolean } | undefined> {
  const { rows } = await sql<{ nullable: string }>`
    SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${name}
  `.execute(db);
  return rows[0] ? { nullable: rows[0].nullable === 'YES' } : undefined;
}

async function hasForeignKey(db: Kysely<unknown>, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND CONSTRAINT_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasIndex(db: Kysely<unknown>, table: string, name: string): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND INDEX_NAME = ${name}
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

/** The unit with this Arabic name (the table's collation decides, as its unique key does). */
async function unitNamed(db: Kysely<unknown>, nameAr: string): Promise<number | undefined> {
  const { rows } = await sql<{ id: number }>`SELECT id FROM units WHERE name_ar = ${nameAr}`.execute(db);
  return rows[0] ? Number(rows[0].id) : undefined;
}

async function unitCoded(db: Kysely<unknown>, code: string): Promise<number | undefined> {
  const { rows } = await sql<{ id: number }>`SELECT id FROM units WHERE code = ${code}`.execute(db);
  return rows[0] ? Number(rows[0].id) : undefined;
}

/** A unit found by its code (a standard one) or its Arabic name, or added. */
async function addUnit(db: Kysely<unknown>, code: string | null, ar: string, en: string, dimension: string, size: number | null): Promise<number> {
  const found = code === null ? await unitNamed(db, ar) : await unitCoded(db, code);
  if (found !== undefined) return found;
  await sql`
    INSERT INTO units (code, name_ar, name_en, dimension, base_size, created_at)
    VALUES (${code}, ${ar}, ${en}, ${dimension}, ${size}, UTC_TIMESTAMP(3))
  `.execute(db);
  return (await unitNamed(db, ar)) as number;
}

const standardFor = (text: string) => {
  const key = textKey(text);
  return key ? STANDARD.find((u) => key === textKey(u.ar) || key === textKey(u.en) || u.aliases.some((a) => textKey(a) === key)) : undefined;
};

/**
 * The unit a product's unit text stands for: the Arabic text decides (the
 * English one was often left as the form's "Pcs"), the English one only when
 * there is no Arabic text. A standard unit, or a package of that name.
 */
async function unitForText(db: Kysely<unknown>, unitAr: string, unitEn: string): Promise<number> {
  const name = unitAr.trim().replace(/\s+/g, ' ').slice(0, 30);
  const standard = name ? standardFor(name) : standardFor(unitEn);
  if (standard) return addUnit(db, standard.code, standard.ar, standard.en, standard.dimension, standard.size);
  if (!name) return addUnit(db, 'piece', 'حبة', 'Piece', 'count', 1);
  // The English text becomes its English name only when it is one: no Arabic letters, and not another unit's name.
  const english = unitEn.trim().slice(0, 30);
  const keepEnglish = english !== '' && !/[؀-ۿ]/.test(english) && !standardFor(english);
  return addUnit(db, null, name, keepEnglish ? english : '', 'package', null);
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasTable(db, 'units'))) {
    await sql
      .raw(
        `CREATE TABLE units (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          code VARCHAR(20) ${CODE} NULL,
          name_ar VARCHAR(30) NOT NULL,
          name_en VARCHAR(30) NOT NULL DEFAULT '',
          dimension VARCHAR(10) ${CODE} NOT NULL,
          base_size DECIMAL(14,6) NULL,
          created_at DATETIME(3) NOT NULL,
          PRIMARY KEY (id),
          UNIQUE KEY uq_units_code (code),
          UNIQUE KEY uq_units_name_ar (name_ar),
          CONSTRAINT chk_units_dimension CHECK (dimension IN ('count', 'mass', 'volume', 'package')),
          CONSTRAINT chk_units_size CHECK (
            (dimension = 'package' AND base_size IS NULL) OR (dimension <> 'package' AND base_size > 0)
          )
        ) ${TABLE}`
      )
      .execute(db);
  }
  for (const unit of STANDARD) await addUnit(db, unit.code, unit.ar, unit.en, unit.dimension, unit.size);

  if (!(await column(db, 'products', 'base_unit_id'))) {
    await sql.raw('ALTER TABLE products ADD COLUMN base_unit_id BIGINT UNSIGNED NULL').execute(db);
  }
  // Every product without a unit yet, one unit text at a time.
  const { rows: texts } = await sql<{ unit_ar: string; unit_en: string }>`
    SELECT DISTINCT unit_ar, unit_en FROM products WHERE base_unit_id IS NULL
  `.execute(db);
  for (const text of texts) {
    const unitId = await unitForText(db, text.unit_ar, text.unit_en);
    await sql`
      UPDATE products SET base_unit_id = ${unitId}
      WHERE base_unit_id IS NULL AND unit_ar = ${text.unit_ar} AND unit_en = ${text.unit_en}
    `.execute(db);
  }
  if ((await column(db, 'products', 'base_unit_id'))?.nullable) {
    await sql.raw('ALTER TABLE products MODIFY base_unit_id BIGINT UNSIGNED NOT NULL').execute(db);
  }
  if (!(await hasIndex(db, 'products', 'idx_products_base_unit'))) {
    await sql.raw('ALTER TABLE products ADD KEY idx_products_base_unit (base_unit_id)').execute(db);
  }
  if (!(await hasForeignKey(db, 'fk_products_base_unit'))) {
    await sql
      .raw('ALTER TABLE products ADD CONSTRAINT fk_products_base_unit FOREIGN KEY (base_unit_id) REFERENCES units (id) ON DELETE RESTRICT')
      .execute(db);
  }

  if (!(await hasTable(db, 'product_units'))) {
    await sql
      .raw(
        `CREATE TABLE product_units (
          id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          product_id BIGINT UNSIGNED NOT NULL,
          unit_id BIGINT UNSIGNED NOT NULL,
          factor DECIMAL(14,6) NULL,
          weighed TINYINT NOT NULL DEFAULT 0,
          is_default TINYINT NOT NULL DEFAULT 0,
          PRIMARY KEY (id),
          UNIQUE KEY uq_product_units (product_id, unit_id),
          KEY idx_product_units_unit (unit_id),
          CONSTRAINT fk_product_units_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
          CONSTRAINT fk_product_units_unit FOREIGN KEY (unit_id) REFERENCES units (id) ON DELETE RESTRICT,
          CONSTRAINT chk_product_units_flags CHECK (weighed IN (0, 1) AND is_default IN (0, 1)),
          CONSTRAINT chk_product_units_factor CHECK ((weighed = 1 AND factor IS NULL) OR (weighed = 0 AND factor > 0))
        ) ${TABLE}`
      )
      .execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  if (await hasTable(db, 'product_units')) await sql.raw('DROP TABLE product_units').execute(db);
  if (await hasForeignKey(db, 'fk_products_base_unit')) {
    await sql.raw('ALTER TABLE products DROP FOREIGN KEY fk_products_base_unit').execute(db);
  }
  if (await hasIndex(db, 'products', 'idx_products_base_unit')) {
    await sql.raw('ALTER TABLE products DROP INDEX idx_products_base_unit').execute(db);
  }
  if (await column(db, 'products', 'base_unit_id')) await sql.raw('ALTER TABLE products DROP COLUMN base_unit_id').execute(db);
  if (await hasTable(db, 'units')) await sql.raw('DROP TABLE units').execute(db);
}
