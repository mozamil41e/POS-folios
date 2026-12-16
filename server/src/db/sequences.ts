import { sql } from 'kysely';
import { riyadhYear } from '../../../shared/dates.ts';
import type { Executor } from './kysely.ts';

/**
 * Yearly document numbers (R1.8), e.g. PO-2026-00042: one counter per type
 * and Riyadh year in document_sequences.
 *
 * On MySQL / MariaDB (R3.3) the increment is one atomic statement: the row is
 * created at 1 or raised by 1, and LAST_INSERT_ID(expr) hands the new value
 * back on this connection. Two documents saved at the same moment always get
 * different numbers. Call it with the `trx` of the transaction that saves the
 * document: a failed save rolls the number back, and both statements must run
 * on the same connection (refused otherwise).
 */
/**
 * PRD: a production batch (owner, 2026-12-13, stage B); WST: stock thrown away
 * (2026-12-14, stage C); SHF: a shift (2026-12-16).
 */
export type DocumentType = 'INV' | 'CN' | 'PO' | 'RCV' | 'PAY' | 'PRD' | 'WST' | 'SHF';

export function formatDocumentNumber(type: DocumentType, year: number, value: number): string {
  return `${type}-${year}-${String(value).padStart(5, '0')}`;
}

export async function nextDocumentNumber(q: Executor, type: DocumentType, date: Date = new Date()): Promise<string> {
  if (!q.isTransaction) throw new Error('nextDocumentNumber() needs the trx of the document being saved.');
  const year = riyadhYear(date);
  // last_value is a reserved word in MySQL 8+; sql.ref() quotes it.
  await q
    .insertInto('document_sequences')
    .values({ doc_type: type, period_year: year, last_value: sql<number>`LAST_INSERT_ID(1)` })
    .onDuplicateKeyUpdate({ last_value: sql<number>`LAST_INSERT_ID(${sql.ref('last_value')} + 1)` })
    .execute();
  const { rows } = await sql<{ value: number }>`SELECT LAST_INSERT_ID() AS value`.execute(q);
  return formatDocumentNumber(type, year, Number(rows[0]?.value));
}
