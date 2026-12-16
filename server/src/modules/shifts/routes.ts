import { Router } from 'express';
import { pageMeta } from '../../../../shared/schemas/pagination.ts';
import { parseShiftFilter } from '../../../../shared/schemas/shifts.ts';
import { actorOf, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { pageFrom, sendData, sendList } from '../../shared/respond.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import * as service from './service.ts';

/**
 * Shifts (owner, 2026-12-16). Whoever sells opens and closes the drawer's
 * shift (shifts.operate); the branch manager reviews them and records cash
 * taken out or put in (shifts.manage).
 */
type Body = Record<string, unknown>;

export function createShiftsRouter(): Router {
  const router = Router();
  const operate = [requireAuth(), requirePermission('shifts.operate')];
  const manage = [requireAuth(), requirePermission('shifts.manage')];

  // Before /:id. The open shift or null; its figures only for shifts.manage (the blind count).
  router.get('/api/v1/shifts/current', ...operate, async (_req, res) => {
    sendData(res, await service.reads.current(actorOf(res).user));
  });

  router.post('/api/v1/shifts', ...operate, async (req, res) => {
    const id = await service.openShift(req.body as Body, actorOf(res));
    sendData(res, await service.reads.details(id, service.canManage(actorOf(res).user)), 201);
  });

  // The answer is the shift report, with the difference: the count is in by now.
  router.post('/api/v1/shifts/:id/close', ...operate, async (req, res) => {
    const id = await service.closeShift(Number(req.params.id), req.body as Body, actorOf(res));
    sendData(res, await service.reads.details(id));
  });

  router.get('/api/v1/shifts', ...manage, async (req, res) => {
    const filter = valueOrThrow(parseShiftFilter(req.query as Body));
    const page = pageFrom(req);
    sendList(res, await service.reads.page(filter, page), pageMeta(page, await service.reads.count(filter)));
  });

  router.get('/api/v1/shifts/:id', ...manage, async (req, res) => {
    sendData(res, await service.reads.details(Number(req.params.id)));
  });

  router.post('/api/v1/shifts/:id/cash-movements', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.addCashMovement(id, req.body as Body, actorOf(res));
    sendData(res, await service.reads.details(id), 201);
  });

  router.patch('/api/v1/shifts/:id', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.updateShift(id, req.body as Body, actorOf(res));
    sendData(res, await service.reads.details(id));
  });

  return router;
}
