import { Router } from 'express';
import { parseAuditFilter } from '../../../../shared/schemas/audit.ts';
import { pageMeta } from '../../../../shared/schemas/pagination.ts';
import { requireAuth, requirePermission } from '../../middleware/auth.ts';
import { pageFrom, sendList } from '../../shared/respond.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import * as service from './service.ts';

/**
 * The audit log, read only (R3.4): GET /api/v1/audit-logs, newest first,
 * paged and filtered (shared/schemas/audit.ts). Needs audit.view, which the
 * administrator role always has; there is no route that changes the log.
 */
export function createAuditRouter(): Router {
  const router = Router();

  router.get('/api/v1/audit-logs', requireAuth(), requirePermission('audit.view'), async (req, res) => {
    const page = pageFrom(req);
    const filter = valueOrThrow(parseAuditFilter(req.query as Record<string, unknown>));
    sendList(res, await service.reads.page(filter, page), pageMeta(page, await service.reads.count(filter)));
  });

  return router;
}
