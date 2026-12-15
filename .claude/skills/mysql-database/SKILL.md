---
name: mysql-database
description: Use for RahmaPoint database work - schema design, normalization, relationships, foreign keys, indexes, CHECK constraints, Kysely migrations, query optimization, transactions and row locking, document numbering, data integrity, and backups. The app runs on MySQL / MariaDB since R3.3 (Hostinger's MariaDB 12.3.3; the owner's MySQL locally): SQL common to both engines only.
---

# MySQL / MariaDB Database — RahmaPoint

Engine: **MariaDB 12.3.3 on Hostinger Business** (`SELECT VERSION()`, 2026-11-28) and the owner's MySQL locally; CI tests MySQL 8.4 and MariaDB 12.3.3. Write SQL in the **portable MySQL/MariaDB subset**. The full target schema is in `docs/DATABASE_AUDIT.md` §11.

## When to use / not use
- **Use:** creating or altering tables, writing migrations, adding indexes or constraints, designing new entities (menu, recipes, sequences), tuning queries, transactions and locking, backup and restore.
- **Don't use for:** business-rule placement (`nodejs-backend`) or hosting setup (`devops`).

## Current state (MySQL / MariaDB since R3.3)
- The schema is the Kysely migrations in `server/src/db/migrations/` (listed in `index.ts`, run by `migrate.ts` / `npm run db:migrate`). Never edit an applied migration: add the next number.
- Connections: `server/src/db/mysql.ts` (pool of 5, UTC, strict `SQL_MODE`, 10 s lock wait, DECIMAL as numbers, DATETIME as ISO strings through `timestamps.ts`).
- `last_value` is reserved in MySQL 8+: quote it in hand-written SQL. Do not sort `information_schema` in SQL (MariaDB orders names case-insensitively). Group by every selected non-aggregated column (MariaDB's ONLY_FULL_GROUP_BY does not infer it from the key).
- A read that decides a write, inside a transaction, uses FOR UPDATE (see `server/src/db/transaction.ts`).
- Tests: a database per test file (`tests/helpers/app.ts`), `tests/api/mysql-schema.test.ts` for the schema, `tests/api/concurrency.test.ts` for locking.

## Migrations at start-up and recovery (R3.5)
- `prepareDatabase(kysely, { logger })` runs at every start (`server/src/main.ts`): pending migrations under the database's own lock (`migrationLockName()` in `server/src/db/mysql.ts`), then the admin role refresh. It throws on a failed migration or a lock not obtained in 60 s, and the server exits.
- A new migration: next number in its name (`003-...`), a line in `migrations/index.ts`, `up` and `down`, one small change. Destructive (drops or rewrites data): add `destructive: { tables: [...] }`, ask the owner first; the tables are copied to `backup_<number>_<table>` before it runs, and a copy left by a failed attempt is kept.
- Recovery when a start fails in production (hPanel shows "database not ready" in the app's log):
  1. Read the error. Wrong or missing `DB_*` variables, or the lock held: fix them in hPanel and restart; nothing was changed.
  2. A migration failed half way: MySQL kept the statements that ran. Look at the schema in phpMyAdmin, undo those statements by hand (or finish them), then restart: the migration runs again from the top. Never mark it as applied by hand.
  3. Data lost by a destructive migration: restore from `backup_<number>_<table>` (`INSERT ... SELECT`, or `RENAME TABLE`). Drop the copies only once the owner confirms the data is right.
  4. Last resort: revert `main` to the previous commit, only when the old code works with the schema as it now is.

## Design rules
- Engine `InnoDB`, charset `utf8mb4`, collation `utf8mb4_unicode_ci` on every table.
- Primary keys: `BIGINT UNSIGNED AUTO_INCREMENT`. Tables are plural `snake_case`. Bilingual columns use the `_ar`/`_en` suffix.
- Types:

| Kind | Type |
|---|---|
| Money | `DECIMAL(12,2)` |
| Quantity | `DECIMAL(14,3)` |
| Unit cost per base unit | `DECIMAL(14,6)` |
| Tax rate | `DECIMAL(5,2)` |
| Boolean | `TINYINT(1)` |
| Timestamp (UTC) | `DATETIME(3)` |
| Business date (Asia/Riyadh) | `DATE` |
| UUID | `CHAR(36)` |
| JSON | `JSON` (a validated LONGTEXT in MariaDB) |

- Enumerations: `VARCHAR(n)` plus `CHECK (col IN (...))`, not `ENUM`, because it migrates more easily. CHECK constraints are enforced in MariaDB ≥ 10.2.
- Every relationship gets an explicit FK:
  - financial data: `ON DELETE RESTRICT`
  - owned children: `CASCADE`, only for non-financial data such as `recipe_lines` and `role_permissions`
  - optional references: `SET NULL`
- Normalise where it prevents anomalies: `role_permissions` instead of a JSON list, and `purchase_payments` instead of a running `paid_amount` alone.
- **Snapshot on purpose** inside historical documents: line name, price, tax rate and `unit_cost` on `invoice_items`. Never re-derive history from the current catalog.
- Financial documents are **never hard-deleted**. Use `status = 'void'` with `void_reason`, `voided_by`, `voided_at`, or a reversing document.
- Every document and stock movement has `created_by`, and every financial or admin change writes to `audit_logs`.
- **No `tenant_id` in this project.** SaaS is a later project; see the `saas-architecture` skill.
- Avoid non-portable features: `INSERT … RETURNING` (MariaDB-only), MySQL-8-only JSON table functions, `CONVERT_TZ` with named zones (the tz tables may be missing). KSA has no DST, so use the fixed offset `'+03:00'` or compute `business_date` in the application.

## Indexing rules
- Index every FK column, because InnoDB does not do this for you on every engine and version.
- Put composite indexes in this order: **equality columns first, then the range or sort column**. Examples: `(document_type, business_date)`, `(inventory_item_id, created_at)`.
- Don't wrap indexed columns in functions inside `WHERE` (no `DATE(created_at) = ?`). Filter on `business_date` or on a half-open UTC range instead.
- Run `EXPLAIN` on every report query and every list query. Avoid `type: ALL` scans on growing tables.

## Migration recipe (Kysely Migrator)
1. Create the file `server/src/db/migrations/00NN_<verb>_<thing>.ts` with both `up` and `down`.
2. Prefer additive changes: add the column as nullable or with a default, backfill it, then tighten it in a later migration.
3. **A destructive change** (DROP, type narrowing, data rewrite) requires all of the following:
   - a documented backup step
   - a rollback plan
   - an explicit owner approval note in the PR
4. Run `up → down → up` against MariaDB in CI.
5. Migrations run at boot under `SELECT GET_LOCK('mizan_migrations', 30)`. If a migration fails, the app refuses to start.

```ts
import { Kysely, sql } from 'kysely';
export async function up(db: Kysely<any>) {
  await db.schema.createTable('document_sequences')
    .addColumn('doc_type', 'varchar(20)', (c) => c.notNull())
    .addColumn('period_year', 'smallint', (c) => c.notNull().unsigned())
    .addColumn('last_value', 'integer', (c) => c.notNull().unsigned().defaultTo(0))
    .addPrimaryKeyConstraint('pk_document_sequences', ['doc_type', 'period_year'])
    .execute();
}
export async function down(db: Kysely<any>) { await db.schema.dropTable('document_sequences').execute(); }
```

## Transactions, locking, sequences
- The default isolation level (REPEATABLE READ) is fine. Do **read-then-write on stock under `SELECT … FOR UPDATE`**, locking rows in ascending id order to avoid deadlocks. Retry once on deadlock errors (`ER_LOCK_DEADLOCK`, 1213).
- Keep transactions short. No HTTP calls inside them.
- Atomic yearly numbering, inside the same transaction as the document:
```sql
INSERT INTO document_sequences (doc_type, period_year, last_value)
VALUES (?, ?, LAST_INSERT_ID(1))
ON DUPLICATE KEY UPDATE last_value = LAST_INSERT_ID(last_value + 1);
SELECT LAST_INSERT_ID() AS n;   -- read immediately, before any other insert
```
- **Never `SELECT COUNT(*) + 1`.** That is the current bug at `server.ts:568` and `:1188`.

## Query patterns
- Lists: select explicit columns, use `LIMIT/OFFSET` (or keyset pagination for large ledgers), and run a separate `COUNT(*)` only when the UI needs the total.
- Avoid N+1. Fetch children with `WHERE parent_id IN (…)` in one query and group them in code.
- Example report (daily sales):
```sql
SELECT business_date,
       SUM(CASE WHEN document_type = 'invoice' THEN grand_total ELSE -grand_total END) AS net_sales,
       SUM(CASE WHEN document_type = 'invoice' THEN vat_total   ELSE -vat_total   END) AS net_vat,
       SUM(CASE WHEN document_type = 'invoice' THEN cost_total  ELSE -cost_total  END) AS cogs
FROM invoices
WHERE business_date BETWEEN ? AND ?
GROUP BY business_date ORDER BY business_date;
```
- Recipe consumption: join `invoice_items → recipe_lines → inventory_items`, or read the `stock_movements` rows with `movement_type = 'sale'`. The ledger is the source of truth for quantities.

## Data integrity checks (run in tests)
- For every inventory item, `SUM(qty_delta)` over `stock_movements` must equal `inventory_items.stock_qty`.
- For every invoice, the sum of its line totals must equal `grand_total` exactly (after discount allocation).
- Document numbers within `(doc_type, year)` must be unique with no duplicates. Gaps are acceptable when a transaction rolls back.
- Negative tests: CHECK and FK constraints must reject invalid rows.

## Backup & restore
- Hostinger's built-in backups, plus a daily export by a cron script to off-site storage.
- Restore drill: restore the export into a scratch DB, run the integrity checks, and record the time taken (RTO).
- Before any migration in production: export first and confirm the file size and row counts.

## Anti-patterns already in this repo (don't copy them)
- `SELECT *` returned to clients (`db.ts:826`, `:875`).
- `LIMIT 100` lists used as report sources (`db.ts:850-894`).
- An N+1 loop for line items (`db.ts:877-881`).
- `ON DELETE CASCADE` from products onto stock history (`db.ts:104`).
- Free-text references (`related_invoice_number`) instead of FKs.
- A ledger that records the requested delta instead of the applied one (`server.ts:1076-1089`).

## Done checklist
- [ ] The owner approved the impact summary. Destructive changes have a backup, a rollback plan and approval.
- [ ] Types follow the table above. FKs, CHECK constraints and indexes are present, and every FK is indexed.
- [ ] Portable MySQL/MariaDB SQL only. Tested against MariaDB of the same major version as Hostinger.
- [ ] The migration has `up` and `down` and passes `up → down → up` in CI.
- [ ] `EXPLAIN` checked for new list and report queries.
- [ ] Integrity checks pass, and the real results have been reported.
