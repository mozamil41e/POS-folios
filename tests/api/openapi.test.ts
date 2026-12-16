import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { buildOpenApi, buildReadme, openApiJson } from '../../server/src/openapi/build.ts';
import { ROUTES } from '../../server/src/openapi/registry.ts';
import { createTestApp, type TestApp } from '../helpers/app.ts';

// R2.5d: the OpenAPI document of API v1 stays true to the code.
//   1. every v1 route the app declares is documented, and nothing else;
//   2. every documented example runs against the real API with its status;
//   3. docs/api holds what the code generates today.
// (server/src/openapi only reads shared/ rules, so the top-level imports open no database.)
let t: TestApp;

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
});
afterAll(() => t.cleanup());

type Layer = { route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: Layer[] } };

function declaredV1Routes(app: Express): string[] {
  const out: string[] = [];
  const walk = (stack: Layer[] | undefined) => {
    for (const layer of stack ?? []) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) out.push(`${method.toUpperCase()} ${layer.route.path}`);
      } else if (layer.handle?.stack) walk(layer.handle.stack);
    }
  };
  walk((app as unknown as { router: { stack: Layer[] } }).router.stack);
  return [...new Set(out.filter((r) => / \/api\/v1\//.test(r)))].sort();
}

const documented = ROUTES.map((r) => `${r.method.toUpperCase()} ${r.path}`);

describe('the OpenAPI document of API v1', () => {
  it('documents every v1 route the app declares, and only those', () => {
    expect(new Set(documented).size).toBe(documented.length);
    expect([...documented].sort()).toEqual(declaredV1Routes(t.app));
    expect(documented).toHaveLength(116); // 2026-12-16: the shifts (7); 2026-12-15: the purchases screen's summary and supplier totals, then the sales screen's summary, analytics and customer totals; R3.4: GET /api/v1/audit-logs; the logo's PUT and DELETE; R6.1: the sales summary; R6.1b: 9 sales reports; R6.1c: 6 purchases and vouchers reports; R6.1d: 2 stock movement reports; R6.1e: 5 financial statements; R8.6: the backup and its status; R6.4: the ledger's export; 2026-12-12: a product disabled and enabled; 2026-12-12: a product's picture set, read and removed; 2026-12-12: a purchase voided; 2026-12-12: the till's order of the products; 2026-12-13: the units listed, added and renamed; 2026-12-13: recipes (2) and production batches (4); 2026-12-14: waste recorded; 2026-12-14: 5 inventory and production reports
  });

  it('runs every documented example against the API, in order, with its status', async () => {
    let token = '';
    const outcomes: string[] = [];
    for (const route of ROUTES) {
      const { params = {}, query, body, headers = {}, status } = route.example;
      const url = route.path.replace(/:([A-Za-z_]+)/g, (_m, name: string) => String(params[name]));
      const req = request(t.app)[route.method](url).set(headers);
      if (token) req.set('Authorization', `Bearer ${token}`);
      if (query) req.query(query);
      const res = await (body === undefined ? req : req.send(body as object));
      const expected = status ?? route.success?.status;
      outcomes.push(`${route.method.toUpperCase()} ${url} ${res.status === expected ? 'ok' : `got ${res.status} ${JSON.stringify(res.body)}, expected ${expected}`}`);
      if (route.path === '/api/v1/auth/setup' && res.body?.data?.token) token = res.body.data.token;
    }
    expect(outcomes.filter((line) => !line.endsWith(' ok'))).toEqual([]);
  });

  it('is what docs/api holds (run `npm run api:docs` after changing a route)', () => {
    const read = (file: string) => fs.readFileSync(path.resolve('docs', 'api', file), 'utf8').replace(/\r\n/g, '\n');
    expect(read('openapi.json')).toBe(openApiJson());
    expect(read('README.md')).toBe(buildReadme());
  });

  it('is a well-formed OpenAPI 3.1 document', () => {
    const doc = buildOpenApi() as { openapi: string; paths: Record<string, Record<string, { operationId: string; responses: object; parameters?: Array<{ in: string; name: string }> }>> };
    expect(doc.openapi).toBe('3.1.0');
    const ids: string[] = [];
    for (const [p, ops] of Object.entries(doc.paths)) {
      const params = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
      for (const op of Object.values(ops)) {
        ids.push(op.operationId);
        expect(Object.keys(op.responses).length).toBeGreaterThan(0);
        const declared = (op.parameters ?? []).filter((x) => x.in === 'path').map((x) => x.name);
        expect({ path: p, params: declared }).toEqual({ path: p, params });
      }
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
});
