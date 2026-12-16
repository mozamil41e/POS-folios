import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { AUDIT_ACTIONS, type AuditAction } from '../../shared/constants.ts';
import { ROUTES } from '../../server/src/openapi/registry.ts';
import { createTestApp, type TestApp } from '../helpers/app.ts';

// R3.4: every write route of API v1 leaves exactly the audit row it should,
// in the same request, by the user who sent it. The documented examples are
// replayed in order on an empty database (as tests/api/openapi.test.ts does);
// a new write route fails here until it is given its expected action.
// (The registry only reads shared/ rules, so the top-level imports open no database.)
let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
});
afterAll(() => t.cleanup());

const A = AUDIT_ACTIONS;

/** What each documented write route records; null: nothing (not a change on record). */
const EXPECTED: Record<string, AuditAction | null> = {
  'POST /api/v1/auth/setup': A.SETUP,
  'POST /api/v1/auth/login': null,
  'PATCH /api/v1/settings': A.SETTINGS_UPDATE,
  'PUT /api/v1/settings/logo': A.SETTINGS_UPDATE,
  'DELETE /api/v1/settings/logo': A.SETTINGS_UPDATE,
  // A copy of the whole database leaving the server (R8.6).
  'POST /api/v1/backups': A.BACKUP_DOWNLOAD,
  'POST /api/v1/roles': A.ROLE_CREATE,
  'PATCH /api/v1/roles/:id': A.ROLE_UPDATE,
  'POST /api/v1/users': A.USER_CREATE,
  'PATCH /api/v1/users/:id': A.USER_UPDATE,
  'POST /api/v1/customers': A.CUSTOMER_CREATE,
  'PATCH /api/v1/customers/:id': A.CUSTOMER_UPDATE,
  'POST /api/v1/suppliers': A.SUPPLIER_CREATE,
  'PATCH /api/v1/suppliers/:id': A.SUPPLIER_UPDATE,
  // Units of measure (owner, 2026-12-13, stage A).
  'POST /api/v1/units': A.UNIT_CREATE,
  'PATCH /api/v1/units/:id': A.UNIT_UPDATE,
  'POST /api/v1/categories': A.CATEGORY_CREATE,
  'POST /api/v1/products': A.PRODUCT_CREATE,
  'PATCH /api/v1/products/:id': A.PRODUCT_UPDATE,
  // A product's picture set and removed (owner, 2026-12-12): a change of the product.
  'PUT /api/v1/products/:id/image': A.PRODUCT_UPDATE,
  'DELETE /api/v1/products/:id/image': A.PRODUCT_UPDATE,
  'PATCH /api/v1/categories/:id': A.CATEGORY_UPDATE,
  'PUT /api/v1/categories/order': A.CATEGORY_REORDER,
  'PUT /api/v1/products/order': A.PRODUCT_REORDER,
  // The documented example imports a prepared product (stage B, 2026-12-13): the production examples make it.
  'POST /api/v1/products/import': A.PRODUCT_IMPORT,
  'POST /api/v1/stock-movements': A.STOCK_MOVEMENT,
  'POST /api/v1/stock-movements/waste': A.STOCK_WASTE,
  'POST /api/v1/purchases': A.PURCHASE,
  'POST /api/v1/purchases/:id/payments': A.PURCHASE_PAYMENT,
  'POST /api/v1/purchases/:id/void': A.PURCHASE_VOID,
  // Recipes and production (owner, 2026-12-13, stage B).
  'PUT /api/v1/products/:id/recipe': A.RECIPE_UPDATE,
  'POST /api/v1/production-batches': A.PRODUCTION_CREATE,
  'POST /api/v1/production-batches/:id/void': A.PRODUCTION_VOID,
  // Shifts (owner, 2026-12-16).
  'POST /api/v1/shifts': A.SHIFT_OPEN,
  'POST /api/v1/shifts/:id/cash-movements': A.SHIFT_CASH_MOVEMENT,
  'PATCH /api/v1/shifts/:id': A.SHIFT_UPDATE,
  'POST /api/v1/shifts/:id/close': A.SHIFT_CLOSE,
  'POST /api/v1/vouchers': A.VOUCHER,
  'POST /api/v1/vouchers/:id/void': A.VOUCHER_VOID,
  // 405: vouchers are never deleted, only voided.
  'DELETE /api/v1/vouchers/:id': null,
  // Held carts are not documents (owner, R3.4).
  'POST /api/v1/held-carts': null,
  'DELETE /api/v1/held-carts/:id': null,
  'POST /api/v1/invoices': A.SALE,
  'POST /api/v1/invoices/:id/credit-note': A.CREDIT_NOTE,
  // Product 1 has records: disabled, its delete refused (409), enabled again (owner, 2026-12-12).
  'POST /api/v1/products/:id/deactivate': A.PRODUCT_DEACTIVATE,
  'DELETE /api/v1/products/:id': null,
  'DELETE /api/v1/categories/:id': A.CATEGORY_DELETE,
  'POST /api/v1/products/:id/activate': A.PRODUCT_ACTIVATE,
  'DELETE /api/v1/roles/:id': A.ROLE_DELETE,
  'DELETE /api/v1/users/:id': A.USER_DELETE,
  'POST /api/v1/auth/logout': null,
};

