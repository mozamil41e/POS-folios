# CLAUDE.md — Mizan POS Engineering Guide

Main engineering reference for this repository. Read it before changing anything. It reflects decisions confirmed by the project owner on 2026-11-24.

Detailed analysis lives in `docs/`:
- [PROJECT_ANALYSIS](docs/PROJECT_ANALYSIS.md)
- [ARCHITECTURE](docs/ARCHITECTURE.md)
- [DATABASE_AUDIT](docs/DATABASE_AUDIT.md)
- [SECURITY_AUDIT](docs/SECURITY_AUDIT.md)
- [REFACTORING_ROADMAP](docs/REFACTORING_ROADMAP.md)
- [SAAS_ARCHITECTURE](docs/SAAS_ARCHITECTURE.md) (future phase)

The docs are in Arabic with English technical terms. Reply to the owner in Arabic.

---

## 1. Project Overview

**Mizan POS** is a bilingual (Arabic RTL / English) point-of-sale and back-office system: sales, receipts, credit notes, inventory, purchasing, cash vouchers, reports, users and roles. It was generated from a Google AI Studio template as a **retail/supermarket POS with a ZATCA e-invoicing simulator**. It is now being refactored into a product for **one restaurant**.

### Confirmed scope

| In scope | Out of scope for this project |
|---|---|
| A single restaurant, one deployment | Multi-tenant SaaS, plans, billing. These are a **separate project after delivery** |
| Recipe-based inventory: selling a dish deducts its ingredients | Tables, kitchen tickets/KDS, item modifiers |
| Receipt QR = **link to the public invoice page** (D1/D8); a 5-field ZATCA Phase-1 TLV QR may be added later if the accountant confirms it (D7) | **Any ZATCA integration**: CSID, signing, UBL XML, ICV/PIH, dispatch, ZATCA settings (removed in R1.4) |
| Hostinger Business shared hosting with MariaDB | Docker or containers in production, Redis, WebSockets, background workers |

The existing data is **demo only**. The database may be reset, after a backup.

---

## 2. Mandatory Workflow (owner's rule, applies to every code change)

1. **Review** the requirement against the current architecture and code.
2. **List the impact**: files, functions, routes and tables affected.
3. **Present a clear summary** of the proposed changes, risks and test plan.
4. **Wait for explicit approval.** Approving one task does not approve the next one.
5. **Implement** on a feature branch, in small reviewable steps.
6. **Verify with tests** and report the real results, failures included.
7. **Write a short report**: what was done and what remains. Each roadmap phase ends with `docs/reports/RX-report.md`.

Never run destructive DB migrations, delete features, rewrite git history, force-push or commit without explicit approval.

---

## 3. Technology Stack

Kysely (D3) is in use since R2.3; TanStack Query (D4) and React Router were approved by the owner on 2026-11-30 (R4), TanStack Query in use since R4.1. The code stays in `src/` (owner, 2026-11-30: no move to `web/`).

