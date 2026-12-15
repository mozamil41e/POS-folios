import zlib from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createConnection, type Connection, type RowDataPacket } from 'mysql2/promise';
import { allowsPublicKeyRetrieval } from '../../server/src/db/mysql.ts';
import type { Database } from '../../server/src/db/schema.ts';
import { ADMIN, bearer, createUserWithRole, registerFirstAdmin, SEED, createTestApp, type TestApp } from '../helpers/app.ts';
import { createDatabase, dropTestDatabase, newTestDatabaseName, testServer } from '../helpers/mysql.ts';

// R8.6 (owner 2026-12-06): the "download backup" button of the settings.
// The file must give the database back exactly: it is restored here into a
// second database and every table's structure and every value are compared
// byte for byte with the original.

let t: TestApp;
let token = '';
/** Successful POST /api/v1/backups in this file: 5 per 10 minutes per IP. */
let downloads = 0;
const restored = newTestDatabaseName();

async function download(as = token) {
  // responseType('blob'): the answer's raw bytes in res.body, not read as text.
  const res = await request(t.app).post('/api/v1/backups').set(bearer(as)).responseType('blob');
  if (res.status === 200) downloads += 1;
  return res;
}

const sqlOf = (gzip: Buffer) => zlib.gunzipSync(gzip).toString('utf8');
const must = async <T extends { status: number; body: unknown }>(pending: PromiseLike<T>, status: number): Promise<T> => {
  const res = await pending;
  if (res.status !== status) throw new Error(`setup step answered ${res.status}: ${JSON.stringify(res.body)}`);
  return res;
};

const server = () => {
  const s = testServer();
  if (!s) throw new Error('No test server');
  return s;
};

/** A connection that reads every value as the bytes the server sent: nothing converted, so the comparison is exact. */
function rawConnection(database: string, multipleStatements = false): Promise<Connection> {
  const s = server();
  return createConnection({
    allowPublicKeyRetrieval: allowsPublicKeyRetrieval(s.host, process.env.NODE_ENV),
    host: s.host,
    port: s.port,
    user: s.user,
    password: s.password,
    database,
    charset: 'utf8mb4_unicode_ci',
    multipleStatements,
    rowsAsArray: true,
    typeCast: (field) => field.buffer(),
  });
}

