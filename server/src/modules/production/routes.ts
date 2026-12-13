import { Router, type Response } from 'express';
import { actorOf, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { pageMeta } from '../../../../shared/schemas/pagination.ts';
import type { ProductionBatch } from '../../../../shared/types.ts';
import { pageFrom, sendData, sendList, sendScoped } from '../../shared/respond.ts';
import { NotFoundError } from '../../shared/errors.ts';
import { lists as inventoryLists } from '../inventory/service.ts';
import * as service from './service.ts';

/**
 * Recipes and production batches (owner, 2026-12-13, stage B), all under
 * production.manage (decision 3a). Costs follow the reader's permissions
 * (D11): a kitchen user sees quantities, not what they cost.
 */
type Body = Record<string, unknown>;

const batchNotFound = () => new NotFoundError('PRODUCTION_BATCH_NOT_FOUND', 'Production batch not found.');

/** A batch as the reader may see it, or 404. */
function shown(res: Response, batch: ProductionBatch | undefined): ProductionBatch {
  if (!batch) throw batchNotFound();
  return service.scopedBatch(batch, actorOf(res).user);
}

export function createProductionRouter(): Router {
  const router = Router();
  const manage = [requireAuth(), requirePermission('production.manage')];

  // ------------------------------------------------------------ the screen
  // A batch changes the stock of its product and ingredients: the screen gets them back.
  router.post('/api/production-batches', ...manage, async (req, res) => {
    const id = await service.createBatch(req.body as Body, actorOf(res));
    const batch = shown(res, await service.reads.one(id));
    sendScoped(res.status(201), { batch, products: await inventoryLists.products(), movements: await inventoryLists.movements() });
  });

  router.post('/api/production-batches/:id/void', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.voidBatch(id, req.body as Body, actorOf(res));
    const batch = shown(res, await service.reads.one(id));
    sendScoped(res, { batch, products: await inventoryLists.products(), movements: await inventoryLists.movements() });
  });

  // ---------------------------------------------------------------- API v1
  router.get('/api/v1/recipes', ...manage, async (_req, res) => {
    sendData(res, await service.reads.recipes());
  });

  router.put('/api/v1/products/:id/recipe', ...manage, async (req, res) => {
    sendData(res, await service.saveRecipe(Number(req.params.id), req.body as Body, actorOf(res)));
  });

  router.get('/api/v1/production-batches', ...manage, async (req, res) => {
    const page = pageFrom(req);
    const user = actorOf(res).user;
    const rows = (await service.reads.page(page)).map((b) => service.scopedBatch(b, user));
    sendList(res, rows, pageMeta(page, await service.reads.count()));
  });

  router.get('/api/v1/production-batches/:id', ...manage, async (req, res) => {
    sendData(res, shown(res, await service.reads.one(Number(req.params.id))));
  });

  router.post('/api/v1/production-batches', ...manage, async (req, res) => {
    const id = await service.createBatch(req.body as Body, actorOf(res));
    sendData(res, shown(res, await service.reads.one(id)), 201);
  });

  router.post('/api/v1/production-batches/:id/void', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.voidBatch(id, req.body as Body, actorOf(res));
    sendData(res, shown(res, await service.reads.one(id)));
  });

  return router;
}
