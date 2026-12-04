import { spawn } from 'node:child_process';
import path from 'node:path';
import { sql, type Kysely } from 'kysely';
import { createConnection } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DatabaseConfig } from '../../server/src/config/env.ts';
import { backupTableName, migrateToLatest, pendingMigrations } from '../../server/src/db/migrate.ts';
import { MIGRATIONS, type MizanMigration } from '../../server/src/db/migrations/index.ts';
import { createMysqlKysely, migrationLockName } from '../../server/src/db/mysql.ts';
import { prepareDatabase } from '../../server/src/db/startup.ts';
import type { Database } from '../../server/src/db/schema.ts';
import { createTestDatabase, testServer, type TestDatabase } from '../helpers/mysql.ts';

// R3.5: the server applies pending migrations itself at start-up, under this
// database's own lock, refuses to start when one fails, and copies the
// tables of a destructive migration first (owner's option a).
// (These imports open no database: startup.ts's default pool is never used here.)

const server = testServer();
const appMigrations = Object.keys(MIGRATIONS);
/** The number a test-only migration takes: after the app's own, as Kysely runs them in name order. */
const NEXT = String(appMigrations.length + 1).padStart(3, '0');
const tableCount = async (db: Kysely<Database>, name: string) =>
  Number((await sql<{ n: number }>`SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${name}`.execute(db)).rows[0]?.n);

describe('the lock name (R3.5)', () => {
  it('belongs to one database and fits GET_LOCK (64 characters)', () => {
    expect(migrationLockName('u726848492_mizan')).toBe('mizan_migrations_u726848492_mizan');
    const long = migrationLockName('x'.repeat(64));
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long).toMatch(/^mizan_migrations_[0-9a-f]{40}$/);
    expect(backupTableName('003-drop-notes', 'vouchers')).toBe('backup_003_vouchers');
    expect(() => backupTableName('no-number', 'vouchers')).toThrow(/must start with its number/);
    expect(() => backupTableName('003-x', 'vouchers; DROP TABLE users')).toThrow(/Invalid table name/);
  });
});

