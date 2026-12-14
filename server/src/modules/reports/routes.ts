import { Router } from 'express';
import { canViewCost } from '../../../../shared/permissions.ts';
import { parseReportPeriod, parseReportQuery, parseReportRange } from '../../../../shared/schemas/reports.ts';
import type { AuthUser } from '../../../../shared/types.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { sendData } from '../../shared/respond.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { FINANCIAL_REPORT_NAMES, financialReports } from './financial-reports.ts';
import { MOVEMENT_REPORT_NAMES, movementReports } from './movement-reports.ts';
import { PRODUCTION_REPORT_NAMES, productionReports } from './production-reports.ts';
import { PURCHASE_REPORT_NAMES, purchaseReports } from './purchase-reports.ts';
import { SALES_REPORT_NAMES, salesReports } from './sales-reports.ts';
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

  // The reports screen's sales and returns reports (R6.1b, 2026-12-05):
  // ?from=&to= optional (none: every document), same access as the summary.
  for (const name of SALES_REPORT_NAMES) {
    router.get(`/api/v1/reports/${name}`, requireAuth(), requirePermission('reports.view'), async (req, res) => {
      const period = valueOrThrow(parseReportPeriod(req.query as Record<string, unknown>));
      const user = res.locals.authUser as AuthUser;
      sendData(res, await salesReports[name](period, canViewCost(user)));
    });
  }

  // The purchases, suppliers and vouchers reports (R6.1c, 2026-12-05), the same way.
  for (const name of PURCHASE_REPORT_NAMES) {
    router.get(`/api/v1/reports/${name}`, requireAuth(), requirePermission('reports.view'), async (req, res) => {
      const period = valueOrThrow(parseReportPeriod(req.query as Record<string, unknown>));
      sendData(res, await purchaseReports[name](period));
    });
  }

  // The stock movement reports (R6.1d, 2026-12-05): the period, and product_id
  // for the one product an item's operations are about.
  for (const name of MOVEMENT_REPORT_NAMES) {
    router.get(`/api/v1/reports/${name}`, requireAuth(), requirePermission('reports.view'), async (req, res) => {
      const query = valueOrThrow(parseReportQuery(req.query as Record<string, unknown>));
      const user = res.locals.authUser as AuthUser;
      sendData(res, await movementReports[name](query, canViewCost(user)));
    });
  }

  // The inventory and production reports (stage D, 2026-12-14): the period,
  // and product_id for the purchase lines of one product; the production
  // cost report refuses a user who may not see costs.
  for (const name of PRODUCTION_REPORT_NAMES) {
    router.get(`/api/v1/reports/${name}`, requireAuth(), requirePermission('reports.view'), async (req, res) => {
      const query = valueOrThrow(parseReportQuery(req.query as Record<string, unknown>));
      const user = res.locals.authUser as AuthUser;
      sendData(res, await productionReports[name](query, canViewCost(user)));
    });
  }

  // The financial statements (R6.1e, 2026-12-05), with the rules they always
  // had; the ones that show costs refuse a user who may not see them.
  for (const name of FINANCIAL_REPORT_NAMES) {
    router.get(`/api/v1/reports/${name}`, requireAuth(), requirePermission('reports.view'), async (req, res) => {
      const period = valueOrThrow(parseReportPeriod(req.query as Record<string, unknown>));
      const user = res.locals.authUser as AuthUser;
      sendData(res, await financialReports[name](period, canViewCost(user)));
    });
  }

  return router;
}
