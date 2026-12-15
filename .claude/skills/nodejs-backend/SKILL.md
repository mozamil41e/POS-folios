---
name: nodejs-backend
description: Use for any RahmaPoint server-side work - adding or migrating Express routes, services, repositories, zod validation, auth/session/permission middleware, error handling, transactions, money/VAT math, logging, or backend performance. Also use when touching server.ts or src/server/*.ts in this repo.
---

# Node.js Backend — RahmaPoint

Practical rules for building the Express backend described in `docs/ARCHITECTURE.md`. Follow the owner's **approval workflow** (`CLAUDE.md` §2) before any code change.

## When to use / not use
- **Use:** new or changed API endpoints, business rules (checkout, credit notes, purchases, recipes, vouchers), auth, permissions, validation, error handling, DB transactions, server performance, cron scripts.
- **Don't use for:** SQL schema design or migrations (use `mysql-database`), deployment or CI (use `devops`), UI (use `react-frontend`).

## Current state (read before editing)
- Since R2.1: `server/src/main.ts` (entry, env check, Vite or dist), `server/src/app.ts` (`createApp`: request id, pino request log, helmet, JSON, routes, central error handler), `config/env.ts` (zod), `shared/errors.ts` (`AppError` family), `logger.ts`. Since R2.4 every route lives in a module under `server/src/modules/` (auth, users, settings, customers, suppliers, inventory, purchases, vouchers, sales, public-invoice, workspace), with zod rules in `shared/schemas/` and Kysely in each `repository.ts`; the legacy router is gone.
- The database is MySQL / MariaDB since R3.3 (`server/src/db/`: `kysely.ts`, `mysql.ts`, `migrations/`, `startup.ts`, `seeds/demo.ts`); `src/server/db.ts` is gone. Sessions, scrypt and the login lockout live in `server/src/modules/auth/` (`repository.ts`, `passwords.ts`, `lockout.ts`).
- Express 5 (R2.1): async errors reach the error handler without a wrapper; `req.body` is normalised to `{}` when there is no JSON body.
- Transitional rule (R1): make **minimal, tested** fixes in place. Don't half-migrate a route to the new structure during R1.
- From R2: move **one domain at a time** into `server/src/modules/<domain>/`. Keep the old path working (it calls the same service) until the frontend migrates.

## Module layout (owner, 2026-11-28: no controller.ts or schemas.ts per module)
```
server/src/modules/<domain>/
  routes.ts      # middleware chain, calls the service, shapes the response (sendData/sendList) — no business rules, no SQL
  service.ts     # parses input with the shared/schemas rule (valueOrThrow), business rules, transactions — no req/res, no raw SQL
  repository.ts  # Kysely queries only — returns typed rows/DTO parts
shared/schemas/<domain>.ts   # zod input rules returning Parsed<T>; the UI reuses them
tests/api/<domain>*.test.ts  # Supertest on createApp()
```

## Recipe: add (or migrate) an endpoint
1. **Permission:** pick or add a key in `shared/permissions.ts` (`<area>.<action>`). Every route, reads included, needs one.
2. **Schema:** define the input with zod in `shared/schemas/<domain>.ts`, as a parser returning `Parsed<T>` with `{ field, reason }` problems.
3. **Repository:** add a typed Kysely query. Select explicit columns, never `selectAll()` into a response.
4. **Service:** implement the rule. Wrap multi-table writes in a transaction, take document numbers from `nextDocumentNumber(trx, type)`, and call `recordAudit(trx, …)`.
5. **Route:** chain `requireAuth()` → `requirePermission(key)` (v1 reads: `requireCanView(key)`) → a short handler that calls the service. Under `/api/v1` answer with `sendData`/`sendList`/`sendAll`.
6. **Tests:** cover the happy path, validation failure (400 `VALIDATION_FAILED` with `field`/`reason`), forbidden for a role without the key (403), and the business errors (409). A new v1 write also goes in `tests/api/api-v1-contract.test.ts`.
7. **OpenAPI:** add the route to `server/src/openapi/registry.ts` (in example order) and run `npm run api:docs`; `tests/api/openapi.test.ts` fails otherwise.

### Templates
```ts
// shared/schemas/vouchers.ts (sketch; the real rule returns Parsed<T>)
import { z } from 'zod';
export const createVoucherSchema = z.object({
  voucher_type: z.enum(['receipt', 'payment']),
  payment_channel: z.enum(['cash', 'bank']),
  party_name: z.string().trim().min(1).max(150),
  category: z.string().trim().max(80).default(''),
  amount: z.coerce.number().positive().max(10_000_000),
  notes: z.string().trim().max(500).default(''),
  voucher_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type CreateVoucherInput = z.infer<typeof createVoucherSchema>;
```
```ts
// service.ts
export async function createVoucher(input: CreateVoucherInput, actor: AuthUser) {
  return db.transaction().execute(async (trx) => {
    const number = await nextDocumentNumber(trx, input.voucher_type === 'receipt' ? 'RCV' : 'PAY');
    const id = await vouchersRepo.insert(trx, { ...input, document_number: number, created_by: actor.id });
    await recordAudit(trx, { actor, action: 'voucher.create', entityType: 'voucher', entityId: id, after: input });
    return vouchersRepo.findDtoById(trx, id);
  });
}
```
```ts
// routes.ts
router.post('/', requirePermission('vouchers.manage'), validate({ body: createVoucherSchema }),
  async (req, res) => created(res, await createVoucher(req.validated.body, res.locals.authUser)));
```

## Errors
- Throw `AppError` subclasses (`NotFound`, `Forbidden`, `Conflict('INSUFFICIENT_STOCK', …)`, `Invalid(details)`). Never call `res.status(...).json({error: 'text'})` ad hoc in new code.
- One `errorHandler` maps an `AppError` to `{ error: { code, message, details } }`. Anything else becomes a `500 INTERNAL`, with the full error logged through pino and **never** sent to the client.
- Error codes are stable `UPPER_SNAKE` strings. The client translates them, so don't send Arabic or English UI text from the server.
- **Express 5:** async errors propagate automatically (no `asyncHandler` since R2.1). Wildcard routes use the named form (`/{*path}`), not `*`.
- Express 5 gotchas:
  - `req.query` is read-only, so store parsed input in `req.validated`.
  - Wildcards must be named, so the SPA fallback `app.get('*')` becomes `app.get('/{*splat}')`.

## Validation middleware
```ts
export const validate = (s: { body?: ZodTypeAny; query?: ZodTypeAny; params?: ZodTypeAny }) =>
  (req: Request, _res: Response, next: NextFunction) => {
    const out: Record<string, unknown> = {};
    for (const key of ['body', 'query', 'params'] as const) {
      const schema = s[key]; if (!schema) continue;
      const r = schema.safeParse(req[key]);
      if (!r.success) return next(Invalid(r.error.flatten()));
      out[key] = r.data;
    }
    (req as any).validated = out; next();
  };
```

## Auth, sessions, permissions
- `requireAuth` (`server/src/middleware/auth.ts`, R2.6):
  - takes the `Authorization: Bearer` header when there is one (the current UI until R4.3; no fallback to the cookie), else the session cookie (`__Host-mizan_session` in production, `mizan_session` locally);
  - hashes the token with SHA-256 and looks up `user_sessions` joined to an active user (unexpired and younger than 7 days);
  - for a cookie session on POST/PUT/PATCH/DELETE, requires `X-CSRF-Token` equal to `csrfTokenFor(token)` (`server/src/modules/auth/cookies.ts`), else 403 `CSRF_FAILED`;
  - extends the sliding expiry (12 h after the last use, at most one write per 15 minutes) and refreshes the cookies;
  - sets `res.locals.authUser`.
- `requirePermission(key)` checks `authUser.permissions.includes(key)`. The `admin` role always gets every key (as `db.ts` does today).
- CSRF, first layer: `requireSameOrigin()` (`server/src/middleware/csrf.ts`) runs on every `/api` write before the routes. `Sec-Fetch-Site` must be `same-origin` (or `none`); without it, `Origin` must match the request host. No app-origin setting is needed. Never accept `same-site`: the temporary `*.hostingersite.com` domain is shared with other customers' sites.
- Sign-in and setup set the cookies with `setSessionCookies()`; sign-out calls `clearSessionCookies()`. Do not set cookies anywhere else.
- Passwords: `hashPassword`/`verifyPassword` in `server/src/modules/auth/passwords.ts` (async scrypt, 64-byte key, `timingSafeEqual`). Never use `scryptSync`, because it blocks the event loop. Hash **before** `withTransaction()`, never inside it.
- A 429 is a `TooManyRequestsError` (sets `retryAfterSeconds` and the `Retry-After` header); `AppError` can carry response headers.
- Login: rate limit per IP in memory (single process), record each attempt in `login_attempts`, lock out after 5 failures in 15 minutes, and always reply with the same generic message.
- There is no self-registration. `POST /auth/setup` only works when the users table is empty **and** `SETUP_TOKEN` matches.

## Transactions & concurrency
- Every multi-table write goes inside `withTransaction(async (trx) => …)` (`server/src/db/transaction.ts`, R2.3), and the service passes `trx` to the repositories. Do not nest it.
- A transaction body contains database work only: hash passwords, call APIs or wait on timers *before* it starts. Each transaction holds its own pooled connection, and a deadlock victim is run again whole (twice at most), so the body must be safe to repeat.
- Requests interleave (R3.3). Every read that decides a write uses FOR UPDATE (repositories take `{ forUpdate: true }`); lock the products of a document in id order before reading them (`lockProducts`):
```ts
const items = await trx.selectFrom('inventory_items')
  .select(['id', 'stock_qty', 'avg_cost'])
  .where('id', 'in', ids).orderBy('id').forUpdate().execute();
```
- Lock rows in **ascending id order**. Keep transactions short: no network calls or heavy CPU inside them.
- Document numbers come from `document_sequences` in the same transaction. **Never `COUNT(*)+1`** (current bug at `server.ts:568`, `:1188`).
- Checkout accepts an `Idempotency-Key`. Store it on the invoice with a unique index. If the key repeats, return the existing invoice.

## Money & VAT (server is authoritative)
- Compute through `shared/money.ts` (R2.2): `roundMoney` rounds half away from zero to 2 decimals after removing float noise; `lineAmounts`, `vatOf`, `sumMoney`, `splitVatInclusive`. Never `Number(x.toFixed(2))` for amounts. mysql2 returns DECIMAL as **strings**, so convert them with the money helpers.
- Prices that include VAT (proposed restaurant default): `vat = round(gross * rate / (100 + rate))`, `net = gross - vat`.
- Prices that exclude VAT: `vat = round(net * rate / 100)`.
- Discounts: allocate the document discount **proportionally to the lines before line VAT**, and put the rounding remainder on the largest line, so that the line totals add up exactly to the document total.
- Never trust client totals, `cash_amount`, document type, `unit_cost`, numbers or tax category. Recompute everything from the DB.
- Store a cost snapshot on every sold line (`invoice_items.unit_cost`, from the recipe × `avg_cost`).

## Performance
- No N+1 queries: fetch child rows with `where('invoice_id', 'in', ids)` or a join (current N+1 at `db.ts:850-882`).
- Paginate every list (`page`, `pageSize` ≤ 100). Never return all rows, and never ship `xml_content`-sized fields in lists.
- Reports are SQL aggregations on `business_date` with indexes. No in-memory aggregation of whole tables.
- Each request must finish well under Hostinger's 120 s limit. Anything long becomes a cron script.

## Logging
- Use pino with a `requestId`. Log `{ userId, route, status, ms }` per request.
- Never log passwords, tokens, cookies or full request bodies on auth routes.

## Hostinger reminders
- Listen on `process.env.PORT`.
- Don't write to local disk.
- No timers (`setInterval`) for business jobs, no sockets, no workers. Periodic jobs go in `server/scripts/*.ts`, run by hPanel cron.

## Anti-patterns already in this repo (don't copy them)
Line references below are from the R0 audit of the old `server.ts`; several are fixed (see the roadmap), but the patterns stay forbidden.
- `SELECT *` sent to the client, which leaks secrets (`db.ts:826`, `server.ts:237`).
- Read endpoints without a permission check (`/api/bootstrap`).
- Trusting `invoice_type_code` from the client (`server.ts:1458`).
- Hard-deleting financial rows (`server.ts:606`).
- A write route that returns every list (`server.ts:1722-1728`).
- Duplicated checkout and credit-note blocks (`server.ts:1452-1733` vs `1771-1972`). Share one service.
- Demo seeds running in production (`db.ts:356-459`).

## Done checklist
- [ ] The owner approved the impact summary.
- [ ] The route has a permission, a zod schema and a DTO response, with no `SELECT *` leak.
- [ ] Business logic lives in the service; the route handler stays thin; SQL stays in the repository.
- [ ] Multi-table writes are transactional, numbers come from sequences, and an audit row is recorded.
- [ ] Money goes through `shared/money`, and the server recomputes everything.
- [ ] Tests cover the happy path plus 422, 403 and 409. Characterization tests are still green.
- [ ] No new Hostinger-incompatible behaviour (disk, timers, sockets).
- [ ] The real test output has been reported.
