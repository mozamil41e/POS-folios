import { Router } from 'express';
import { canViewCost } from '../../../../shared/permissions.ts';
import { parseReportRange } from '../../../../shared/schemas/reports.ts';
import type { AuthUser } from '../../../../shared/types.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { sendData } from '../../shared/respond.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { salesSummary } from './service.ts';

/**
 * Reports computed by the server (R6.1). The first one (owner, 2026-12-01,
 * before the restaurant opened): GET /api/v1/reports/sales-summary?from=&to=,
 * the period's sales, returns, payments, profit, purchases, vouchers and VAT,
 * from every document. reports.view; the profit only for users who may see
 * costs.
 */
export function createReportsRouter(): Router {
  const router = Router();

  router.get('/api/v1/reports/sales-summary', requireAuth(), requirePermission('reports.view'), async (req, res) => {
    const range = valueOrThrow(parseReportRange(req.query as Record<string, unknown>));
    const user = res.locals.authUser as AuthUser;
    sendData(res, await salesSummary(range, canViewCost(user)));
  });

  return router;
}
