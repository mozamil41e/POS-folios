import { once } from 'node:events';
import { createGzip } from 'node:zlib';
import { createConnection, escape, escapeId, type Connection } from 'mysql2';
import type { DatabaseConfig } from '../../config/env.ts';
import { allowsPublicKeyRetrieval } from '../../db/mysql.ts';

/**
 * The whole database as one SQL file, gzipped (R8.6, owner 2026-12-06: a
 * "download backup" button in the settings, no setup and no passwords). The
 * file is what phpMyAdmin's Import takes: every table dropped, created as
 * SHOW CREATE TABLE gives it and filled again (docs/BACKUP_RESTORE.md).
 *
 * - One moment for every table: the rows are read inside one transaction
 *   started WITH CONSISTENT SNAPSHOT, which locks nothing, so the till keeps
 *   selling while the file is made, and a sale made meanwhile is either
 *   wholly in the file or not at all.
 * - Values exactly as stored: its own connection reads every value as the
 *   server's text (no number or date conversion, unlike the app's pool), and
 *   binary columns (the logo) as hex.
 * - Sessions, sign-in attempts and idempotency keys keep their tables but not
 *   their rows: short-lived, and the sessions hold token hashes. After a
 *   restore everyone signs in again.
 * mysqldump is not used: it is not known to exist on Hostinger's servers.
 */

/** Tables whose structure is backed up but not their rows. */
export const TABLES_WITHOUT_ROWS: ReadonlySet<string> = new Set(['user_sessions', 'login_attempts', 'idempotency_keys']);

/** Read as hex and written back as X'...'. */
const BINARY_TYPES = new Set(['binary', 'varbinary', 'tinyblob', 'blob', 'mediumblob', 'longblob']);

/** Read as the server's text and written back as a quoted string. */
const TEXT_TYPES = new Set([
  'char',
  'varchar',
  'tinytext',
  'text',
  'mediumtext',
  'longtext',
  'json',
  'enum',
  'set',
  'tinyint',
  'smallint',
  'mediumint',
  'int',
  'bigint',
  'decimal',
  'float',
  'double',
  'date',
  'datetime',
  'timestamp',
  'time',
  'year',
]);

/** A generated column is computed by the server, never inserted (DEFAULT_GENERATED is a default, not one of them). */
const GENERATED = /\b(VIRTUAL|STORED|PERSISTENT) GENERATED\b/i;

/** INSERT statements stay small enough for any server's max_allowed_packet and for phpMyAdmin. */
const STATEMENT_CHARS = 256 * 1024;

/** Text is gzipped in pieces of this size. */
const GZIP_PIECE_CHARS = 64 * 1024;

export interface DatabaseDump {
  /** The SQL file, gzipped. */
  gzip: Buffer;
  tables: number;
  rows: number;
}

export interface DumpOptions {
  /** Runs once the snapshot is taken, before any row is read (tests: a sale made meanwhile). */
  onSnapshot?: () => Promise<void>;
}

interface Column {
  name: string;
  binary: boolean;
}

type Row = Array<string | null>;

/** Every value as the bytes the server sent, read as UTF-8 (the connection's character set): nothing converted. */
const asServerText = (field: { buffer: () => Buffer | null }) => {
  const bytes = field.buffer();
  return bytes === null ? null : bytes.toString('utf8');
};

function query(connection: Connection, statement: string): Promise<Row[]> {
  return new Promise((resolve, reject) => {
    connection.query(statement, (err, rows) => (err ? reject(err) : resolve(rows as Row[])));
  });
}

/** The SQL text, gzipped as it is written. */
class GzipText {
  readonly #gzip = createGzip();
  readonly #chunks: Buffer[] = [];
  #pending = '';

  constructor() {
    this.#gzip.on('data', (chunk: Buffer) => this.#chunks.push(chunk));
  }

