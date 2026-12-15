import { AUDIT_ACTIONS } from '../../../../shared/constants.ts';
import { RIYADH_UTC_OFFSET_MS } from '../../../../shared/dates.ts';
import type { BackupStatus } from '../../../../shared/types.ts';
import { appDatabase } from '../../db/kysely.ts';
import { withTransaction } from '../../db/transaction.ts';
import { ConflictError } from '../../shared/errors.ts';
import { recordAudit, reads, type Actor } from '../audit/service.ts';
import { dumpDatabase, type DumpOptions } from './dump.ts';

/**
 * Backups downloaded from the settings (R8.6, owner 2026-12-06): the whole
 * database as one gzipped SQL file (dump.ts). Each one is recorded in the
 * audit log, which is also where the settings read the latest one from: no
 * table of its own.
 */

export interface Backup {
  filename: string;
  gzip: Buffer;
  tables: number;
  rows: number;
}

/** One backup at a time: a second click waits for the first instead of reading the database twice. */
let inProgress = false;

/** rahmapoint-backup-2026-12-06-2215.sql.gz: the Riyadh day and time it was made. */
export function backupFileName(at: Date): string {
  const riyadh = new Date(at.getTime() + RIYADH_UTC_OFFSET_MS).toISOString();
  return `rahmapoint-backup-${riyadh.slice(0, 10)}-${riyadh.slice(11, 13)}${riyadh.slice(14, 16)}.sql.gz`;
}

export async function createBackup(actor: Actor, options: DumpOptions = {}): Promise<Backup> {
  if (inProgress) throw new ConflictError('BACKUP_IN_PROGRESS', 'A backup is being made. Try again in a minute.');
  inProgress = true;
  try {
    const at = new Date();
    const dump = await dumpDatabase(appDatabase, options);
    const filename = backupFileName(at);
    await withTransaction((trx) =>
      recordAudit(trx, actor, {
        action: AUDIT_ACTIONS.BACKUP_DOWNLOAD,
        entityId: null,
        entityRef: filename,
        details: { tables: dump.tables, rows: dump.rows, bytes: dump.gzip.length },
      }, at.toISOString())
    );
    return { filename, ...dump };
  } finally {
    inProgress = false;
  }
}

const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** The latest backup downloaded, from the audit log. */
export async function backupStatus(): Promise<BackupStatus> {
  const [latest] = await reads.page({ action: AUDIT_ACTIONS.BACKUP_DOWNLOAD }, { page: 1, pageSize: 1, offset: 0 });
  if (!latest) return { latest: null };
  return {
    latest: {
      at: latest.created_at,
      user_name: latest.user_name,
      file: latest.entity_ref,
      bytes: count(latest.details.bytes),
      tables: count(latest.details.tables),
      rows: count(latest.details.rows),
    },
  };
}
