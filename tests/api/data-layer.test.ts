import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { bearer, createTestApp, getBootstrap, registerFirstAdmin, type TestApp } from '../helpers/app.ts';

// R2.3, on MySQL / MariaDB since R3.3: Kysely, withTransaction, and what makes
// concurrent requests safe now that each transaction has its own connection.
// (The table types are checked against the migrated schema in mysql-schema.test.ts;
// the SQLite guards SERVER_BUSY and "no nesting" went with the single connection.)
let t: TestApp;
let adminToken: string;
let kysely: typeof import('../../server/src/db/kysely.ts').kysely;
let tx: typeof import('../../server/src/db/transaction.ts');

const categoryCount = async (name: string) =>
  ((await t.one<{ n: number }>('SELECT COUNT(*) AS n FROM categories WHERE name_ar = ?', [name])) ?? { n: 0 }).n;

const newCategory = (name: string) => ({
  name_ar: name,
  name_en: name,
  name_key: name,
  sort_order: 99,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

beforeAll(async () => {
  t = await createTestApp();
  adminToken = await registerFirstAdmin(t.app);
  ({ kysely } = await import('../../server/src/db/kysely.ts'));
  tx = await import('../../server/src/db/transaction.ts');
});
afterAll(() => t.cleanup());

describe('table types (R2.3)', () => {
  it('let the type checker refuse unknown columns', () => {
    // Never executed: `npm run typecheck` fails if this line stops being an error.
    const typeOnly = () =>
      // @ts-expect-error -- 'no_such_column' is not a column of products
      kysely.selectFrom('products').select('no_such_column');
    expect(typeof typeOnly).toBe('function');
  });
});

describe('Kysely and the routes (R2.3)', () => {
  it('reads the demo catalogue the API serves', async () => {
    const typed = await kysely.selectFrom('products').select(['id', 'sku', 'stock_qty', 'sell_price']).orderBy('id').execute();
    expect(typed.length).toBe(14);
    expect(typed[0]).toEqual({ id: 1, sku: '6281007001014', stock_qty: 64, sell_price: 11.74 });
  });

  it('sees what the routes write, and the routes see what it writes', async () => {
    const created = await request(t.app).post('/api/categories').set(bearer(adminToken)).send({ name_ar: 'من المسار' });
    expect(created.status).toBe(201);
    const row = await kysely.selectFrom('categories').select(['id', 'name_ar']).where('name_ar', '=', 'من المسار').executeTakeFirst();
    expect(row?.id).toBe(created.body.category.id);

    await kysely.insertInto('categories').values(newCategory('من Kysely')).execute();
    const body = await getBootstrap(t.app, adminToken);
    expect(body.categories.some((c: { name_ar: string }) => c.name_ar === 'من Kysely')).toBe(true);
  });

  it('keeps time stamps as the ISO strings the API always returned (R3.3)', async () => {
    const at = '2026-11-28T12:34:56.789Z';
    await kysely.insertInto('categories').values({ ...newCategory('وقت ISO'), created_at: at, updated_at: at }).execute();
    const row = await kysely.selectFrom('categories').select(['created_at']).where('name_ar', '=', 'وقت ISO').executeTakeFirst();
    expect(row?.created_at).toBe(at);
    // Comparisons with an ISO string work the same way.
    const later = await kysely.selectFrom('categories').select('id').where('name_ar', '=', 'وقت ISO').where('created_at', '<', '2026-11-28T12:34:57.000Z').execute();
    expect(later).toHaveLength(1);
  });
});

describe('withTransaction (R2.3)', () => {
  it('commits every write together', async () => {
    const result = await tx.withTransaction(async (trx) => {
      await trx.insertInto('categories').values(newCategory('معاملة 1')).execute();
      await trx.insertInto('categories').values(newCategory('معاملة 2')).execute();
      return 'done';
    });
    expect(result).toBe('done');
    expect((await categoryCount('معاملة 1')) + (await categoryCount('معاملة 2'))).toBe(2);
  });

  it('rolls everything back when the body throws', async () => {
    await expect(
      tx.withTransaction(async (trx) => {
        await trx.insertInto('categories').values(newCategory('لن تُحفظ')).execute();
        throw new Error('business rule failed');
      })
    ).rejects.toThrow('business rule failed');
    expect(await categoryCount('لن تُحفظ')).toBe(0);
  });

  it('lets other requests run while a transaction is open (one connection each, R3.3)', async () => {
    let during: request.Response | undefined;
    await tx.withTransaction(async (trx) => {
      await trx.insertInto('categories').values(newCategory('معاملة مفتوحة')).execute();
      during = await request(t.app).post('/api/categories').set(bearer(adminToken)).send({ name_ar: 'طلب متزامن' });
    });
    expect(during?.status).toBe(201);
    expect((await categoryCount('معاملة مفتوحة')) + (await categoryCount('طلب متزامن'))).toBe(2);
  });

  it('runs again the transaction InnoDB picks as a deadlock victim (R3.3)', async () => {
    // Two transactions lock products 1 and 2 in opposite orders: a real deadlock.
    const lock = (trx: typeof kysely, id: number) => trx.selectFrom('products').select('id').where('id', '=', id).forUpdate().execute();
    let attempts = 0;
    let firstHolds!: () => void;
    let secondHolds!: () => void;
    const first = new Promise<void>((resolve) => (firstHolds = resolve));
    const second = new Promise<void>((resolve) => (secondHolds = resolve));

    const a = tx.withTransaction(async (trx) => {
      attempts++;
      await lock(trx, 1);
      firstHolds();
      await second;
      await lock(trx, 2);
    });
    const b = tx.withTransaction(async (trx) => {
      attempts++;
      await lock(trx, 2);
      secondHolds();
      await first;
      await lock(trx, 1);
    });
    await Promise.all([a, b]);
    // Both finished; one of them needed a second attempt.
    expect(attempts).toBe(3);
  });
});