interface LogRow {
  id: number;
  user_id: number;
  action: string;
  entity_type: string;
  request_id: string;
  details: string;
}

describe('every v1 write route and the audit log (R3.4)', () => {
  it('has an expected action for each documented write route, and only those', () => {
    const writes = ROUTES.filter((r) => r.method !== 'get').map((r) => `${r.method.toUpperCase()} ${r.path}`);
    expect([...writes].sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('records exactly that action, by the signed-in user, with the request id', async () => {
    let token = '';
    let lastId = 0;
    const outcomes: string[] = [];
    for (const route of ROUTES) {
      const { params = {}, query, body, headers = {} } = route.example;
      const url = route.path.replace(/:([A-Za-z_]+)/g, (_m, name: string) => String(params[name]));
      const req = request(t.app)[route.method](url).set(headers);
      if (token) req.set('Authorization', `Bearer ${token}`);
      if (query) req.query(query);
      const res = await (body === undefined ? req : req.send(body as object));
      if (route.path === '/api/v1/auth/setup' && res.body?.data?.token) token = res.body.data.token;
      if (route.method === 'get') continue;

      const key = `${route.method.toUpperCase()} ${route.path}`;
      const rows = await t.all<LogRow>('SELECT id, user_id, action, entity_type, request_id, details FROM audit_logs WHERE id > ? ORDER BY id', [lastId]);
      lastId = rows.at(-1)?.id ?? lastId;
      const expected = EXPECTED[key];
      const got = rows.map((r) => r.action);
      const wanted = expected ? [expected] : [];
      const sameRequest = rows.every((r) => r.request_id === res.headers['x-request-id'] && r.user_id === 1);
      outcomes.push(`${key} ${JSON.stringify(got) === JSON.stringify(wanted) && sameRequest ? 'ok' : `got ${JSON.stringify(rows)}, expected ${JSON.stringify(wanted)}`}`);
    }
    expect(outcomes.filter((line) => !line.endsWith(' ok'))).toEqual([]);
  });

  it('names the creator of every document and stock movement saved through the API', async () => {
    for (const table of ['invoices', 'purchases', 'vouchers', 'stock_movements']) {
      const row = await t.one<{ total: number; unnamed: number }>(
        `SELECT COUNT(*) AS total, SUM(created_by IS NULL) AS unnamed FROM ${table}`
      );
      expect({ table, total: Number(row?.total) > 0, unnamed: Number(row?.unnamed ?? 0) }).toEqual({ table, total: true, unnamed: 0 });
    }
  });

  it('never writes a password, its hash or a token into the log', async () => {
    const rows = await t.all<{ details: string }>('SELECT details FROM audit_logs');
    const text = rows.map((r) => r.details).join('\n');
    expect(text).not.toMatch(/password"|password_hash|token|scrypt|:[0-9a-f]{64}/i);
  });
});
