import type { Migration } from 'kysely/migration';
import * as m001 from './001-schema-v1.ts';
import * as m002 from './002-default-data.ts';

/**
 * Every migration, in order (R3.2). Listed in code rather than read from a
 * folder at run time: the server is bundled into one server.js, and
 * production does not run .ts files. A new migration gets the next number and
 * a line here; an applied migration is never edited, only followed by a new one.
 */
export const MIGRATIONS: Record<string, Migration> = {
  '001-schema-v1': m001,
  '002-default-data': m002,
};
