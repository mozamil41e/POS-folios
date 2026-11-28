import { defineConfig } from 'vitest/config';

// API tests (tests/api) run in Node against the real Express app (createApp in
// server/src/app.ts), each test file on a MySQL / MariaDB database of its own,
// created and dropped by tests/helpers/app.ts (R3.3). The server comes from
// the DB_* variables; server/src/db/kysely.ts refuses any database not named
// mizan_test_* while NODE_ENV=test, so the development database is never
// touched. UI tests (tests/ui/*.test.tsx) opt into a browser DOM per file with
// a `// @vitest-environment jsdom` comment.
// Run them with `npm test` (scripts/run-vitest.mjs normalises the Windows
// drive-letter casing before Vitest starts).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    pool: 'forks',
    testTimeout: 20_000,
    // Creating a database and running the migrations takes a few seconds.
    hookTimeout: 60_000,
  },
});
