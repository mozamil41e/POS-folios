import type { Transaction } from 'kysely';
import { isDeadlock } from './errors.ts';
import { kysely, type Database } from './kysely.ts';

/**
 * Transactions (R2.3; on MySQL / MariaDB since R3.3).
 *
 * Each transaction holds one pooled connection of its own, so requests run
 * side by side (the SQLite guard that answered 503 SERVER_BUSY is gone).
 * What makes concurrent writes safe is locking, not ordering:
 *
 *   Inside a transaction, every row read that decides a write is read with
 *   FOR UPDATE (stock, a voucher's status, an existing credit note...). A
 *   plain read in InnoDB's REPEATABLE READ may see the data as it was when
 *   the transaction first read anything, which can be before another
 *   transaction committed.
 *
 * The body contains database work only: slow or real asynchronous work
 * (password hashing, HTTP calls, timers) happens before. That keeps locks
 * short and makes the body safe to run again: when InnoDB picks this
 * transaction as a deadlock victim it has rolled everything back, and the
 * whole body is retried (twice at most). Do not nest: pass `trx` down.
 */
const MAX_ATTEMPTS = 3;

export async function withTransaction<T>(work: (trx: Transaction<Database>) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await kysely.transaction().execute(work);
    } catch (err) {
      if (attempt < MAX_ATTEMPTS && isDeadlock(err)) continue;
      throw err;
    }
  }
}