async function tablesOf(connection: Connection): Promise<string[]> {
  const [rows] = await connection.query<RowDataPacket[]>("SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
  return rows.map((r) => String(r[0])).sort();
}

/**
 * The table's definition, without its next AUTO_INCREMENT value (moves on with
 * every insert). MySQL 8 names the character set of a column whose collation
 * was given explicitly (as the restored file gives it) and not otherwise: the
 * collation alone says it, so it is left out of the comparison.
 */
async function structureOf(connection: Connection, table: string): Promise<string> {
  const [rows] = await connection.query<RowDataPacket[]>(`SHOW CREATE TABLE \`${table}\``);
  return String(rows[0][1]).replace(/ AUTO_INCREMENT=\d+/, '').replace(/ CHARACTER SET utf8mb4 COLLATE /g, ' COLLATE ');
}

/** Every row, every column, in a fixed order. */
async function rowsOf(connection: Connection, table: string, where = ''): Promise<unknown[]> {
  const [columns] = await connection.query<RowDataPacket[]>(`SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`, [table]);
  const order = Array.from({ length: Number(String(columns[0][0])) }, (_v, i) => i + 1).join(', ');
  const [rows] = await connection.query<RowDataPacket[]>(`SELECT * FROM \`${table}\` ${where} ORDER BY ${order}`);
  return rows;
}

beforeAll(async () => {
  t = await createTestApp();
  token = await registerFirstAdmin(t.app);
  // What a backup must carry back exactly: the logo and a product's picture (binary), Arabic with quotes and a backslash,
  // a cost with six decimals, a sale through the v1 checkout (an idempotency key) and a failed sign-in.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  await must(request(t.app).put('/api/v1/settings/logo').set(bearer(token)).send({ image: png }), 200);
  await must(request(t.app).put(`/api/v1/products/${SEED.milk.id}/image`).set(bearer(token)).send({ image: png }), 200);
  await must(request(t.app).post('/api/v1/customers').set(bearer(token)).send({ name_ar: `مطعم 'النخبة' "الأصلي" \\ فرع ١`, phone: '0500000000' }), 201);
  const sale = await must(
    request(t.app)
      .post('/api/v1/invoices')
      .set({ ...bearer(token), 'Idempotency-Key': 'backup-test-sale-0001' })
      .send({ items: [{ product_id: SEED.milk.id, qty: 2 }], payment_method: 'cash', invoice_subtype: '0200000' }),
    201,
  );
  await t.run('UPDATE invoice_items SET unit_cost = 12.345678 WHERE invoice_id = ?', [sale.body.data.id]);
  await request(t.app).post('/api/auth/login').send({ email: ADMIN.email, password: 'wrong-password' });
  await createDatabase(server(), restored);
}, 60_000);

afterAll(async () => {
  await dropTestDatabase(server(), restored);
  await t.cleanup();
});

describe('downloading a backup', () => {
  it('says there is none before the first', async () => {
    const res = await request(t.app).get('/api/v1/backups/status').set(bearer(token));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { latest: null } });
  });

  it('answers with one gzipped SQL file, named by the Riyadh day and time, ending with its completion line', async () => {
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('application/gzip');
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="?rahmapoint-backup-\d{4}-\d{2}-\d{2}-\d{4}\.sql\.gz"?$/);
    expect(res.headers['cache-control']).toBe('no-store');
    const sql = sqlOf(res.body as Buffer);
    expect(sql.startsWith('-- RahmaPoint backup (R8.6).\n')).toBe(true);
    expect(sql).toMatch(/\n-- RahmaPoint backup complete: \d+ tables, \d+ rows\.\n$/);
    // Sessions, sign-in attempts and idempotency keys: their tables, never their rows.
    for (const table of ['user_sessions', 'login_attempts', 'idempotency_keys']) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
      expect(sql).not.toContain(`INSERT INTO \`${table}\``);
    }
  });

  it('records it in the audit log, and the status gives it back', async () => {
    const row = await t.one<{ action: string; entity_ref: string; details: string }>(
      "SELECT action, entity_ref, details FROM audit_logs WHERE action = 'backup.download' ORDER BY id DESC LIMIT 1"
    );
    const details = JSON.parse(row?.details ?? '{}') as { tables: number; rows: number; bytes: number };
    expect(row?.entity_ref).toMatch(/^rahmapoint-backup-.*\.sql\.gz$/);
    expect(details.tables).toBeGreaterThan(15);
    expect(details.rows).toBeGreaterThan(50);
    const status = await request(t.app).get('/api/v1/backups/status').set(bearer(token));
    expect(status.body.data.latest).toEqual({
      at: expect.any(String),
      user_name: ADMIN.full_name,
      file: row?.entity_ref,
      bytes: details.bytes,
      tables: details.tables,
      rows: details.rows,
    });
  });

  it('restores into an empty database exactly: every table, its structure and every value', async () => {
    const lastAudit = (await t.one<{ id: number }>('SELECT MAX(id) AS id FROM audit_logs'))?.id ?? 0;
    const res = await download();
    expect(res.status).toBe(200);
    const target = await rawConnection(restored, true);
    const original = await rawConnection(t.databaseName);
    try {
      await target.query(sqlOf(res.body as Buffer));
      const tables = await tablesOf(original);
      expect(await tablesOf(target)).toEqual(tables);
      for (const table of tables) {
        expect({ table, structure: await structureOf(target, table) }).toEqual({ table, structure: await structureOf(original, table) });
        // Sessions, sign-in failures and idempotency keys come back empty;
        // the backup's own audit row is written after the file is made.
        const empty = ['user_sessions', 'login_attempts', 'idempotency_keys'].includes(table);
        const where = table === 'audit_logs' ? `WHERE id <= ${lastAudit}` : '';
        const rows = empty ? [] : await rowsOf(original, table, where);
        expect({ table, rows: await rowsOf(target, table) }).toEqual({ table, rows });
      }
      // The values the test put there on purpose, read back.
      const [[logo]] = await target.query<RowDataPacket[]>('SELECT LENGTH(logo) FROM organization_settings');
      expect(Number(String(logo[0]))).toBeGreaterThan(60);
      const [[picture]] = await target.query<RowDataPacket[]>('SELECT LENGTH(data), image_type FROM product_images WHERE product_id = ?', [SEED.milk.id]);
      expect([Number(String(picture[0])), String(picture[1])]).toEqual([70, 'image/png']);
      const [[name]] = await target.query<RowDataPacket[]>("SELECT name_ar FROM customers WHERE name_ar LIKE '%النخبة%'");
      expect(String(name[0])).toBe(`مطعم 'النخبة' "الأصلي" \\ فرع ١`);
      const [[cost]] = await target.query<RowDataPacket[]>('SELECT unit_cost FROM invoice_items WHERE unit_cost = 12.345678');
      expect(String(cost[0])).toBe('12.345678');
    } finally {
      await target.end();
      await original.end();
    }
  });

  it('gives a database the server starts on, with the migrations already applied and the same sign-in', async () => {
    const { createMysqlKysely } = await import('../../server/src/db/mysql.ts');
    const { prepareDatabase } = await import('../../server/src/db/startup.ts');
    const { verifyPassword } = await import('../../server/src/modules/auth/passwords.ts');
    const db = createMysqlKysely<Database>({ ...server(), name: restored });
    try {
      // Every migration is already recorded: none runs again (001 would fail on the existing tables).
      expect(await prepareDatabase(db)).toEqual([]);
      const target = await rawConnection(restored);
      try {
        const [[hash]] = await target.query<RowDataPacket[]>('SELECT password_hash FROM users WHERE email = ?', [ADMIN.email]);
        expect(await verifyPassword(ADMIN.password, String(hash[0]))).toBe(true);
      } finally {
        await target.end();
      }
    } finally {
      await db.destroy();
    }
  });

  it('reads one moment without stopping the till: a sale made meanwhile is done at once, and is not in the file', async () => {
    const { createBackup } = await import('../../server/src/modules/backups/service.ts');
    const me = (await request(t.app).get('/api/v1/auth/me').set(bearer(token))).body.data;
    let saleNumber = '';
    let saleMs = 0;
    const backup = await createBackup(
      { user: me, requestId: 'backup-test' },
      {
        onSnapshot: async () => {
          const started = Date.now();
          const sale = await request(t.app)
            .post('/api/invoices')
            .set(bearer(token))
            .send({ items: [{ product_id: SEED.water.id, qty: 1 }], payment_method: 'cash', invoice_subtype: '0200000', discount_total: 0 });
          saleMs = Date.now() - started;
          expect(sale.status).toBe(201);
          saleNumber = sale.body.invoice.invoice_number as string;
        },
      }
    );
    expect(saleNumber).toMatch(/^INV-/);
    expect(saleMs).toBeLessThan(5_000);
    expect(sqlOf(backup.gzip)).not.toContain(saleNumber);
    expect(await t.one('SELECT id FROM invoices WHERE invoice_number = ?', [saleNumber])).toBeDefined();
  });

  it('makes one at a time', async () => {
    const { createBackup } = await import('../../server/src/modules/backups/service.ts');
    const me = (await request(t.app).get('/api/v1/auth/me').set(bearer(token))).body.data;
    const actor = { user: me, requestId: 'backup-test' };
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let started = () => {};
    const snapshot = new Promise<void>((resolve) => (started = resolve));
    const first = createBackup(actor, {
      onSnapshot: () => {
        started();
        return held;
      },
    });
    await snapshot;
    await expect(createBackup(actor)).rejects.toMatchObject({ status: 409, code: 'BACKUP_IN_PROGRESS' });
    release();
    expect((await first).tables).toBeGreaterThan(15);
  });
});

describe('who may download one', () => {
  it('refuses anyone who does not manage the settings, and anyone signed out', async () => {
    const cashier = await createUserWithRole(t.app, token, 'cashier', 'cashier-backup@test.local');
    expect((await download(cashier.token)).status).toBe(403);
    expect((await request(t.app).get('/api/v1/backups/status').set(bearer(cashier.token))).status).toBe(403);
    expect((await request(t.app).post('/api/v1/backups')).status).toBe(401);
    expect((await request(t.app).get('/api/v1/backups/status')).status).toBe(401);
  });

  it('allows 5 in 10 minutes, then says when to try again', async () => {
    const statuses: number[] = [];
    while (statuses.length < 6 && !statuses.includes(429)) statuses.push((await download()).status);
    expect(downloads).toBe(5);
    const refused = await download();
    expect(refused.status).toBe(429);
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  });
});
