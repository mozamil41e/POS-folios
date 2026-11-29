/**
 * MySQL / MariaDB error codes the code reacts to (R3.3). mysql2 puts the
 * server's code on the error object; both engines use the same numbers.
 */
interface DriverError {
  code?: unknown;
  errno?: unknown;
  sqlMessage?: unknown;
}

const asDriverError = (err: unknown): DriverError => (typeof err === 'object' && err !== null ? (err as DriverError) : {});

/** A UNIQUE or PRIMARY KEY was violated; with `key`, only that index. */
export function isDuplicateKey(err: unknown, key?: string): boolean {
  const e = asDriverError(err);
  if (e.code !== 'ER_DUP_ENTRY' && e.errno !== 1062) return false;
  return key === undefined || (typeof e.sqlMessage === 'string' && e.sqlMessage.includes(key));
}

/** A foreign key refused to delete a row that other rows still point at. */
export const isRowReferenced = (err: unknown): boolean => {
  const e = asDriverError(err);
  return e.code === 'ER_ROW_IS_REFERENCED_2' || e.errno === 1451;
};

/** InnoDB chose this transaction as a deadlock victim and rolled it back. */
export const isDeadlock = (err: unknown): boolean => {
  const e = asDriverError(err);
  return e.code === 'ER_LOCK_DEADLOCK' || e.errno === 1213;
};

/** A row stayed locked longer than innodb_lock_wait_timeout. */
export const isLockTimeout = (err: unknown): boolean => {
  const e = asDriverError(err);
  return e.code === 'ER_LOCK_WAIT_TIMEOUT' || e.errno === 1205;
};