  async write(text: string): Promise<void> {
    this.#pending += text;
    if (this.#pending.length >= GZIP_PIECE_CHARS) await this.#flush();
  }

  async #flush(): Promise<void> {
    const ready = this.#gzip.write(this.#pending);
    this.#pending = '';
    if (!ready) await once(this.#gzip, 'drain');
  }

  async end(): Promise<Buffer> {
    if (this.#pending) await this.#flush();
    const ended = once(this.#gzip, 'end');
    this.#gzip.end();
    await ended;
    return Buffer.concat(this.#chunks);
  }
}

async function columnsByTable(connection: Connection): Promise<Map<string, Column[]>> {
  const rows = await query(
    connection,
    `SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE, EXTRA, ORDINAL_POSITION
       FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()`
  );
  const byTable = new Map<string, Array<Column & { position: number }>>();
  for (const [table, name, type, extra, position] of rows) {
    if (table === null || name === null) continue;
    if (GENERATED.test(extra ?? '')) continue;
    const dataType = (type ?? '').toLowerCase();
    if (!BINARY_TYPES.has(dataType) && !TEXT_TYPES.has(dataType)) {
      // A new kind of column must be handled here first, or the backup would not give it back.
      throw new Error(`Backup: ${table}.${name} has the type ${dataType}, which the backup does not handle.`);
    }
    const list = byTable.get(table) ?? [];
    list.push({ name, binary: BINARY_TYPES.has(dataType), position: Number(position) });
    byTable.set(table, list);
  }
  // Sorted here, not in SQL: MariaDB orders information_schema names differently.
  return new Map([...byTable].map(([table, list]) => [table, list.sort((a, b) => a.position - b.position)]));
}

function valueSql(value: string | null, binary: boolean): string {
  if (value === null) return 'NULL';
  return binary ? `X'${value}'` : escape(value);
}

/** Writes the table's rows as INSERT statements of at most STATEMENT_CHARS; returns how many. */
async function writeRows(connection: Connection, table: string, columns: Column[], out: GzipText): Promise<number> {
  const select = columns.map((c) => (c.binary ? `HEX(${escapeId(c.name)})` : escapeId(c.name))).join(', ');
  const insert = `INSERT INTO ${escapeId(table)} (${columns.map((c) => escapeId(c.name)).join(', ')}) VALUES\n`;
  let statement = '';
  let rows = 0;
  for await (const row of connection.query(`SELECT ${select} FROM ${escapeId(table)}`).stream({ highWaterMark: 256 })) {
    const values = (row as Row).map((value, i) => valueSql(value, columns[i].binary));
    const tuple = `(${values.join(', ')})`;
    if (statement && statement.length + tuple.length > STATEMENT_CHARS) {
      await out.write(`${statement};\n`);
      statement = '';
    }
    statement = statement ? `${statement},\n${tuple}` : `${insert}${tuple}`;
    rows += 1;
  }
  if (statement) await out.write(`${statement};\n`);
  return rows;
}

/** The database the app uses, as one gzipped SQL file. Reads only. */
export async function dumpDatabase(database: DatabaseConfig, options: DumpOptions = {}): Promise<DatabaseDump> {
  const connection = createConnection({
    // The same rule as the app's pool (mysql2 3.26.0): the key only from this machine, never in production.
    allowPublicKeyRetrieval: allowsPublicKeyRetrieval(database.host, process.env.NODE_ENV),
    host: database.host,
    port: database.port,
    user: database.user,
    password: database.password,
    database: database.name,
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z',
    rowsAsArray: true,
    typeCast: asServerText,
  });
  try {
    await query(connection, "SET time_zone = '+00:00'");
    await query(connection, 'SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    await query(connection, 'START TRANSACTION WITH CONSISTENT SNAPSHOT');
    await options.onSnapshot?.();

    const [[version]] = await query(connection, 'SELECT VERSION()');
    const tableRows = await query(
      connection,
      "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'"
    );
    const tables = tableRows.map(([name]) => name ?? '').filter(Boolean).sort();
    const columns = await columnsByTable(connection);

    const out = new GzipText();
    await out.write(
      [
        '-- RahmaPoint backup (R8.6).',
        `-- Made ${new Date().toISOString()} (UTC) from ${version ?? 'an unknown server'}.`,
        '-- Restore: phpMyAdmin > the database > Import (docs/BACKUP_RESTORE.md).',
        '-- Every table below is dropped and created again. The last line says the backup is complete.',
        '',
        'SET NAMES utf8mb4;',
        "SET time_zone = '+00:00';",
        "SET SQL_MODE = 'NO_AUTO_VALUE_ON_ZERO,STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION';",
        'SET FOREIGN_KEY_CHECKS = 0;',
        '',
      ].join('\n')
    );

    let rows = 0;
    for (const table of tables) {
      const [[, createTable]] = await query(connection, `SHOW CREATE TABLE ${escapeId(table)}`);
      await out.write(`\n-- Table ${table}\nDROP TABLE IF EXISTS ${escapeId(table)};\n${createTable};\n`);
      if (TABLES_WITHOUT_ROWS.has(table)) continue;
      rows += await writeRows(connection, table, columns.get(table) ?? [], out);
    }
    await query(connection, 'COMMIT');

    await out.write(`\nSET FOREIGN_KEY_CHECKS = 1;\n-- RahmaPoint backup complete: ${tables.length} tables, ${rows} rows.\n`);
    const dump = { gzip: await out.end(), tables: tables.length, rows };
    connection.end();
    return dump;
  } catch (err) {
    // A query may still be running (a row stream stopped half way): close at once.
    connection.destroy();
    throw err;
  }
}