| Layer | Current | Target (see ARCHITECTURE) |
|---|---|---|
| Language | TypeScript ^7 with `"strict": true` set explicitly (R1.11); 0 errors | Keep 0 errors |
| Frontend | React 19, Vite 8, Tailwind 4, lucide-react, qrcode, TanStack Query 5 (R4.1), React Router 8 (R4.2), shared UI kit `src/ui/` (R4.4), dnd-kit (the till's arrange mode only, 2026-12-12) | + every screen on the kit and the typed dictionary (R4.6) |
| Backend | Express ^5 (R2.1): `server/src/app.ts` (`createApp`), `main.ts` (entry), every route in a module under `server/src/modules/*` (R2.4, the legacy router is gone) | + API v1 envelope (R2.5), cookie sessions (R2.6) |
| Validation | Manual `String(b.x ?? '')` checks | zod schemas in `shared/schemas` |
| Data access | Kysely 0.29 (`server/src/db/kysely.ts`) on a mysql2 pool (R3.3) in each module's `repository.ts`; table types in `server/src/db/schema.ts`; writes through `withTransaction()` (`server/src/db/transaction.ts`, one connection per transaction, deadlock victims retried). Schema by migrations (`server/src/db/migrations/`), start-up checks in `server/src/db/startup.ts` | — |
| Database | **MySQL / MariaDB** since R3.3 (SQLite and `better-sqlite3` removed): the owner's MySQL locally, Hostinger's MariaDB 12.3.3 in production; SQL common to both engines (owner 2026-11-28) | — |
| Auth | The UI is on the httpOnly session cookie set at sign-in (R4.3): it asks `/api/auth/me` on load, never holds the token, and sends `X-CSRF-Token` on writes. The server still accepts Bearer for scripts and tests (owner's option a, 2026-11-30) | Bearer off on the server too (R8 hardening) |
| Logging | pino JSON on stdout, one line per API request with `X-Request-Id`, credentials redacted (R2.1) | + optional Sentry |
| Tests | Vitest: API tests with Supertest (`tests/api`, a MySQL / MariaDB database per file, R3.3) and UI tests with Testing Library + jsdom (`tests/ui/*.test.tsx`); CI on Node 22/24 × MySQL 8.4 / MariaDB 12.3.3 | + Playwright E2E |
| Package manager | npm + `package-lock.json`, package `mizan-pos`, `engines.node >= 22`. Build tools (vite and its plugins) stay in `dependencies` because Hostinger builds on the server; CI runs `npm audit --omit=dev --audit-level=high` (R1.11) | — |

---

## 4. Commands (current)

```bash
npm install          # node_modules is not committed
npm run dev          # tsx server/src/main.ts — Express + Vite middleware on http://localhost:3000
npm run build        # vite build + scripts/build-server.mjs: server/src/main.ts bundled into server.js (Hostinger's entry file), stamped with its commit and build time
npm start            # node server.js (production mode, serves dist/)
npm run lint         # oxlint (typescript-eslint does not support TS 7 yet)
npm run typecheck    # tsc --noEmit
npm test             # Vitest: tests/api (Node, needs a MySQL server: DB_* variables) + tests/ui (jsdom, opted in per file)
npm run admin:create # create an admin from the command line
npm run db:migrate   # apply the pending schema migrations to the DB_* database (R3.3; safe to repeat)
npm run seed:dev     # load demo data into an EMPTY development DB (refuses in production)
npm run api:docs     # write docs/api/openapi.json + README.md from server/src/openapi (after changing a v1 route)
npm run check:css    # after a build: fail if dist/ CSS uses what the SUNMI till's old Chrome cannot show (CI runs it)
```

Production always starts empty (R1.7): no demo products, customers or invoices, only the 4 default roles and a neutral settings row.

---

## 5. Current Architecture (AS-IS)

Do not assume that the target structure exists yet.

- `server/src/` (R2.1): `main.ts` validates the environment (`config/env.ts`, zod; production refuses to start without `SETUP_TOKEN`), then serves Vite (dev) or `dist/` (production, `server/src/ui.ts`: a missing file under `/assets` is a 404, never `index.html`, so a stale page sees the file is gone). `app.ts` builds the app: request id, request log, helmet, JSON body, the routes, and the central error handler (`AppError` from `shared/errors.ts` keeps its status and code; anything else is logged and answered 500 `INTERNAL` with the request id).
- `server/src/modules/inventory/` (R2.4a, the first module and the pattern for the others):
  - `routes.ts`: products, stock movements, categories, CSV import. Mounted before the legacy router; each route calls `requireAuth()` + `requirePermission()` from `server/src/middleware/auth.ts`.
  - `service.ts` and `import.ts`: the rules. Writes go through `withTransaction`.
  - `repository.ts`: Kysely, the only place with SQL.
  - Validation: the zod rules in `shared/schemas/` (`common.ts`, `inventory.ts`, `product-import.ts`), whose failures carry `{ field, reason }` codes.
  - `shared/csv.ts`: reads and writes CSV.
- Product kinds (owner, 2026-12-01, migration 006, `products.kind`): `stocked` (sold, holds stock, as every product before), `dish` (sold, holds no stock: made to order) and `raw` (bought and counted, never sold; its sell price may be 0). Use `isSellable()` and `holdsStock()` from `shared/constants.ts`, never compare the kind by hand for these rules. A dish sells without a stock check or a movement (the sales module skips `issueStock`; R5 will take its recipe's ingredients there), and is never bought, adjusted or given an opening stock (`PRODUCT_NOT_STOCKED`, reason `NOT_STOCKED`); a raw material is refused at checkout (`PRODUCT_NOT_SELLABLE`) and never shown by the till (nor a category holding only raw materials) or the manual sale form; the purchase form lists only what holds stock; stock reports and the inventory summary count only what holds stock. The CSV import takes an optional last column "النوع" (طبق / مادة خام / مخزني, or the code; empty is stocked). This is not negative stock: never add an option to sell what is short.
- Units of measure (owner, 2026-12-13, stage A of the manager's inventory & production spec, decisions 1a 2a 6a; migrations 011 and 012; the plan and the later stages B–D in the memory file `mizan-pos-inventory-production`): `units` (the 9 standard ones with a fixed `code`: piece, unit, carton, box, pack, kg, g, l, ml; more added from the inventory screen's units tab, `POST /api/units`, `PUT /api/units/:id`, v1 `GET/POST /api/v1/units`, `PATCH /api/v1/units/:id`, audited `unit.create` / `unit.update`; never deleted; a rename follows on the products' `unit_ar`/`unit_en`). A unit has a dimension (count, mass, volume, package) and, unless a package, a size in its dimension's smallest unit (g = 1, kg = 1000). Each product keeps its stock in one base unit (`products.base_unit_id`, `unit_ar`/`unit_en` its display copy for the receipt); migration 011 gave every existing product the unit its text named, changing no quantity, cost or text (a standard unit by name or old spelling, found by `code`, else a package of that name). The base unit changes only while the product has no records (409 `PRODUCT_UNIT_LOCKED`; the owner's way: disable it and add it again). `product_units`: the units a product is bought in, each with a `factor` (base units in one: a carton of 36) or `weighed` (the actual weight typed on receipt: a carton of meat), at most one `is_default`; a unit of the base unit's own dimension converts by itself (kg for grams, `fixedFactor`), any other needs a factor or weighed (`FACTOR_REQUIRED`; kilograms of a product counted in pieces is the spec's incompatible case), the base unit itself is refused (`IS_BASE_UNIT`); when the base unit changes, stored factors do not carry over. The rules are `shared/units.ts` (server and forms): `resolvePurchaseUnit`, `receivedQuantity` (a purchase line in `unit_id` with `actual_qty`/`actual_unit_id` for a weighed one, converted to the base unit; problems `UNIT_NOT_ALLOWED`, `ACTUAL_QTY_REQUIRED`, `UNIT_INCOMPATIBLE`, `NOT_INTEGER`), `baseUnitCost`. Quantities take up to 3 decimals (`TOO_MANY_DECIMALS`) for a weight or a volume and stay whole for pieces and packages (purchases, opening stock, manual movements, the CSV import); sales stay in the base unit and whole (decision 6). `purchase_items.qty` and `unit_cost` stay the base quantity and the cost per base unit before VAT (every report reads them); the line also keeps `unit_id`, `unit_ar`/`unit_en`, `unit_qty`, `unit_factor` and `unit_price` as on the supplier's invoice. The cost is a weighted moving average per base unit (`averageCost` in `shared/money.ts`, decision 1a), moved by purchases only; every new stock movement keeps `stock_movements.unit_cost` (never sent to the screens: `MOVEMENT_COLUMNS`), older ones keep null. The screens: the product form's base unit and purchase units (`PurchaseUnitsEditor`), the units tab (`UnitsPanel`), a purchase line's unit, actual weight and "يضاف للمخزون" with the cost per base unit (`src/features/purchases/line-units.ts`), the purchase details' unit; `src/units.ts` for names and decimal fields.
- Disabling and deleting products (owner, 2026-12-12, option 2a): `POST /api/products/:id/deactivate|activate` (the screen; the lists back) and `POST /api/v1/products/:id/deactivate|activate` (`inventory.manage`, audited `product.deactivate` / `product.activate` with the stock held). A disabled product leaves the till, the sale and purchase forms and the stock reports; its documents keep it; `GET /api/v1/products?active=0` lists them (the inventory screen's "المعطّلة" filter, where it is enabled again; a deleted category is made again by name). `DELETE` deletes for good only a product with no sale, purchase or stock movement (an opening stock is one: `repo.products.hasRecords`, the RESTRICT foreign keys as a backstop), audited `product.delete`; otherwise 409 `PRODUCT_HAS_RECORDS`, and the screen says to disable it. Before 2026-12-12 `DELETE` only hid a product, and nothing brought it back.
- Product pictures (owner, 2026-12-12, option 3b; migration 007): the bytes in `product_images` (one row per product, `ON DELETE CASCADE`: a product deleted for good takes its picture), never on disk and never in a product list; `products.image_updated_at` says there is one and versions its link. `PUT`/`DELETE /api/v1/products/:id/image` (`inventory.manage`, audited as `product.update` with `{ image: 'updated', bytes }` or `{ image: 'removed' }`, never the image) take a PNG/JPEG/WebP data URL of at most `PRODUCT_IMAGE_MAX_BYTES` = 200 KB, its bytes checked by `parseImage` (`server/src/shared/images.ts`, shared with the logo); `GET /api/v1/products/:id/image?v=<image_updated_at>` (whoever sees products, the till included) answers it with `Cache-Control: private, max-age=31536000, immutable`. In the browser (`src/images.ts`): `prepareProductImage` crops the middle square, shrinks it to 320 px and encodes JPEG near 30 KB; `productImageUrl` builds the link. The product form chooses or removes it (`ProductImagePicker`) and sends it after the product's own save (`createProduct` / `updateProduct` take it as an optional last argument; a refused picture leaves the product saved and says why). Shown on the till card beside the name (option b, the card keeps its size; without one, the coloured tile) and as a thumbnail in the inventory list, `loading="lazy"`.
- The till's order of the products (owner, 2026-12-12, options 1a 2a 3a 4a; migration 010): `products.sort_order` (INT, 1 first, ties by id; every existing product took its id, a new one goes last through `repo.products.insert`). The till sorts with `byTillOrder` (`src/till-order.ts`). Its arrange mode (`src/components/TillArrange.tsx`, loaded through `lazyScreen` only when opened, the only user of dnd-kit) drags the product cards and the category tabs (press and hold on touch, Space on the keyboard; a tap adds nothing to the cart) and saves for every device: `POST /api/products/order` (the list back) and `PUT /api/v1/products/order` take every active product once (`parseProductOrder`; a list that no longer matches the active products is 409 `PRODUCT_ORDER_STALE`), audited `product.reorder`; the tabs go through the categories' order route. Only `inventory.manage` sees the button. Inside a category its products move among themselves (`mergeOrder`), and raw materials and categories the till does not show keep their places. The server's product lists stay oldest first.
- `server/src/modules/auth/` (R2.4b): first-run setup, sign-in, `me`, sign-out (same paths and responses as before). It owns sessions (`repository.ts`: 12 h after the last use and 7 days after sign-in at most, R2.6; only the SHA-256 of the token is stored), password hashing (`passwords.ts`: async scrypt, `salt:hash`; hash before `withTransaction`, never inside) and the per-email lockout (`lockout.ts`). `requireAuth()` reads sessions through it; the legacy users routes and `scripts/create-admin.ts` call its `hashPassword`, `revokeAllSessionsForUser`, `clearLoginFailures` and `resolveAuthUserById`. Input rules: `shared/schemas/auth.ts` (also for the users module). A 429 is thrown as `TooManyRequestsError` (the error handler sets `Retry-After`).
- Cookie sessions (R2.6; the UI uses them since R4.3, and the server still accepts Bearer for scripts and tests):
  - Sign-in and first-run setup (both paths) also set `mizan_session` (httpOnly) and `mizan_csrf` (readable); in production `__Host-mizan_session` / `__Host-mizan_csrf` with Secure (`server/src/modules/auth/cookies.ts`). Sign-out clears them. The body still carries the token.
  - `requireAuth()` takes the `Authorization` header when there is one (no fallback to the cookie), else the cookie. A cookie write needs `X-CSRF-Token` = the csrf cookie (an HMAC of the session token, nothing stored), else 403 `CSRF_FAILED` (`reason: TOKEN`). Each use slides the session, writing at most once every 15 minutes.
  - `requireSameOrigin()` (`server/src/middleware/csrf.ts`) refuses every `/api` write the browser does not mark `Sec-Fetch-Site: same-origin` (or `none`); `same-site` is refused too. Older browsers: `Origin` against the request host. No header at all (scripts, curl) passes. 403 `CSRF_FAILED` (`reason: ORIGIN`), logged with what was compared.
  - Every `/api` answer has `Cache-Control: no-store` (`noStore()` in `server/src/middleware/request.ts`).
- `server/src/modules/users/` (R2.4b): users and roles (`/api/users`, `/api/roles`, all `users.manage`). Rules in `shared/schemas/users.ts`; the phone rule (`phoneField` in `shared/schemas/common.ts`, 9 to 10 digits) is the customers/suppliers one. Checks that the password hashing could invalidate (duplicate email, last user administrator) run again inside the transaction. Deleting a user (R3.4, owner's option 1a): a hard delete only for an account with no records; anyone who created, voided or changed something gets 409 `USER_HAS_RECORDS` and is deactivated instead (the foreign keys RESTRICT as a backstop). `/api/bootstrap` and `scripts/create-admin.ts` read users and roles through it.
- `server/src/modules/settings/` (R2.4b): `PUT /api/settings` (`settings.manage`); rules in `shared/schemas/settings.ts` (length limits, the input formats below, choices refused with `INVALID_CHOICE`, public link normalised). It reads named columns, never `SELECT *`. What the receipt shows (owner, 2026-12-12, option 3; migration 008): `print_vat_number`, `print_cr_number`, `print_address`, `print_name_en`, `print_cashier` (TINYINT 0/1, all on by default; the settings' "ما يظهر في الإيصال", with a note under the VAT number that it and the QR are required on a simplified tax invoice of a VAT-registered business, to check with the accountant) apply to the thermal receipt, the A4 invoice, the preview and every reprint, and to the public page on the server (the cashier is never there; the logo needs no switch: removed, it is gone). `public_link_enabled` (option 4a): off, no QR is printed, the copy and open link buttons go (receipt, ledger, invoice details), and the public page answers 404 `PUBLIC_LINK_DISABLED` even for receipts printed before; on again, the old links work. The restaurant logo (owner, 2026-11-30) is in the database (`organization_settings.logo`, migration 005; never on disk, which every deploy wipes): `PUT`/`DELETE /api/v1/settings/logo` (`settings.manage`, a PNG/JPEG/WebP data URL of at most 200 KB, its bytes checked), served by the public `GET /api/public/logo?v=<logo_updated_at>` with a one-year cache; the settings carry only `logo_updated_at`, so the image never rides along with a sale. The receipt (`src/logo.ts`) loads it once as data for printing. Invoices read for the screens carry `cashier_name` (their creator's current name), printed on the receipt, not on the public page. `/api/bootstrap` uses it; Modules turn a failed parse into a 400 with `valueOrThrow` (`server/src/shared/validation.ts`).
- `server/src/modules/customers/` and `server/src/modules/suppliers/` (R2.4b): `POST/PUT /api/customers` (`customers.manage`) and `POST/PUT /api/suppliers` (`purchases.manage`); shared rules in `shared/schemas/parties.ts` (the R1.10 rules and the input formats below; a VAT number may repeat, owner's decision). Neither is ever deleted. The checkout still reads a customer inline until the sales module moves.
- Input formats (owner, 2026-12-06, options 1a 2a 3a): one rule for the server and the forms, `formatReason` in `shared/validation.ts` (refused with `VALIDATION_FAILED` and a reason such as `ARABIC_REQUIRED`, `ARABIC_NOT_ALLOWED`, `INVALID_PHONE`, `INVALID_CR`, `INVALID_SKU`). Arabic names (products, units, categories, customers, suppliers, roles, the restaurant) contain Arabic letters, an English word inside allowed; English names and descriptions have no Arabic (left empty they still take the Arabic name); a phone is 9 to 10 digits; CR 10 digits, building number 4, postal code 5; an email is a full address (sign-in unchanged); a SKU has no spaces and no Arabic. Arabic digits are stored as Latin ones. **A stored value sent back unchanged is not judged** (the schemas are built per call with the stored record: `inFormat(field, kind, kept)` / `formatProblem` in `shared/schemas/common.ts`), so records saved before the rules stay editable; only a new or changed value must suit. Free text (addresses, notes, a full name, a voucher's party) has no language rule. The forms check the same before saving (`src/ui/formats.ts`: `formatErrors` + `fieldsOf`, Arabic in an English field and a wrong SKU shown at once, the rest once a save was tried; `typedValue` keeps only the digits of a digit field; `englishName` shows an English name the server copied from the Arabic one as empty; `numberKeys` stops e, + and - in number fields, `MoneyInput` by default). A new field of one of these kinds goes through them on both sides.
- `server/src/modules/purchases/` (R2.4b): `POST /api/purchases` and `POST /api/purchases/:id/pay` (`purchases.manage`); rules in `shared/schemas/purchases.ts` (quantities up to 3 decimals, whole unless the unit is a weight or a volume (2026-12-13, see units above), VAT 15 or 0, status of a partial payment from the amount). One transaction per purchase: the number from `nextDocumentNumber(trx, ...)` in `server/src/db/sequences.ts` (the modules' version of `src/server/sequences.ts`, same table), the lines, and the stock through `receiveStock()` of the inventory module, which re-reads the balance per line. Never write stock or movements outside the inventory module. Prices as the supplier's invoice shows them (owner, 2026-12-12, option 1b): `prices_include_vat` (the form's switch "الأسعار شاملة الضريبة", on by default; the API's default is false, as before) takes each line's VAT out (`purchaseLineAmounts`), and the stored `unit_cost`, which becomes the product's cost, is the price before VAT (`netUnitCost`, 6 decimals). Voiding a purchase invoice (owner, 2026-12-12, option 2a; migration 009): `POST /api/purchases/:id/void` (the lists back) and `POST /api/v1/purchases/:id/void` (`purchases.manage`, a reason of 3 to 300 characters as for vouchers, audited `purchase.void`), the whole invoice only, never deleted: `purchases.status` = `void` with `void_reason`, `voided_at`, `voided_by` (RESTRICT; the screen shows who by `voided_by_name`). Its quantities leave stock through `returnStockToSupplier()` of the inventory module as `purchase_void` movements (not a write-off), refused with `INSUFFICIENT_STOCK` (naming the product's `sku`) when stock no longer holds them; its share leaves the product's moving average (`costWithout`: the value held less the voided quantity at its cost, over what is left; the cost stays when nothing, or no value, would be left), audited as `costs_restored` (owner, 2026-12-13; before, the cost went back to the latest remaining purchase). A void purchase counts in no report, statement, total or payable (every purchases query in `reports/repository.ts` keeps `status = 'active'`; the purchases screen's figures too), what was paid on it counts as refunded, and it takes no payment (409 `PURCHASE_VOID`, also for a second void).
- `server/src/modules/vouchers/` (R2.4b): `POST /api/vouchers`, `POST /api/vouchers/:id/void`, and `DELETE` answering 405 (vouchers are only voided), all `vouchers.manage`; rules in `shared/schemas/vouchers.ts` (no invalid or future dates; no date means today in Riyadh).
- `server/src/modules/sales/` (R2.4b): checkout `POST /api/invoices` (`pos.access`), credit note `POST /api/invoices/:id/credit-note` (`sales.return`), held carts `POST/DELETE /api/carts/hold` (`pos.hold`). Rules in `shared/schemas/sales.ts` (a split payment needs a cash part above 0 and below the total); totals with `lineAmounts` + `discountedTotals` (`shared/money.ts`). Stock through `issueStock()` of the inventory module; the cart's products are locked first, in id order (`lockProducts`, R3.3). Each invoice stores its Riyadh `business_date` and each line its `unit_cost` at the moment of sale (never in a response); a credit note is dated the day it is issued and copies the original costs (owner, R3.3). A line or a document above 10,000,000 is refused with `AMOUNT_TOO_LARGE` (`INPUT_LIMITS.maxDocumentAmount`, owner, R3.3). After a sale is committed, the route still answers 201 if loading the response lists fails (logged). The ledger finds any document (owner, 2026-12-05): `GET /api/v1/invoices` takes `q` (a part of the number, the customer's name or VAT number, or the public id; a whole number such as INV-2026-00042 goes on its unique index), `from`/`to` (business days; the page then goes by business day, on its index), `type` and `payment` (`shared/schemas/invoice-list.ts`), gives each sale its `returned_by`, and counts only when the page is full. The sales screen's ledger pages and searches through it (`useLedger` in `src/features/sales/`, the search sent once the typing stops). Its CSV file (R6.4, owner 2026-12-06) is every document the filters keep, from `GET /api/v1/invoices/export` (`reports.view` only: the cashier reads the ledger a page at a time but takes no file of it), oldest first, at most `INVOICE_EXPORT_LIMIT` = 50,000 with `row_count` (the screen says when the file was cut), headers only; the browser writes it in the user's language (`ledgerCsv`, 14 columns), while the screen's figures, analytics and customers stay on the workspace's latest 100. The owner declined payment-proof features (cash tendered, change, mada reference, shift closing): do not add them.
- `server/src/modules/public-invoice/` (R2.4b): `GET /api/public/invoices/:uuid` without a session (rate limited, `noindex`), reading an allowlist only (no internal ids, no customer VAT number). It follows the settings' receipt switches (2026-12-12): a hidden line comes back empty, and with the public link off every invoice answers 404 `PUBLIC_LINK_DISABLED` (the page says the link is not available). The restaurant's details are the copy taken when the invoice was issued (`seller_*` columns, R3.4); only the link's base address is today's.
- `server/src/modules/reports/` (R6.1, first step, owner 2026-12-01): reports computed by the database over every document of a period, never over the lists the screens load (the workspace loads the latest `WORKSPACE_LIST_LIMIT` = 100 invoices and purchases, `shared/constants.ts`). `GET /api/v1/reports/sales-summary?from=&to=` (`reports.view`; Riyadh business days, default today, at most 366 days, `shared/schemas/reports.ts`): sales, returns (on the day issued), after returns, cash/card (a split counts in both), profit from each line's `unit_cost` (only with `canViewCost`), purchases with input VAT and unpaid, active vouchers, VAT due, the 10 best sellers, each day, and each Riyadh hour (`hours`: sales invoices only, no credit notes; owner 2026-12-06). SQL sums in `repository.ts`, rounding once in `service.ts`. The UI shows it on the dashboard (owner, 2026-12-06; `src/features/dashboard/`, through `settingsActions.loadSalesSummary`), the first screen after sign-in for `reports.view` (the cashier stays on the till): KPI tiles each compared with the previous period (`previousOf` in `figures.ts`: yesterday, the same days of last week or month, the same length before), the last 30 days' net sales, sales by hour, cash against card, the best sellers, then the summary's statements; the charts are plain HTML (`charts.tsx`, no chart library, CSS for Chrome 87), each with a table view; the reports screen no longer shows the summary; the reports still computed in the browser (`ReportsCenterView`) carry a notice once the screens hold 100 invoices or purchases. Every new report goes here, with hand-calculated tests (`tests/api/sales-summary.test.ts` is the model). The reports screen's sales and returns reports (R6.1b, owner 2026-12-05; 9 of 25) are `GET /api/v1/reports/<name>` (`sales-reports.ts`: daily-sales, payment-methods, top-items, credit-notes, returned-items, customers, customer-profit, gross-profit, slow-movers; types in `shared/types.ts`): `from`/`to` optional (none: every document, the screen's "all periods"; `parseReportPeriod`), signed figures (a credit note against sales, on the day issued), cost from each line's `unit_cost` (it was today's cost price), null without `canViewCost` (today `reports.view` itself grants it, D11). Totals always over the whole period; rows at most `REPORT_ROW_LIMIT` = 5,000 with `row_count` (owner's option a), and the screen says so. The purchases, suppliers and vouchers reports followed (R6.1c, owner 2026-12-05; 6 more, `purchase-reports.ts`: purchases, purchases-by-supplier, supplier-payables, vouchers, operating-expenses, revenues-expenses): a purchase counts on the Riyadh day received, a voucher on its date, a void voucher is listed but counts nowhere; supplier payables are what is left on the period's purchases (as before; the accountant reviews it in R6.2); revenues and expenses list a credit note as negative revenue, so the lines add up to the totals (owner's option a). Shared helpers in `period.ts`; types `PurchaseReports` and `ServerReports` in `shared/types.ts`. The screen builds all 15 into its usual tables in `src/features/reports/` (`server-reports.ts` loads them through `settingsActions.loadReport` with TanStack Query, `sales-report-tables.ts` and `purchase-report-tables.ts` the tables, words in `sales-reports-messages.ts` and `purchase-reports-messages.ts`, shapes in `dataset.ts`); adding or voiding a voucher there asks the reports and the sales summary again. The stock movement reports followed (R6.1d, owner 2026-12-05; `movement-reports.ts`: stock-movements with an optional `product_id` (`parseReportQuery`), wastage): a movement counts on its Riyadh day (`created_at` between the days' UTC bounds), a write-off is an adjustment that took stock out, valued at the product's cost price today (movements kept no cost before migration 012; new ones keep `unit_cost` since 2026-12-13, for the waste report of stage C); recording a write-off from the screen asks the reports again (`movement-report-tables.ts`, its words inside). The financial statements followed (R6.1e, owner 2026-12-05; `financial-reports.ts`: trial-balance, financial-position, net-profit, cash-drawer, balance-sheet), with the rules they always had, written out for the accountant in `docs/ACCOUNTING_RULES.md` (suppliers paid from the bank, cash and bank from the period's movements only, stock valued today, equity the balancing figure; reviewed in R6.2, nothing changes before). The cost of sales is each line's cost when sold; the balance sheet covers every document to date (it shows no period); the cash drawer's running balance is a window sum in SQL. The statements that show costs (position, net profit, balance sheet) answer 403 without `canViewCost`. Only the 3 stock-state reports are still computed in `ReportsCenterView`, from the products the workspace holds (all of them); the screen takes no invoices, purchases, vouchers, customers, suppliers or movements any more, and the "latest 100" notice is gone. The screen opens on this month (owner, 2026-12-05; "all periods" is one click). Measured over a million invoices and 2 million lines: a month under 0.5 s; "all periods" up to about 14 s for the reports that read every line (customer profit, top items, gross profit), under Hostinger's 120 s.
- `server/src/modules/backups/` (R8.6, owner 2026-12-06, option b: a button, no automatic copy, no setup): `POST /api/v1/backups` (`settings.manage`, rate limited 5 per 10 minutes, one at a time or 409 `BACKUP_IN_PROGRESS`) answers the whole database as a gzipped SQL file (`dump.ts`: its own connection on `appDatabase` with a consistent snapshot, no lock, so sales go on; values read as the server's text so decimals and dates stay exact; binary columns as `X'..'`; generated columns skipped; an unknown column type throws; `TABLES_WITHOUT_ROWS`: sessions, sign-in failures and idempotency keys keep only their structure). Each download is the audit action `backup.download` (file, tables, rows, bytes); `GET /api/v1/backups/status` reads the latest from the audit log (no table, no migration). The settings tab shows it (`src/features/settings/BackupSettings.tsx`), red with no backup or after `BACKUP_REMINDER_DAYS` = 7 Riyadh days. Screens save a file through `WorkspaceApi.file` (`ApiClient.file`) and `saveFile` (`src/download.ts`). `tests/api/backups.test.ts` restores a backup into a second database and compares every table byte for byte. Restore steps for the owner (phpMyAdmin), sizes and the drill: [docs/BACKUP_RESTORE.md](docs/BACKUP_RESTORE.md). Measured 2026-12-06 on a million invoices: 32.5 s, 25 MB, under the 120 s request limit; revisit near that size.
- `server/src/modules/audit/` (R3.4): the audit trail. Every write service takes an `Actor` (`actorOf(res)` in `server/src/middleware/auth.ts`: the user and the request id), sets `created_by` on invoices, purchases, vouchers and stock movements, and calls `recordAudit(trx, actor, { action, entityId, entityRef, details })` **inside its own transaction**, once per change; updates log only the fields that changed (`changesBetween`), and nothing when nothing changed. Actions are `AUDIT_ACTIONS` in `shared/constants.ts`; never log passwords, hashes or tokens. Held carts and sign-ins are not logged. `GET /api/v1/audit-logs` (permission `audit.view`, filters in `shared/schemas/audit.ts`) is the only way to read it; nothing updates or deletes a row. `tests/api/audit-routes.test.ts` replays every documented v1 write route and fails until a new one is given its expected action. Invoices and credit notes copy the restaurant from the settings when issued (`currentSeller`), and the receipt prints that copy.
- `server/src/modules/workspace/` (R2.4b): `GET /api/bootstrap`, the lists of all modules filtered by the user's read permissions (`scopeForUser`). R2.5 replaces it with one read endpoint per resource.
- After the modules, `createApp()` keeps an `/api` gate (`requireAuth`): an unknown API path answers 401 without a session and 404 with one. The legacy router (`server/src/legacy/routes.ts`) was deleted at the end of R2.4.
- The database (R3.3): `server/src/db/kysely.ts` opens the pool from the `DB_*` variables (refusing any database not named `mizan_test_*` under `NODE_ENV=test`); `startup.ts` (`prepareDatabase`) refuses to start on a schema with pending migrations and keeps the admin role's permission list complete; `timestamps.ts` keeps time stamps as the ISO strings the API always returned (converted only for the DATETIME columns it lists); `errors.ts` names the MySQL errors the code reacts to (duplicate key → 409 `CONFLICT`, lock timeout or deadlock → 503 `SERVER_BUSY`). Demo data: `server/src/db/seeds/demo.ts`, loaded only by `npm run seed:dev` and the tests (R1.7). `src/server/db.ts`, `sequences.ts` and `demo-data.ts` were deleted in R3.3.
- ZATCA was removed in R1.4 (`zatca.ts`, the ZATCA screen, routes, permission and DB columns); the MySQL schema never had its columns.
- `src/App.tsx` (about 490 lines since R4.6e) is the shell: the session, the navigation (`allowedSections` in `src/routes.ts`, the same permissions as the links), the screen the link opens, the receipt window and the message line. The workspace (`/api/bootstrap`) is a TanStack Query query per user (R4.1) in `useWorkspace` (`src/app/workspace.ts`), which gives the saves one `WorkspaceApi`: `call` (through the API client; a failure is said in the user's language and the save gets null; a 401 ends the session), `merge` (puts the lists an answer carries into the query; a list left out is kept) and `notify`. Each screen's saves live with it in `src/features/<screen>/actions.ts` (`salesActions` for the till and the sales screen, `inventoryActions`, `purchasesActions`, `usersActions`, `settingsActions`; moved unchanged from App.tsx in R4.6e): a new save goes there, not in App, and gets its case in `tests/ui/app-actions.test.tsx`, which locks every save's request, answer, message and list update. The till's sell-only mode is `useTillFullscreen` (`src/app/`). The screen comes from the link (R4.2): `src/routes.ts` lists `/dashboard` (first, `reports.view`: the admin, branch manager and accountant land there; owner 2026-12-06), `/pos`, `/sales`, `/inventory`, `/purchases`, `/reports`, `/settings`, `/users`, `/audit` with the permission each needs; a link the user may not open, or an unknown one, is replaced by their first screen; `/i/:uuid` stays the public invoice page. The dashboard, sales, inventory, purchases and reports & settings screens are loaded when first opened, through `lazyScreen` (`src/stale-build.ts`), never a bare `React.lazy`: every deploy deletes the previous build, so a page left open across one cannot load a screen file; `lazyScreen` reloads the page once (at most once a minute) into the new build, and the error message's "try again" reloads too (2026-11-30, the owner hit it on /sales). A new screen gets its line in `src/routes.ts`.
- `src/api/client.ts` (R4.1): every request of the screens goes through `createApiClient`: the session (the cookie, sent same-origin; `X-CSRF-Token` from the readable `mizan_csrf` / `__Host-mizan_csrf` cookie on every write, R4.3), JSON, both error shapes flattened into `ApiError` (`errorMessage` words it in the user's language), a 401 ends the session, a network failure is code `NETWORK`. Do not call `fetch` from screens. `tests/ui/app-flow.test.tsx` runs the whole app against a fake server (sign-in, load, sale, refused sale, settings, session end): keep it green through R4.
- `src/components/*View.tsx`: god components (the sales, inventory, purchases, users and reports & settings screens moved to `src/features/` in R4.6; `ReportsCenterView` stays here until R6; the sales figures are pure functions in `src/features/sales/figures.ts`). `ReportsCenterView` (1,508 lines since R6.1e) is the reports menu and table; 22 of its 25 reports come from the server (R6.1b–e), the 3 stock-state ones are computed from the products.
- Shared between client and server (R2.2): `shared/` holds `types.ts`, `permissions.ts`, `validation.ts`, `money.ts` (`roundMoney`, `vatOf`, `lineAmounts`, `sumMoney`, `splitVatInclusive`) and `constants.ts`. Every stored or displayed total is computed with `roundMoney` (half away from zero, float-safe); `Number(x.toFixed(2))` is no longer used for amounts. The UI imports them without the `.ts` extension, the server with it.
- Data flow:
  1. login
  2. the token is kept in memory
  3. `GET /api/bootstrap` returns every list the role may read (scoped since R1.3)
  4. every mutation returns full replacement lists
  5. `setData` merges them

**Known critical issues** (fix before any production use; see docs):
- open registration (fixed in R1.2, deployed; first-run setup needs `SETUP_TOKEN` in production)
- read permissions and secrets in responses (fixed in R1.3 on branch `r1/read-permissions`): all workspace responses go through `scopeForUser` (`src/server/visibility.ts`), using the rules in `src/permissions.ts`
- reports computed from `LIMIT 100` data (fixed in R6.1b–e, 2026-12-05: every report reads every document on the server)
- SQLite was wiped on every Hostinger deploy (fixed in R3.3: MySQL / MariaDB, deployed together with R3.5)
- a failed checkout clears the cart (fixed in R1.6 on branch `r1/ui-safety`): every save goes through `WorkspaceApi.call` (`src/app/workspace.ts`, R4.6e) and returns `boolean` (or the new id, 0 on failure); screens clear carts, forms and modals only after success
- UI buttons follow permissions (R1.6): screens receive `currentUser` and use `hasPermission` with the same key as the route. This only avoids dead ends; the server's `requirePermission` is the real check
- Product categories (R1.11c) live in the `categories` table; `products.category_id` points to it and `category_ar`/`category_en` are a display copy kept in sync on rename (kept by the R3 schema, owner's option a; revisit in R5). A category with active products cannot be deleted. Never write category text without going through `resolveCategory` / `categories.findOrCreate` (inventory module).

---

## 6. Project Structure (TARGET)

```
server/src/{app.ts, main.ts, config/, db/{migrations,seeds}, shared/, modules/<domain>/}
  module = routes.ts · service.ts · repository.ts; input rules in shared/schemas/<domain>.ts, tests in tests/api
  (owner, 2026-11-28: no controller.ts or schemas.ts per module)
server/scripts/            # cron jobs: cleanup, backup export
web/{app/, api/, features/<feature>/{pages,components,hooks,api.ts}, ui/, i18n/, lib/}
shared/{types.ts, permissions.ts, money.ts, constants.ts, schemas/}
e2e/                       # Playwright
docs/                      # analysis, architecture, roadmap, phase reports
```

- Domains: auth, users, roles, settings, customers, suppliers, menu, inventory, recipes, purchases, sales, vouchers, reports, receipts, public-invoice.
- Import rules: `web` must not import `server`, and vice versa. Both may import `shared`. There is one npm package and no monorepo tooling.

---

## 7. Hosting Constraints (Hostinger Business)

These facts come from Hostinger's support pages. Design around them:

- **The app folder `hbuilds/` is overwritten on every deploy.** Never persist files on local disk: no SQLite, no uploads, no generated files.
- The database is **MariaDB 12.3.3** (`SELECT VERSION()` in phpMyAdmin, 2026-11-28). Write SQL common to MySQL and MariaDB. Avoid `INSERT … RETURNING` and other dialect-specific features, and quote `last_value` (reserved in MySQL 8+) in hand-written SQL.
- **No inbound WebSockets, no background workers, no endless timers, no custom ports, no Docker, no Redis.**
- Each request is cut off after **120 s**. Keep every request short and do reporting work in SQL.
- Periodic work runs as **hPanel cron jobs**: small `node` scripts, UTC schedule, at most 30 minutes each.
- GitHub auto-deploy from **`main`** (confirmed from the build log on 2026-11-24): **every push to `main` is a production deploy**.
  - Hostinger runs Node 22, `npm install` (npm 10, devDependencies included), then `npm run build`. Entry file: `server.js`. Application type: Express.
  - If `npm install` fails, Hostinger retries with `--legacy-peer-deps`.
  - Env vars are managed in hPanel (`SETUP_TOKEN` is set). There is no `.env` file. Optional: `TRUST_PROXY` (R1.9; unset = one proxy hop in production).
  - Database (R3.1): `DB_HOST`, `DB_PORT` (default 3306), `DB_NAME`, `DB_USER`, `DB_PASSWORD`. All of host/name/user or none. **Required in production since R3.3**: set them in hPanel before deploying R3, or the site refuses to start.
- Resources: 2 CPU, 3 GB RAM, NPROC 120. A single Node process serves both the SPA and the API (same origin).
- Rate limits (R1.9, `src/server/security.ts`) live in process memory, which works because there is one process. The per-email sign-in lockout is in the DB (`login_attempts`, `server/src/modules/auth/lockout.ts`).
- Verified live on 2026-11-24: with `TRUST_PROXY=1` (the production default) the rate limiter sees the real client IP (IPv4, or the IPv6 /56) and ignores a spoofed `X-Forwarded-For`. Hostinger's CDN (`Server: hcdn`) adds its own `content-security-policy: upgrade-insecure-requests` header next to the app's CSP.
- Still to verify during R8.1: whether SSH is available, the localhost MariaDB connection, and whether `mysqldump` works in cron.

---

## 8. Coding Standards

- TypeScript everywhere, in strict mode (the TS 7 default). `npm run typecheck` must stay at 0 errors. Avoid `as` casts: parse with zod instead. Never use `any` in new code.
- **Business logic lives on the server only**: prices, VAT, discounts, stock, costing, document numbers, reports. The UI may show estimates, but the server is authoritative.
- Money:
  - use the helpers in `shared/money.ts` (one rounding rule: half-up to 2 decimals);
  - never sum floats for stored amounts;
  - store money as DECIMAL.
  - **A product's sell price includes VAT** (D5, applied 2026-11-30 at the owner's request): what is entered is what the customer pays. A sale line is `saleLineAmounts` (total = price × qty, VAT = total × rate / (100 + rate), net = the rest) and an invoice `saleTotals`: the discount comes off what the customer pays and the VAT shrinks in proportion. `invoice_items.unit_price` is that VAT-inclusive price, so the receipt reads price × qty = line total; invoices issued before 2026-11-30 keep their VAT-exclusive figures. The till and the manual sale form compute their estimates with the same two helpers. Costs stay VAT-exclusive. A purchase is entered with or without VAT (owner, 2026-12-12): `purchaseLineAmounts` (`saleLineAmounts` when `prices_include_vat`, else `lineAmounts`); the cost stored is always before VAT (`netUnitCost`).
- Time: store UTC. Compute the **business date in Asia/Riyadh (UTC+3)** with the helpers in `shared/dates.ts` (`riyadhToday`, `riyadhDate`, `riyadhYear`, `isValidIsoDate`). Never use `toISOString().slice(0,10)` as "today".
- No magic strings for domain values. Use the constants in `shared/constants.ts` (`DOCUMENT_TYPES`, `INVOICE_KINDS`, `PAYMENT_METHODS`, `MOVEMENT_TYPES`).
- No inline `isAr ? '…' : '…'` in new or migrated code. Use the typed i18n dictionary: `translations` in `src/i18n.ts` (Arabic and English must have the same keys; a test checks), read with `useT()` from `src/i18n-context.ts` (App provides the language, R4.5); a split screen's own words are in its `src/features/<screen>/messages.ts` (see §8, R4.6).
- Show and compare dates in Riyadh time: `formatDateTime` (`src/i18n.ts`) always formats in Asia/Riyadh whatever the device's time zone, and a stored time stamp's day is `riyadhDayOf()` (`shared/dates.ts`), never `created_at.slice(0, 10)`.
- A screen that throws shows `ErrorBoundary`'s message, not a blank page (R4.5); App wraps each screen, keyed by the resolved screen. Development runs under `StrictMode`.
- Fonts are part of the site (R4.5): `@fontsource/cairo` and `@fontsource/ibm-plex-mono` imported in `src/main.tsx`, the weights the screens use (400–700, mono 400–600). The print frames (receipt, reports) still link Google's Cairo until printing is unified in R4.6, so the CSP keeps fonts.googleapis.com / fonts.gstatic.com until then.
- **The till is a SUNMI T2** (Android 7.1.1, 15.6" 1920×1080 touch screen, Chrome 99–110, owner 2026-11-28). Tailwind 4 writes CSS for Chrome 111+, so `build.cssTarget` in `vite.config.ts` makes Vite lower it (sRGB fallbacks for every colour, `min-width` breakpoints). Not lowered, so avoid or add a fallback: `translate-*`/`rotate-*`/`scale-*` utilities (Chrome 104; add a `transform` line to the `@supports not (translate: 0)` block in `src/index.css`), `:has()`, `dvh`/`svh` units, `@container`. `npm run check:css` (`scripts/css-compat.ts`) lists what is left; CI fails on it. The POS screen is laid out for it (owner, 2026-11-28): products beside a full-height cart, touch targets of 48px or more with an `active:` state, product cards with a coloured tile per category, or the product's picture beside its name when it has one (owner, 2026-12-12), in the order set in the till's arrange mode for every device (owner, 2026-12-12), and the light/dark choice remembered per device (`src/theme.ts`). Navigation is a side rail of large icon buttons (`src/components/AppNavRail.tsx`, owner 2026-11-29; a row on top below `md`), with the user, theme, language and sign-out in one account menu at its bottom so the rail fits the till's height (about 616–672px) even with the restaurant's large font setting (18px root). Older Chrome's own button style sets `align-items: flex-start`; `src/index.css` resets buttons to `normal`. The receipt prints every line in solid black and bold at its own size (owner, 2026-12-12, from a photo of a faint receipt: thermal paper prints grey thinly): the print frame's CSS in `InvoiceReceiptModal`, and `@media print` in `src/index.css` for `#printable-invoice`, because on the till (Android Chrome with RawBT) the on-screen preview is what prints; the public page (`print-full-page`) keeps its look. A split payment shows its cash and card amounts under the payment line, on screen and on paper (owner, 2026-12-12). On large screens the till is exactly the visible height and the page never scrolls (owner, 2026-11-29): the product grid and the middle of the cart scroll on their own, and the total and checkout button stay pinned at the cart's bottom. Size full-screen layouts with `h-full` (html, body and `#root` are 100%), never `100vh`, which Android Chrome can make taller than what is shown; give inner scroll areas `overscroll-contain` so a swipe never turns into pull-to-refresh mid-sale.
- Keep components under about 400 lines. Extract hooks and sub-components, and reuse the UI kit in `src/ui/` (R4.4, import from `src/ui/index.ts`) instead of copying markup:
  - Every pop-up window is `<Modal onClose={...} className={overlay}>` (default overlay `MODAL_OVERLAY`): it is the dialog for screen readers, named by its first heading, closed by Escape (only the top one), Tab stays inside, and the focus goes back to what opened it. It focuses the window, never its first field (no on-screen keyboard popping up on the till). Never write a `fixed inset-0` overlay by hand.
  - Ask before anything that cannot be undone with `const confirm = useConfirm(); if (!(await confirm({ title, message?, confirmLabel, tone: 'danger' }))) return;`, never `window.confirm` (the browser's window shows the site's address in English on the till). App provides `ConfirmProvider`; a screen rendered alone (tests) falls back to `window.confirm` with title and message. The words come from the dictionary; isolate a code or a typed label inside Arabic with `⁨…⁩` (it is also kept on one line).
  - `Toast` (App's message after a save), `Tabs`, `SearchInput`, `FormField` (with `FIELD_CLASS`), `MoneyInput`, `KpiStrip` + `KpiCard`, `DataTable` (with `TablePagination`, a `toolbar` and a `resetKey`): the screens move to them as they are split in R4.6.
- A split screen lives in `src/features/<screen>/` (R4.6, owner 2026-11-30; done: `users`, `inventory`, `purchases`, `sales`, `settings`): the screen component keeps the props App passes, gives its parts the language (`LanguageContext.Provider value={lang}`), and its parts stay under about 400 lines. Before splitting, write characterization tests for what it does (`tests/ui/users-screen.test.tsx` is the model) and keep them unchanged after. Its words go in its own `messages.ts` (`const en: typeof ar`, read with a hook such as `useUsersWords()`), loaded with the screen, not in `src/i18n.ts`, which keeps the words every screen shares (`useT()`); add the new dictionary to the list in `tests/ui/foundation.test.tsx`. Buttons come from the kit (`PRIMARY_BUTTON`, `SECONDARY_BUTTON`, `DANGER_BUTTON`, `ICON_BUTTON`, `MODAL_PANEL` in `src/ui/buttons.ts`). Section tabs are `Tabs` (role tab): tests find them with `getByRole('tab')`. A form's draft starts from its props (`useState(() => …)`, remounted with a `key`), never copied in by an effect.
- Errors: on the server, throw `AppError` subclasses. On the client, the API client throws `ApiError`. Components must only clear forms, carts or modals **after success**.
- Comments explain *why*, especially for financial rules. Don't leave commented-out code.

---

## 9. Naming Conventions

| Item | Convention | Example |
|---|---|---|
| DB tables / columns | `snake_case`, plural tables | `invoice_items.unit_cost` |
| Bilingual fields | `_ar` / `_en` suffix | `name_ar`, `name_en` |
| TS variables / functions | `camelCase` | `nextDocumentNumber` |
| Types / React components | `PascalCase` | `InvoiceDTO`, `ConfirmDialog` |
| Files | components `PascalCase.tsx`; others `kebab-case.ts` or `camelCase.ts`, consistent per folder | `ReceiptTemplate.tsx`, `money.ts` |
| Hooks | `useX` | `useCheckout()` |
| API paths | `/api/v1/<plural-kebab>` | `/api/v1/menu-items/:id` |
| Permission keys | `<area>.<action>` | `inventory.adjust`, `vouchers.void` |
| Error codes | `UPPER_SNAKE` | `INSUFFICIENT_STOCK` |
| Document numbers | `<PREFIX>-<YYYY>-<00000>` | `INV-2027-00042`, `CN-`, `PO-`, `RCV-`, `PAY-` |

---

## 10. Database Conventions

- InnoDB, `utf8mb4` / `utf8mb4_unicode_ci`, primary keys `BIGINT UNSIGNED AUTO_INCREMENT`.
- Column types:
  - money `DECIMAL(12,2)`
  - quantities `DECIMAL(14,3)`
  - unit cost `DECIMAL(14,6)`
  - tax rate `DECIMAL(5,2)`
  - timestamps `DATETIME(3)` in UTC
  - `business_date DATE` on financial documents
- Every relationship gets a FK. Financial records use `ON DELETE RESTRICT`.
- Index every FK and every report filter column. Constrain enumerations with `VARCHAR + CHECK`.
- **Financial documents are never hard-deleted.** Use `status='void'` (with a reason, who, when) or a reversing document (credit note).
- `created_by` on every document and stock movement. `audit_logs` gets every financial or administrative change, written in the change's transaction (R3.4, see the audit module in §5). `created_by` is NULL only on rows from before R3.4 and on demo data; the repositories' insert types require it.
- A document copies what it must not lose when master data changes: the supplier on a purchase, the customer and the seller (`seller_*`, R3.4) on an invoice.
- Document numbers come from `document_sequences`, inside the same transaction. **Never use `COUNT(*)+1`.**
- A list page that joins another table picks its page first (a derived table with its own `ORDER BY ... LIMIT`), then joins the page's rows: joined first, MySQL 8+ hash-joins the whole table before keeping the page (the latest 100 invoices took 3.9 s with a million invoices, 2 ms after, 2026-12-04; `invoices.list` in `server/src/modules/sales/repository.ts`). Check new list queries with `EXPLAIN ANALYZE`; `tests/api/invoice-list-scale.test.ts` shows how to guard one with the `Handler_read%` counters (they exist on MySQL and MariaDB).
- Multi-table writes run in one transaction. In checkout, lock stock rows with `SELECT … FOR UPDATE` in ascending id order.
- **Inside a transaction, every row read that decides a write is read with `FOR UPDATE`** (R3.3): stock, a voucher's status, an existing credit note, a purchase's paid amount. A plain read in InnoDB's REPEATABLE READ can return the data as it was before another transaction committed. Repositories take `{ forUpdate: true }`. Changes to accounts start with `users.lockAll(trx)`. Document numbers use one atomic upsert (`nextDocumentNumber`, always with `trx`). Proven by `tests/api/concurrency.test.ts`: without the stock locks, five simultaneous adjustments lost three.
- Schema changes go through **versioned Kysely migrations** (`up` and `down`) and run at boot under `GET_LOCK`. A destructive migration requires a documented backup, a rollback plan and approval.
- Since R3.2 the MySQL / MariaDB schema lives in `server/src/db/migrations/` (`001-schema-v1.ts`: the 18 tables with today's names; `002-default-data.ts`: the 4 default roles and the settings row), listed in `migrations/index.ts` because the server is bundled into one file. **The server applies pending migrations at every start (R3.5)** through `prepareDatabase()` (`server/src/db/startup.ts`), under this database's own GET_LOCK (`mizan_migrations_<db>`, 60 s wait; Kysely's fixed lock name is shared by every database on Hostinger's server), and refuses to start when one fails; `npm run db:migrate` does the same by hand. Never edit an applied migration; add the next number (the name starts with it). Keep each migration small: MySQL DDL is not transactional, and a failed one runs again from the top. A migration that removes or rewrites data is marked `destructive: { tables: [...] }` in its file, needs the owner's approval, and its tables are copied to `backup_<number>_<table>` just before it runs (owner's option a). Recovery steps: the `mysql-database` skill. Machine codes (SKU, document numbers, hashes, enumerations, email, category key) use `utf8mb4_bin`; human text `utf8mb4_unicode_ci`. Every connection sets UTC and a strict `sql_mode` (`SQL_MODE` in `server/src/db/mysql.ts`). Never add `NO_BACKSLASH_ESCAPES` to it: Kysely sends values through mysql2's client-side escaping, which that mode breaks (GHSA-f763-mv98-7rv9; mysql2 ≥ 3.25.0 since 2026-11-30, and `tests/api/mysql-schema.test.ts` checks the mode). mysql2 ≥ 3.26.0 since 2026-12-01 (GHSA-cjpv-q5r5-qmp2 and the `enableCleartextPlugin` string fix; we never pass that option): without TLS it fetches the server's RSA key only when `allowsPublicKeyRetrieval()` (`server/src/db/mysql.ts`) says so, outside production and to this machine only (MySQL 8+ needs it after a restart); production stays strict, as Hostinger's MariaDB uses `mysql_native_password`. A new direct connection uses the same rule (`tests/helpers/mysql.ts` does).
- Seeds are **development only** (`npm run seed:dev`). Production starts empty plus a first-run setup.
- **Do not add `tenant_id`** in this project (SaaS comes later). Do keep all DB access inside repositories.

---

## 11. API Development Guidelines

- Middleware order: `requestId → logger → helmet → /api: noStore + requireSameOrigin → json(limit) → requireAuth (session, plus the CSRF token for cookie writes) → requirePermission(key) → route handler → service (parses the input with its `shared/schemas` rule, then applies the business rules)`.
- **Every route declares a permission**, reads included. The UI hiding something is not access control.
- Express 5 (R2.1) passes errors from `async` routes to the error handler by itself: no wrapper. Throw an `AppError` subclass (`NotFoundError`, `ConflictError`, `ValidationError`, ...) for known cases; anything else ends as JSON 500 `INTERNAL` with the request id, logged, no internals.
- Read configuration from the validated `AppConfig` (`server/src/config/env.ts`), never from `process.env` in routes. Add a new variable to the schema and to `.env.example`.
- Log through the pino logger (`createApp` gives one); never log request bodies, passwords, tokens or the setup token.
- Once a sale or credit note is committed, never answer with an error. Log any follow-up failure and still return 201 (prevents double sales).
- Responses:
  - success: `{ "data": … }`
  - lists: `{ "data": [...], "meta": { page, pageSize, total } }`
  - errors: `{ "error": { "code", "message", "details" } }`
  - never HTML stack traces
- Writes return the affected resource, not whole lists. Don't add new "bootstrap everything" endpoints.
- Checkout takes an `Idempotency-Key` (R2.5a, `server/src/shared/idempotency.ts`): the till sends one per sale attempt and reuses it when the same sale is retried; the same key again returns the original invoice (`Idempotent-Replayed: true`), a different sale with the same key is 409. Optional on `/api/invoices`, required on the v1 checkout (R2.5c).
- API v1 (R2.5) is built next to the current routes, which keep their shape until the UI moves (R4). Under `/api/v1` use `sendData`/`sendList`/`sendError` (`server/src/shared/respond.ts`) and `parsePage` (`shared/schemas/pagination.ts`); the error handler answers v1 paths with the envelope by itself. v1 reads (R2.5b) live in each module's `routes.ts` next to the current routes, guarded by `requireCanView(key)` (the bootstrap read rules) and answered with `sendList`/`sendAll`/`sendData`; cost prices go through `scopedFor(res, "products" | "product", …)`. v1 writes (R2.5c) call the same service as the current route and answer with the affected resource only (`201`/`200` `{ data }`, `204` for deletes); `PATCH` keeps fields not sent; the v1 checkout requires an `Idempotency-Key`. `tests/api/api-v1-contract.test.ts` walks every v1 write route the app declares: add a new one there.
- The server computes all totals from DB prices and recipes. Never trust client totals, document types, costs or numbers.
- Return DTOs built from allowlists. **Never `SELECT *` into a response.** Settings go out through a public DTO.
- Error codes are stable and translated by the client. The server never sends localized UI strings.
- OpenAPI (R2.5d): every v1 route is described in `server/src/openapi/registry.ts`: access, body schema built from the route's own zod rules with `fromZod` (`server/src/openapi/schema.ts`), error codes, and a working example. `npm run api:docs` writes `docs/api/openapi.json` and `docs/api/README.md` (repository only, not served). `tests/api/openapi.test.ts` fails when a v1 route is not in the registry, an example stops returning its documented status, or `docs/api` is stale. New v1 route: add it to the registry, in example order, then run `npm run api:docs`.

---

## 12. Security Guidelines

- Parameterised queries only; this already holds today. In Kysely, never pass user input to `sql.raw`.
- Sessions (R2.6, server side):
  - httpOnly + SameSite=Lax cookie, Secure with the `__Host-` prefix in production. The temporary `*.hostingersite.com` domain is not a public suffix, so other customers' sites on it are "same site": never rely on SameSite alone, and keep the prefix;
  - token stored as SHA-256;
  - sliding expiry: 12 hours after the last use, 7 days after sign-in at most (owner, 2026-11-28);
  - revoked on password change or deactivation.
- CSRF (R2.6): a `Sec-Fetch-Site`/`Origin` check on every `/api` write (`same-site` refused too), plus a double-submit token (`X-CSRF-Token`) on every cookie write. Bearer requests need no token. A new client that uses the cookie must send the header on every write.
- Passwords: async `crypto.scrypt`, minimum 8 characters, rate limit per IP, lockout per email (`login_attempts`).
- First-run setup only creates the first admin, gated by `SETUP_TOKEN`. After that there is **no self-registration**.
- Secrets live only in hPanel env vars, validated at boot. Never commit `.env*` (except `.env.example`), `data/` or `*.db*`.
- `helmet` with CSP. Host fonts locally. Set `trust proxy` correctly behind Hostinger's proxy.
- Escape everything in print HTML and use one sandboxed print iframe. Every CSV file goes through `toCsv` (`shared/csv.ts`, R6.4, SEC-13 closed): a cell starting with `= + - @`, a tab or a CR gets a leading `'` (`safeCell`), a plain number (negative, or a percentage) is kept so the sheet adds it up; a report cell the screen formats (an amount with its currency, a date in the user's digits) gives the file its raw value (`raw` / `rawTotals`, `datasetCsv` in `src/features/reports/dataset.ts`), and times are Riyadh's `YYYY-MM-DD HH:mm` (`riyadhDateTime`). Never build CSV by hand.
- The public invoice endpoint: rate limited, `noindex`, minimal fields.
- Run `npm audit --omit=dev` in CI. No unused dependencies.

---

## 13. Testing Guidelines

- **Characterization tests before behaviour changes.** R1.1 builds the safety net, and nothing is refactored without it.
- Unit tests (Vitest) cover:
  - `shared/money`
  - VAT, both inclusive and exclusive
  - discount allocation
  - recipe deduction
  - moving-average cost
  - document sequences
  - QR TLV round-trip (only if the Phase-1 tax QR is added later)
- Integration tests run against **real MariaDB** (CI service / docker-compose): constraints, transactions, concurrency (two parallel sales), migrations `up/down/up`.
- API tests (Supertest on `createApp()`): every route, the **permission matrix (route × role)**, error codes, idempotency.
- API tests (R3.3): `createTestApp()` creates a MySQL / MariaDB database for the file, runs the migrations and the start-up step, loads the demo data unless `demoData: false`, and `await t.cleanup()` drops it. Read or change rows directly with `t.one` / `t.all` / `t.run` (plain SQL, `?` placeholders). To make the database fail mid-request use `failInserts(t, table, allowed?)`, not triggers (MySQL needs SUPER for them when binary logging is on).
- Database tests (R3.1) get their own database from `createTestDatabase()` (`tests/helpers/mysql.ts`) and drop it afterwards. The helper accepts only a server on this machine and only names matching `mizan_test_…`; never bypass either check. The server comes from the `DB_*` variables (CI: a MySQL 8.4 and a MariaDB 12.3.3 job, Hostinger's version). Without them the connection tests are skipped locally and the API tests fail with a clear message; CI always has them.
- In API tests, import server modules inside the test (`await import(...)`) after `createTestApp()`, never at the top of the file: a top-level import opens the pool before the test chooses its database, and `kysely.ts` and `createTestApp()` refuse that.
- E2E (Playwright): login → sale (cash, card, split) → print → hold/resume → credit note → purchase → daily report → void voucher.
- Coverage target: ≥ 80% on `service.ts` files and `shared/money.ts`.
- Use fixed fixtures with hand-calculated expected numbers for every report.
- Report real test output. Never claim green without running the tests.

---

## 14. Git Workflow

- `main` is the integration branch. `production` is protected; Hostinger auto-deploys it, so every push there ships.
- Feature branches: `r1/close-registration`, `fix/…`, `feat/…`, `refactor/…`. One roadmap task per PR where possible.
- Conventional commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`), in the imperative mood.
- CI must pass (lint, typecheck, tests, build) before merging. No direct pushes to `production`.
- Never commit secrets, `data/`, database files or `.env`. Rewriting history is a separate decision that needs approval.
- Commit, push or open a PR only when the owner asks.

---

## 15. Development Rules

- Study before proposing, analyse before implementing, and explain every engineering decision. Discuss alternatives when there is more than one reasonable option.
- When information is missing, **ask the owner** instead of assuming.
- Don't move to the next roadmap phase before the current phase report is reviewed.
- Keep the app runnable after every step (strangler approach). Old routes stay until the UI has migrated.
- **No SaaS code** (tenant_id, plans, billing) and **no ZATCA integration code** in this project.
- Stay inside the Hostinger constraints in section 7. Ask before adding anything that needs a worker, a socket or disk persistence.

---

## 16. Deployment Guidelines

- Target: Hostinger Business Node.js app from GitHub (`production` branch).
  - Build command: `npm run build`
  - Entry file: `server.js`
  - Node 22 or 24
- `NODE_ENV=production`. Required env vars are validated by `config/env.ts`; boot fails if one is missing.
- Migrations run at boot under this database's own `GET_LOCK` (R3.5); a destructive one copies its tables first, and Hostinger's daily backups remain. A start that fails on a migration is logged in hPanel with the migration and the error.
- Cron jobs:
  - hourly: session and login-attempt cleanup
  - daily: backup export to off-site storage (replaced for now by the settings' download button, R8.6: the owner chose no automatic copy, 2026-12-06)
- Health check: `GET /api/v1/health`, with an external uptime monitor and optional Sentry. It answers the running build too (`commit`, `built_at`, stamped by `scripts/build-server.mjs`; `"dev"` and null from the sources, owner 2026-12-04): after a deploy that changes only the server, compare `commit` with the pushed one instead of asking the owner.
- Release flow: PR → CI → staging (subdomain app) → smoke test → merge to `production` → auto-deploy.
- Rollback: Hostinger keeps the 2 previous builds, plus the DB backup. Keep a runbook in `docs/`.

---

## 17. Refactoring Rules

1. No full rewrite without an engineering justification.
2. Don't break existing functionality.
3. Don't delete a feature before understanding and documenting its impact.
4. Change things incrementally.
5. Separate business logic from presentation.
6. Avoid over-engineering.
7. Don't use design patterns for their own sake.
8. Apply SOLID where it helps.
9. Write tests for important functionality.
10. Check every change's impact on the DB, the API and the frontend.
11. No destructive migration without a data-protection plan (backup plus rollback).
12. Keep compatibility with existing behaviour as far as possible.

Project lifecycle, in order, each with acceptance criteria and a phase report:
**Understand → Audit → Stabilize → Refactor → Test → Deploy & Operate**. SaaS Transformation is a later, separate project. Don't skip a phase: no refactoring before stabilization, and no SaaS before the base architecture is sound.

Current position: **R0, R1 and R2 are done (every route is in a module; API v1 reads, writes and OpenAPI docs; cookie sessions + CSRF on the server). All of R2 is deployed (2026-11-28); phase report: [docs/reports/R2-report.md](docs/reports/R2-report.md). R3.1, R3.2, R3.3 and R3.5 (MySQL / MariaDB, migrations at start-up) are deployed (2026-11-28) on Hostinger's MariaDB 12.3.3; R3.4 (audit trail, seller copy on invoices, delete rule for users) deployed 2026-11-30, so all of R3 is live; phase report: [docs/reports/R3-report.md](docs/reports/R3-report.md). The urgent UI task for the restaurant's SUNMI till is done and deployed (2026-11-28/29; see §8); the restaurant logo and the cashier on the receipt deployed 2026-11-30. R4 (UI foundation) started, order R4.1 → R4.3 → R4.2 → R4.5 → R4.4 → R4.6 (owner, 2026-11-30): R4.1 (API client + TanStack Query) deployed 2026-11-30; R4.3 (the UI on the cookie session: a reload keeps the cashier signed in) deployed 2026-11-30; R4.2 (one link per screen, screens loaded on demand) deployed 2026-11-30; R4.5 (Riyadh time, local fonts, error boundaries, the dictionary hook) deployed 2026-11-30; R4.4 (the shared UI kit in `src/ui/`: every window a `Modal`, the app's own confirmation) deployed 2026-11-30. R4.6 (splitting the screens into `src/features/`) runs in small steps, one branch and deploy each (owner, 2026-11-30): R4.6a users & permissions → R4.6b inventory → R4.6c purchases → R4.6d sales → R4.6e App's save handlers and settings → R4.6f the till → R4.6g unified printing and Google out of the CSP, after the owner's test on the real printer (not done yet). R4.6a (users & permissions) deployed 2026-11-30; sell prices include VAT (D5, owner) deployed 2026-11-30; R4.6b (inventory) deployed 2026-11-30; R4.6c (purchases) deployed 2026-11-30; R4.6d (sales) deployed 2026-11-30; R4.6e (App's saves in each screen's `actions.ts`, the reports & settings screen in `src/features/settings/`) deployed 2026-12-01. Before the restaurant opens (owner, 2026-12-01): product kinds (dish / raw material / stocked) deployed 2026-12-01; mysql2 3.26.0 deployed 2026-12-01; the sales summary computed by the server (R6.1, first step) deployed 2026-12-01; the latest-invoices query reads its page first (a sale took 4.3 s with a million invoices, 0.4 s after) deployed 2026-12-04; the running build in the health check deployed 2026-12-05; the ledger searched by the server (any invoice, however old, found and returned from the sales screen) and undici 8.14.1 deployed 2026-12-05; R6.1b (the reports screen's 9 sales and returns reports computed by the server) and the reports opening on this month deployed 2026-12-05; R6.1c (6 purchases and vouchers reports) deployed 2026-12-05; R6.1d (2 stock movement reports, and the sign-in countdown test made steady) deployed 2026-12-05; R6.1e (the 5 financial statements, and docs/ACCOUNTING_RULES.md for the accountant) deployed 2026-12-06; recipes (R5) kept as they are for now (owner, 2026-12-06: dish costs entered by hand, stock checked by a periodic count); R8.6 backups as a download button in the settings, with a reminder after 7 days (owner's option b, 2026-12-06, no automatic copy) deployed 2026-12-06; R6.4 (safe and complete CSV files: the whole ledger for reports.view, the reports' amounts and dates raw, SEC-13 closed) deployed 2026-12-06; the dashboard (the first screen after sign-in for reports.view: KPIs against the previous period and charts; the sales summary moved there from the reports screen) deployed 2026-12-06; the till starts every sale on cash (after a sale or a held cart the payment method returns to cash, a rejected sale keeps it; owner's options 1b and 2a, 2026-12-06) and "+ مورد جديد" inside the purchase invoice (the supplier added is chosen for it, as "+ عميل جديد" in a sale; owner, 2026-12-06) and the input formats checked by the server and every form (Arabic and English names, phone 9 to 10 digits, CR 10, building 4, postal code 5, a full email, SKU, number fields; values stored before the rules stay editable; owner's options 1a 2a 3a, 2026-12-06) deployed together 2026-12-06; purchase prices with VAT included, products disabled / enabled / deleted when they have no records, and a picture per product (migration 007) deployed together 2026-12-12 (owner's options 1b 2a 3b); voiding a purchase invoice (migration 009), what the receipt shows and the public link switch (migration 008), the receipt printed in solid black and the cash and card amounts of a split payment deployed together 2026-12-12 (owner's options 2a, 3 with the public page, 4a); the till's arrange mode (the products and category tabs dragged into place, saved for every device; migration 010) deployed 2026-12-12 (owner's options 1a 2a 3a 4a); the restaurant manager's inventory & production spec (owner, 2026-12-13: decisions 1–7 all (a), stages A → D, each with its own summary, approval, backup and deploy): stage A (units, purchase units, the actual weight on receipt, decimals for weights and volumes, the moving average cost, migrations 011 and 012; and the product form's cost field taking 6 decimals, found in the owner's local trial) deployed 2026-12-13 (branch `feat/inventory-units`, tried by the owner on the local server first); stages B (prepared products, recipes, production), C (waste) and D (the reports) wait for the owner's approval; R4.6f waits until after the opening**. See [REFACTORING_ROADMAP](docs/REFACTORING_ROADMAP.md).

---

## 18. Project Skills (`.claude/skills/`)

| Skill | Use when |
|---|---|
| `nodejs-backend` | Any server work: routes, services, validation, auth, errors, transactions |
| `react-frontend` | Any UI work: components, hooks, server state, i18n, printing |
| `mysql-database` | Schema, migrations, queries, indexes, transactions on MariaDB |
| `devops` | Hostinger deployment, CI/CD, env, cron, backups, monitoring |
| `saas-architecture` | **Future phase only.** Use now only for a "doesn't block SaaS later" review, never to add tenant code |