describe.skipIf(!server)('migrations at start-up (R3.5)', () => {
  let t: TestDatabase<Database>;
  const requireServer = (): DatabaseConfig => {
    if (!server) throw new Error('no database server');
    return server;
  };

  beforeAll(async () => {
    t = await createTestDatabase<Database>(requireServer());
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('migrates an empty database on the first start, and nothing on the next', async () => {
    expect(await prepareDatabase(t.kysely)).toEqual(appMigrations);
    expect(await prepareDatabase(t.kysely)).toEqual([]);
    expect(await pendingMigrations(t.kysely)).toEqual([]);
    expect(await t.kysely.selectFrom('roles').select('slug').orderBy('id').execute()).toHaveLength(4);
  });

  it('lets two starts at the same moment migrate once', async () => {
    const fresh = await createTestDatabase<Database>(requireServer());
    const second = createMysqlKysely<Database>({ ...requireServer(), name: fresh.name });
    try {
      const [a, b] = await Promise.all([prepareDatabase(fresh.kysely), prepareDatabase(second)]);
      expect([a, b].sort((x, y) => y.length - x.length)).toEqual([appMigrations, []]);
      const recorded = await sql<{ name: string }>`SELECT name FROM kysely_migration ORDER BY name`.execute(fresh.kysely);
      expect(recorded.rows.map((r) => r.name)).toEqual(appMigrations);
    } finally {
      await second.destroy();
      await fresh.drop();
    }
  });

  it('stops at a failing migration and does not record it', async () => {
    const broken: Record<string, MizanMigration> = {
      ...MIGRATIONS,
      [`${NEXT}-broken`]: { up: async (db) => void (await sql`ALTER TABLE no_such_table ADD COLUMN x INT`.execute(db)) },
    };
    await expect(prepareDatabase(t.kysely, { migrations: broken })).rejects.toThrow(new RegExp(`Migration ${NEXT}-broken failed`));
    expect(await pendingMigrations(t.kysely, { migrations: broken })).toEqual([`${NEXT}-broken`]);
  });

  it('refuses to migrate when another process holds this database lock past the wait', async () => {
    const holder = await createConnection({ host: requireServer().host, port: requireServer().port, user: requireServer().user, password: requireServer().password });
    const impatient = createMysqlKysely<Database>({ ...requireServer(), name: t.name }, { migrationLockWaitSeconds: 1 });
    try {
      await holder.query('SELECT GET_LOCK(?, 0)', [migrationLockName(t.name)]);
      const pending: Record<string, MizanMigration> = {
        ...MIGRATIONS,
        [`${NEXT}-would-wait`]: { up: async (db) => void (await sql`CREATE TABLE should_not_exist (n INT)`.execute(db)) },
      };
      await expect(migrateToLatest(impatient, { migrations: pending })).rejects.toThrow(/Another process has been migrating/);
      expect(await tableCount(t.kysely, 'should_not_exist')).toBe(0);
    } finally {
      await impatient.destroy();
      await holder.end();
    }
  });

  it('copies the tables of a destructive migration before it runs, and keeps an earlier copy', async () => {
    await t.kysely
      .insertInto('vouchers')
      .values({ voucher_number: 'RCV-BACKUP-1', voucher_type: 'receipt', party_name: 'قبل الترحيل', amount: 50, notes: 'ملاحظة قديمة', voucher_date: '2026-11-28', created_at: new Date().toISOString() })
      .execute();
    const backups: string[] = [];
    const destructive: Record<string, MizanMigration> = {
      ...MIGRATIONS,
      [`${NEXT}-drop-voucher-notes`]: {
        destructive: { tables: ['vouchers'] },
        up: async (db) => void (await sql`ALTER TABLE vouchers DROP COLUMN notes`.execute(db)),
        down: async (db) => void (await sql`ALTER TABLE vouchers ADD COLUMN notes VARCHAR(300) NOT NULL DEFAULT ''`.execute(db)),
      },
    };
    expect(await migrateToLatest(t.kysely, { migrations: destructive, onBackup: (b) => backups.push(`${b.copy}:${b.created}`) })).toEqual([
      `${NEXT}-drop-voucher-notes`,
    ]);
    expect(backups).toEqual([`backup_${NEXT}_vouchers:true`]);
    const copied = await sql<{ notes: string }>`SELECT notes FROM ${sql.table(`backup_${NEXT}_vouchers`)} WHERE voucher_number = 'RCV-BACKUP-1'`.execute(t.kysely);
    expect(copied.rows).toEqual([{ notes: 'ملاحظة قديمة' }]);
    const columns = await sql<{ name: string }>`
      SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'vouchers'
    `.execute(t.kysely);
    expect(columns.rows.map((c) => c.name)).not.toContain('notes');
  });

  it('does not run a destructive migration whose copy fails', async () => {
    // A database of its own: Kysely refuses a list that lacks a migration it already ran.
    const fresh = await createTestDatabase<Database>(requireServer());
    try {
      const copyFails: Record<string, MizanMigration> = {
        ...MIGRATIONS,
        [`${NEXT}-copy-fails`]: {
          destructive: { tables: ['no_such_table'] },
          up: async (db) => void (await sql`CREATE TABLE ran_without_copy (n INT)`.execute(db)),
        },
      };
      await expect(migrateToLatest(fresh.kysely, { migrations: copyFails })).rejects.toThrow(new RegExp(`Migration ${NEXT}-copy-fails failed`));
      expect(await tableCount(fresh.kysely, 'ran_without_copy')).toBe(0);
      expect(await pendingMigrations(fresh.kysely, { migrations: copyFails })).toEqual([`${NEXT}-copy-fails`]);
    } finally {
      await fresh.drop();
    }
  });
});

describe.skipIf(!server)('the built-in start-up of server/src/main.ts (R3.5)', () => {
  let t: TestDatabase<Database>;

  beforeAll(async () => {
    if (!server) throw new Error('no database server');
    t = await createTestDatabase<Database>(server);
  });
  afterAll(async () => {
    await t?.drop();
  });

  it('migrates an empty database, then answers', async () => {
    const port = 40_000 + Math.floor(Math.random() * 10_000);
    const tsxCli = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
    const child = spawn(process.execPath, [tsxCli, 'server/src/main.ts'], {
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SETUP_TOKEN: 'boot-test-token-0123456789',
        DB_NAME: t.name,
        PORT: String(port),
        // Errors only, kept below: when the server never answers, they say why (CI, 2026-12-04).
        LOG_LEVEL: 'error',
        VITEST: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const keep = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-4000);
    };
    child.stdout?.on('data', keep);
    child.stderr?.on('data', keep);
    try {
      let health: { status: number; body: unknown } | undefined;
      for (let i = 0; i < 120 && !health; i++) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
          health = { status: res.status, body: await res.json() };
        } catch {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      expect(health, `the server never answered; its last output:\n${output || '(nothing)'}`).toEqual({ status: 200, body: { data: { status: 'ok', commit: 'dev', built_at: null } } });
      expect(await pendingMigrations(t.kysely)).toEqual([]);
      const status = await fetch(`http://127.0.0.1:${port}/api/v1/auth/status`);
      expect(await status.json()).toEqual({ data: { hasUsers: false, setupTokenRequired: true } });
    } finally {
      child.kill();
    }
  }, 90_000);
});
