import { Router } from 'express';
import { actorOf, requireAuth, requireCanView, requirePermission } from '../../middleware/auth.ts';
import { pageMeta } from '../../../../shared/schemas/pagination.ts';
import { parsePurchaseFilter } from '../../../../shared/schemas/purchase-list.ts';
import { NotFoundError } from '../../shared/errors.ts';
import { pageFrom, sendAll, sendData, sendList, sendScoped } from '../../shared/respond.ts';
import { valueOrThrow } from '../../shared/validation.ts';
import { lists as inventoryLists } from '../inventory/service.ts';
import * as service from './service.ts';

/**
 * Purchases module routes (R2.4b). Same paths and response shapes as the
 * legacy routes; the list itself comes with /api/bootstrap. Product cost
 * prices in the response follow the reader's permissions (sendScoped).
 */
type Body = Record<string, unknown>;

export function createPurchasesRouter(): Router {
  const router = Router();
  const manage = [requireAuth(), requirePermission('purchases.manage')];

  router.post('/api/purchases', ...manage, async (req, res) => {
    const id = await service.createPurchase(req.body as Body, actorOf(res));
    const purchases = await service.lists.purchases();
    sendScoped(res.status(201), {
      purchase: purchases.find((p) => p.id === id),
      purchases,
      products: await inventoryLists.products(),
      movements: await inventoryLists.movements(),
    });
  });

  router.post('/api/purchases/:id/pay', ...manage, async (req, res) => {
    await service.payPurchase(Number(req.params.id), req.body as Body, actorOf(res));
    sendScoped(res, { purchases: await service.lists.purchases() });
  });

  // A void changes the purchase, the stock and the movements (owner, 2026-12-12): the screen gets all three back.
  router.post('/api/purchases/:id/void', ...manage, async (req, res) => {
    await service.voidPurchase(Number(req.params.id), req.body as Body, actorOf(res));
    sendScoped(res, {
      purchases: await service.lists.purchases(),
      products: await inventoryLists.products(),
      movements: await inventoryLists.movements(),
    });
  });

  // ------------------------------------------------ API v1 reads (R2.5b)
  const view = [requireAuth(), requireCanView('purchases')];

  // Filters (owner, 2026-12-15): q, from, to, status; the purchases screen pages through them.
  router.get('/api/v1/purchases', ...view, async (req, res) => {
    const page = pageFrom(req);
    const filter = valueOrThrow(parsePurchaseFilter(req.query as Record<string, unknown>));
    const { rows, total } = await service.reads.page(page, filter);
    sendList(res, rows, pageMeta(page, total));
  });

  // The screen's figures: what the same filters keep, added up. Before /:id, which would take "summary" for an id.
  router.get('/api/v1/purchases/summary', ...view, async (req, res) => {
    const filter = valueOrThrow(parsePurchaseFilter(req.query as Record<string, unknown>));
    sendData(res, await service.reads.summary(filter));
  });

  // The suppliers tab: each supplier's invoices, all of them.
  router.get('/api/v1/purchases/by-supplier', ...view, async (_req, res) => {
    sendAll(res, await service.reads.bySupplier());
  });

  router.get('/api/v1/purchases/:id', ...view, async (req, res) => {
    const purchase = await service.reads.one(Number(req.params.id));
    if (!purchase) throw new NotFoundError('PURCHASE_NOT_FOUND', 'Purchase invoice not found.');
    sendData(res, purchase);
  });

  // ----------------------------------------------- API v1 writes (R2.5c)
  // Each answers with the affected purchase (and its lines) only.
  router.post('/api/v1/purchases', ...manage, async (req, res) => {
    const id = await service.createPurchase(req.body as Body, actorOf(res));
    sendData(res, await service.reads.one(id), 201);
  });

  router.post('/api/v1/purchases/:id/payments', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.payPurchase(id, req.body as Body, actorOf(res));
    sendData(res, await service.reads.one(id));
  });

  router.post('/api/v1/purchases/:id/void', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.voidPurchase(id, req.body as Body, actorOf(res));
    sendData(res, await service.reads.one(id));
  });

  return router;
}
