import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig, type AppConfig } from './config/env.ts';
import { serveBuiltUi } from './ui.ts';

/**
 * Server entry point (R2.1). `npm run dev` runs this file with tsx (Vite dev
 * server); `npm run build` bundles it into server.js at the repository root,
 * which Hostinger starts. Validates the environment before anything else.
 */
const currentFile = fileURLToPath(import.meta.url);
const compiledEntry =
  path.basename(currentFile) === 'server.js' || path.basename(process.argv[1] || '') === 'server.js';

function readConfig(): AppConfig {
  try {
    return loadConfig(process.env, { compiledEntry });
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`RahmaPoint cannot start.\n${err.message}`);
      process.exit(1);
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const config = readConfig();
  // Imported only after the check: loading the app opens the database pool.
  const { createApp } = await import('./app.ts');
  const { app, logger, errorHandler } = createApp({ config });

  // The database must answer and its schema be current before the first
  // request: the pending migrations run here (R3.5); a failure stops the start.
  const { prepareDatabase } = await import('./db/startup.ts');
  const { kysely } = await import('./db/kysely.ts');
  try {
    await prepareDatabase(kysely, { logger });
  } catch (err) {
    logger.fatal({ err }, 'database not ready');
    console.error(`RahmaPoint cannot start: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  // Last-resort safety net (R1.5): a stray rejected promise is logged, not fatal.
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled rejection');
  });

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const candidates = [path.resolve(path.dirname(currentFile), 'dist'), path.resolve(process.cwd(), 'dist')];
    const distDir = candidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? candidates[0];
    serveBuiltUi(app, distDir);
  }

  // Also covers the UI routes registered above.
  app.use(errorHandler);

  app.listen(config.port, '0.0.0.0', (error?: Error) => {
    if (error) {
      logger.fatal({ err: error, port: config.port }, 'cannot listen');
      process.exit(1);
    }
    logger.info({ port: config.port, production: config.isProduction }, 'RahmaPoint server running');
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
