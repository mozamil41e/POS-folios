import express, { type ErrorRequestHandler, type Express } from 'express';
import { createRateLimiters, resolveTrustProxy, securityHeaders } from '../../src/server/security.ts';
import { loadConfig, type AppConfig } from './config/env.ts';
import { isDeadlock, isDuplicateKey, isLockTimeout } from './db/errors.ts';
import { requireAuth } from './middleware/auth.ts';
import { requireSameOrigin } from './middleware/csrf.ts';
import { configureCookies } from './modules/auth/cookies.ts';
import { createAuditRouter } from './modules/audit/routes.ts';
import { createBackupsRouter } from './modules/backups/routes.ts';
import { createReportsRouter } from './modules/reports/routes.ts';
import { createAuthRouter } from './modules/auth/routes.ts';
import { createHealthRouter } from './modules/health/routes.ts';
import { createPublicInvoiceRouter } from './modules/public-invoice/routes.ts';
import { createWorkspaceRouter } from './modules/workspace/routes.ts';
import { createCustomersRouter } from './modules/customers/routes.ts';
import { createPurchasesRouter } from './modules/purchases/routes.ts';
import { createProductionRouter } from './modules/production/routes.ts';
import { createShiftsRouter } from './modules/shifts/routes.ts';
import { createSalesRouter } from './modules/sales/routes.ts';
import { createSettingsRouter } from './modules/settings/routes.ts';
import { createSuppliersRouter } from './modules/suppliers/routes.ts';
import { createUsersRouter } from './modules/users/routes.ts';
import { createVouchersRouter } from './modules/vouchers/routes.ts';
import { createInventoryRouter } from './modules/inventory/routes.ts';
import { createLogger, type Logger } from './logger.ts';
import { emptyBodyAsObject, noStore, requestId, requestLogger } from './middleware/request.ts';
import { AppError } from './shared/errors.ts';
import { sendError } from './shared/respond.ts';

/**
 * Builds the Express app (R2.1): API routes and the central error handler,
 * without opening a port. main.ts adds the UI (Vite or dist/) and listens;
 * the tests use the app directly.
 */
export interface CreateAppOptions {
  /** Defaults to the validated environment (loadConfig). */
  config?: AppConfig;
  logger?: Logger;
}

export interface MizanApp {
  app: Express;
  config: AppConfig;
  logger: Logger;
  /** Registered after the API; main.ts registers it again after the UI routes. */
  errorHandler: ErrorRequestHandler;
}

/**
 * Every error ends as JSON without stack traces or internals (R1.5). Known
 * errors (AppError, including the input rules) keep their status and code;
 * anything else is logged with the request id and answered as 500 INTERNAL.
 * Express 5 forwards errors from async routes here by itself.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // Under /api/v1 errors use the v1 envelope { error: { code, message, details } }
  // (R2.5); elsewhere the current { error, code, ...details } shape is kept.
  return (err, req, res, next) => {
    const e = err as { type?: string } | null;
    if (e?.type === 'entity.parse.failed') {
      sendError(req, res, 400, 'INVALID_JSON', 'Malformed JSON request body.');
      return;
    }
    if (e?.type === 'entity.too.large') {
      sendError(req, res, 413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.');
      return;
    }
    if (err instanceof AppError) {
      res.set(err.headers);
      sendError(req, res, err.status, err.code, err.message, err.details);
      return;
    }
    // MySQL / MariaDB (R3.3). A duplicate the services did not name (two
    // requests creating the same thing at once) is a conflict, not a crash;
    // a lock held too long, or a deadlock still failing after the retries of
    // withTransaction(), is a busy server: the client may simply try again.
    if (isDuplicateKey(err)) {
      sendError(req, res, 409, 'CONFLICT', 'This record already exists.');
      return;
    }
    if (isLockTimeout(err) || isDeadlock(err)) {
      logger.warn({ reqId: res.locals.requestId as string | undefined, path: req.originalUrl.split('?')[0] }, 'database busy');
      res.setHeader('Retry-After', '1');
      sendError(req, res, 503, 'SERVER_BUSY', 'The server is busy. Please try again.');
      return;
    }

    const reqId = res.locals.requestId as string | undefined;
    logger.error({ err, reqId, method: req.method, path: req.originalUrl.split('?')[0] }, 'unhandled error');
    if (res.headersSent) {
      next(err);
      return;
    }
    sendError(req, res, 500, 'INTERNAL', 'Internal server error.', { requestId: reqId });
  };
}

export function createApp(options: CreateAppOptions = {}): MizanApp {
  const config = options.config ?? loadConfig();
  const logger = options.logger ?? createLogger(config.logLevel);

  const app = express();
  app.disable('x-powered-by');
  // Session cookies (R2.6): Secure and __Host- names in production only, so
  // local http (LAN devices included) keeps working.
  configureCookies(app, config.isProduction);
  // Client IPs come from Hostinger's proxy (X-Forwarded-For); see security.ts (SEC-22).
  app.set('trust proxy', resolveTrustProxy(config.trustProxy, config.isProduction));
  app.use(requestId());
  app.use('/api', requestLogger(logger));
  app.use(securityHeaders);
  // R2.6: API answers are never cached, and a write must come from this
  // site's own pages (CSRF, first layer; requireAuth checks the token).
  app.use('/api', noStore(), requireSameOrigin(logger));
  app.use(express.json({ limit: '2mb' }));
  app.use(emptyBodyAsObject());

  // The modules (R2.4): each route authenticates itself and declares its
  // permission. One set of rate limiters per app.
  const limiters = createRateLimiters();
  app.use(createHealthRouter());
  app.use(createAuthRouter({ config, limiters }));
  app.use(createPublicInvoiceRouter({ limiters }));
  app.use(createWorkspaceRouter());
  app.use(createUsersRouter());
  app.use(createSettingsRouter());
  app.use(createCustomersRouter());
  app.use(createSuppliersRouter());
  app.use(createPurchasesRouter());
  app.use(createProductionRouter());
  app.use(createShiftsRouter());
  app.use(createVouchersRouter());
  app.use(createSalesRouter({ logger }));
  app.use(createInventoryRouter());
  app.use(createAuditRouter());
  app.use(createReportsRouter());
  app.use(createBackupsRouter({ limiters }));
  // Any other /api path: 401 without a session, so strangers cannot probe which
  // routes exist; with a session main.ts answers 404 (as before R2.4), and an
  // unknown /api/v1 path gets the v1 envelope here (R2.5).
  app.use('/api', requireAuth());
  app.use('/api/v1', (req, res) => {
    sendError(req, res, 404, 'NOT_FOUND', 'API route not found.');
  });

  const errorHandler = createErrorHandler(logger);
  app.use(errorHandler);
  return { app, config, logger, errorHandler };
}
