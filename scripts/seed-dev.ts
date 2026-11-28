// Loads the demo workspace into an EMPTY development database (R1.7, H4).
//
//   npm run seed:dev
//
// Production always starts empty and never runs this: the script refuses when
// NODE_ENV=production, and on any database that already holds business data
// (products, invoices, customers, ...). It uses the same MySQL / MariaDB
// database as the server (the DB_* variables, R3.3); run `npm run db:migrate`
// first.
if (process.env.NODE_ENV === 'production') {
  console.error('seed:dev: refusing to load demo data with NODE_ENV=production.');
  process.exit(1);
}

// Imported only after the check: loading kysely.ts opens the database pool.
const { closeDatabase, kysely } = await import('../server/src/db/kysely.ts');
const { prepareDatabase } = await import('../server/src/db/startup.ts');
const { seedDemoData } = await import('../server/src/db/seeds/demo.ts');

let seeded = false;
try {
  await prepareDatabase(kysely);
  seeded = await seedDemoData(kysely);
} catch (err) {
  console.error(`seed:dev: ${err instanceof Error ? err.message : String(err)}`);
  await closeDatabase();
  process.exit(1);
}
await closeDatabase();

if (!seeded) {
  console.error('seed:dev: this database already has business data; nothing was added.');
  process.exit(1);
}
console.log('seed:dev: demo data loaded (products, customers, suppliers, purchases, invoices, vouchers).');
