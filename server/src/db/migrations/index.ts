import type { Migration } from 'kysely/migration';
import * as m001 from './001-schema-v1.ts';
import * as m002 from './002-default-data.ts';
import * as m003 from './003-audit-trail.ts';
import * as m004 from './004-seller-snapshot.ts';
import * as m005 from './005-settings-logo.ts';
import * as m006 from './006-product-kind.ts';
import * as m007 from './007-product-images.ts';
import * as m008 from './008-receipt-options.ts';
import * as m009 from './009-purchase-void.ts';
import * as m010 from './010-product-order.ts';
import * as m011 from './011-units.ts';
import * as m012 from './012-purchase-units.ts';
import * as m013 from './013-recipes.ts';
import * as m014 from './014-production.ts';
import * as m015 from './015-waste.ts';
import * as m016 from './016-order-type.ts';
import * as m017 from './017-shifts.ts';
import * as m018 from './018-shift-midnight-close.ts';

/**
 * A migration of this project (R3.5): Kysely's up/down, plus `destructive`
 * when it removes or rewrites data. Such a migration needs the owner's
 * approval (CLAUDE.md §10), and the tables it lists are copied inside the
 * database just before it runs (server/src/db/migrate.ts).
 */
export interface MizanMigration extends Migration {
  readonly destructive?: { readonly tables: readonly string[] };
}

/**
 * Every migration, in order (R3.2). Listed in code rather than read from a
 * folder at run time: the server is bundled into one server.js, and
 * production does not run .ts files. A new migration gets the next number
 * (its name starts with it) and a line here; an applied migration is never
 * edited, only followed by a new one.
 */
export const MIGRATIONS: Record<string, MizanMigration> = {
  '001-schema-v1': m001,
  '002-default-data': m002,
  '003-audit-trail': m003,
  '004-seller-snapshot': m004,
  '005-settings-logo': m005,
  '006-product-kind': m006,
  '007-product-images': m007,
  '008-receipt-options': m008,
  '009-purchase-void': m009,
  '010-product-order': m010,
  '011-units': m011,
  '012-purchase-units': m012,
  '013-recipes': m013,
  '014-production': m014,
  '015-waste': m015,
  '016-order-type': m016,
  '017-shifts': m017,
  '018-shift-midnight-close': m018,
};
