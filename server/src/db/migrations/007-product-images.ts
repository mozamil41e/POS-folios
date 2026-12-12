import { sql, type Kysely } from 'kysely';

/**
 * A picture per product (owner, 2026-12-12, option b): shown on the till's
 * product card, in the inventory list and in the product form. Kept in the
 * database, as the logo is (005), because Hostinger replaces the app's folder
 * on every deploy: a file on disk would be lost.
 *
 * The bytes live in their own table, so reading products (every list, every
 * sale's lock) never carries them; `products.image_updated_at` says whether
 * there is one and versions its link (GET /api/v1/products/:id/image?v=...),
 * so a browser keeps each picture a year and fetches a new one once. The
 * picture belongs to its product: deleting a product (only one with no
 * records can be) takes it along.
 *
 * Adds a table and a column only (not `destructive`); each step checks
 * whether it is done, so a failed start can run it again.
 */

const CODE = 'CHARACTER SET utf8mb4 COLLATE utf8mb4_bin';
const TABLE = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

/** As on the day this migration was written (the logo's types). */
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

async function hasTable(db: Kysely<unknown>): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_images'
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

async function hasColumn(db: Kysely<unknown>): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT COUNT(*) AS n FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'products' AND COLUMN_NAME = 'image_updated_at'
  `.execute(db);
  return Number(rows[0]?.n ?? 0) > 0;
}

export async function up(db: Kysely<unknown>): Promise<void> {
  if (!(await hasTable(db))) {
    const types = IMAGE_TYPES.map((t) => `'${t}'`).join(', ');
    await sql
      .raw(
        `CREATE TABLE product_images (
          product_id BIGINT UNSIGNED NOT NULL,
          image_type VARCHAR(20) ${CODE} NOT NULL,
          data MEDIUMBLOB NOT NULL,
          updated_at DATETIME(3) NOT NULL,
          PRIMARY KEY (product_id),
          CONSTRAINT fk_product_images_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE,
          CONSTRAINT chk_product_images_type CHECK (image_type IN (${types}))
        ) ${TABLE}`
      )
      .execute(db);
  }
  if (!(await hasColumn(db))) {
    await sql.raw('ALTER TABLE products ADD COLUMN image_updated_at DATETIME(3) NULL').execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  if (await hasColumn(db)) await sql.raw('ALTER TABLE products DROP COLUMN image_updated_at').execute(db);
  if (await hasTable(db)) await sql.raw('DROP TABLE product_images').execute(db);
}
