import { Router } from 'express';
import { actorOf, requireAuth, requireCanView, requirePermission } from '../../middleware/auth.ts';
import type { VisibleDataKey } from '../../../../shared/permissions.ts';
import { pageMeta } from '../../../../shared/schemas/pagination.ts';
import { NotFoundError } from '../../shared/errors.ts';
import { pageFrom, scopedFor, sendAll, sendData, sendError, sendList, sendScoped } from '../../shared/respond.ts';
import { importProducts } from './import.ts';
import * as service from './service.ts';

/**
 * Inventory module routes (R2.4a): products, stock movements, categories and
 * the CSV import. Same paths and response shapes as the legacy routes they
 * replace (the UI did not change), plus POST /api/products/import.
 * Each route authenticates itself.
 */
export function createInventoryRouter(): Router {
  const router = Router();
  const auth = requireAuth();
  const manage = [auth, requirePermission('inventory.manage')];
  const { lists } = service;

  // ------------------------------------------------------------ products
  router.post('/api/products/import', ...manage, async (req, res) => {
    const report = await importProducts(req.body as Record<string, unknown>, actorOf(res));
    if (report.dryRun) {
      res.json(report);
      return;
    }
    if (report.imported === 0) {
      res.status(400).json({ error: 'The file has problems; nothing was imported.', code: 'IMPORT_INVALID', ...report });
      return;
    }
    sendScoped(res.status(201), {
      ...report,
      products: await lists.products(),
      categories: await lists.categories(),
      movements: await lists.movements(),
    });
  });

  router.post('/api/products', ...manage, async (req, res) => {
    const id = await service.createProduct(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res.status(201), {
      product: await lists.product(id),
      products: await lists.products(),
      categories: await lists.categories(),
      movements: await lists.movements(),
    });
  });

  // The till's order of the products (owner, 2026-12-12): the screen's answer carries the list.
  router.post('/api/products/order', ...manage, async (req, res) => {
    await service.reorderProducts(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { products: await lists.products() });
  });

  router.put('/api/products/:id', ...manage, async (req, res) => {
    await service.updateProduct(Number(req.params.id), req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { products: await lists.products(), categories: await lists.categories() });
  });

  // Deleted for good only with no records, else 409 PRODUCT_HAS_RECORDS (owner, 2026-12-12).
  router.delete('/api/products/:id', ...manage, async (req, res) => {
    await service.deleteProduct(Number(req.params.id), actorOf(res));
    sendScoped(res, { products: await lists.products(), categories: await lists.categories() });
  });

  // Disabled and enabled again (owner, 2026-12-12); the screen's answer carries the lists.
  for (const [action, active] of [['deactivate', false], ['activate', true]] as const) {
    router.post(`/api/products/:id/${action}`, ...manage, async (req, res) => {
      await service.setProductActive(Number(req.params.id), active, actorOf(res));
      sendScoped(res, { products: await lists.products(), categories: await lists.categories() });
    });
  }

  // ----------------------------------------------------- stock movements
  router.post('/api/inventory/movement', auth, requirePermission('inventory.adjust'), async (req, res) => {
    await service.recordMovement(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { products: await lists.products(), movements: await lists.movements() });
  });

  // Stock thrown away, with its reason (owner, 2026-12-14, stage C; decision C2a: inventory.adjust).
  router.post('/api/inventory/waste', auth, requirePermission('inventory.adjust'), async (req, res) => {
    await service.recordWaste(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { products: await lists.products(), movements: await lists.movements() });
  });

  // ---------------------------------------------------------- categories
  router.post('/api/categories', ...manage, async (req, res) => {
    const category = await service.createCategory(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res.status(201), { category, categories: await lists.categories() });
  });

  router.put('/api/categories/:id', ...manage, async (req, res) => {
    await service.updateCategory(Number(req.params.id), req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { categories: await lists.categories(), products: await lists.products() });
  });

  router.post('/api/categories/order', ...manage, async (req, res) => {
    await service.reorderCategories(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { categories: await lists.categories() });
  });

  router.delete('/api/categories/:id', ...manage, async (req, res) => {
    await service.deleteCategory(Number(req.params.id), actorOf(res));
    sendScoped(res, { categories: await lists.categories() });
  });

  // ------------------------------------------- units (owner, 2026-12-13)
  router.post('/api/units', ...manage, async (req, res) => {
    const unit = await service.createUnit(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res.status(201), { unit, units: await lists.units() });
  });

  // A new name reaches the products kept in the unit (their copy for the receipt).
  router.put('/api/units/:id', ...manage, async (req, res) => {
    await service.updateUnit(Number(req.params.id), req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { units: await lists.units(), products: await lists.products() });
  });

  // ------------------------------------------------ API v1 reads (R2.5b)
  const canView = (key: VisibleDataKey) => [auth, requireCanView(key)];

  router.get('/api/v1/units', ...canView('units'), async (_req, res) => {
    sendAll(res, await lists.units());
  });

  router.get('/api/v1/products', ...canView('products'), async (req, res) => {
    const page = pageFrom(req);
    // active=0: the disabled products instead (owner, 2026-12-12).
    if (req.query.active === '0') {
      const rows = await service.reads.inactiveProducts(page);
      sendList(res, scopedFor(res, 'products', rows), pageMeta(page, await service.reads.inactiveCount()));
      return;
    }
    const rows = await service.reads.products(page);
    sendList(res, scopedFor(res, 'products', rows), pageMeta(page, await service.reads.productCount()));
  });

  router.get('/api/v1/products/:id', ...canView('products'), async (req, res) => {
    const product = await service.reads.product(Number(req.params.id));
    if (!product) throw new NotFoundError('PRODUCT_NOT_FOUND', 'Product not found.');
    sendData(res, scopedFor(res, 'product', product));
  });

  /**
   * A product's picture (owner, 2026-12-12), for whoever sees products (the
   * till included). The link carries the picture's time (?v=image_updated_at),
   * so a new picture is a new link and this answer can be kept a year; private,
   * as it needs the session. It replaces the no-store every /api answer starts with.
   */
  router.get('/api/v1/products/:id/image', ...canView('products'), async (req, res) => {
    const image = await service.readProductImage(Number(req.params.id));
    if (!image) throw new NotFoundError('IMAGE_NOT_FOUND', 'The product has no picture.');
    res.setHeader('Content-Type', image.type);
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.end(image.data);
  });

  router.get('/api/v1/categories', ...canView('categories'), async (_req, res) => {
    sendAll(res, await lists.categories());
  });

  router.get('/api/v1/stock-movements', ...canView('movements'), async (req, res) => {
    const page = pageFrom(req);
    sendList(res, await service.reads.movements(page), pageMeta(page, await service.reads.movementCount()));
  });

  // ----------------------------------------------- API v1 writes (R2.5c)
  // Each answers with the affected product, movement or category only (cost
  // prices follow the reader's permissions); PATCH keeps fields not sent.
  router.post('/api/v1/products', ...manage, async (req, res) => {
    const id = await service.createProduct(req.body as Record<string, unknown>, actorOf(res));
    sendData(res, scopedFor(res, 'product', await lists.product(id)), 201);
  });

  // The till's order of all active products: answers with them (owner, 2026-12-12).
  router.put('/api/v1/products/order', ...manage, async (req, res) => {
    await service.reorderProducts(req.body as Record<string, unknown>, actorOf(res));
    sendAll(res, scopedFor(res, 'products', await lists.products()));
  });

  router.patch('/api/v1/products/:id', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.updateProduct(id, req.body as Record<string, unknown>, actorOf(res));
    sendData(res, scopedFor(res, 'product', await lists.product(id)));
  });

  // Disabled and enabled again (owner, 2026-12-12): the product as it now is.
  for (const [action, active] of [['deactivate', false], ['activate', true]] as const) {
    router.post(`/api/v1/products/:id/${action}`, ...manage, async (req, res) => {
      const id = Number(req.params.id);
      await service.setProductActive(id, active, actorOf(res));
      sendData(res, scopedFor(res, 'product', await lists.product(id)));
    });
  }

  // Its picture (owner, 2026-12-12): both answer with the product (its new image_updated_at).
  router.put('/api/v1/products/:id/image', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.setProductImage(id, req.body as Record<string, unknown>, actorOf(res));
    sendData(res, scopedFor(res, 'product', await lists.product(id)));
  });

  router.delete('/api/v1/products/:id/image', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.removeProductImage(id, actorOf(res));
    sendData(res, scopedFor(res, 'product', await lists.product(id)));
  });

  // Deleted for good only with no sale, purchase or movement, else 409 PRODUCT_HAS_RECORDS
  // (owner, 2026-12-12); unknown ids change nothing.
  router.delete('/api/v1/products/:id', ...manage, async (req, res) => {
    await service.deleteProduct(Number(req.params.id), actorOf(res));
    res.status(204).end();
  });

  router.post('/api/v1/products/import', ...manage, async (req, res) => {
    const report = await importProducts(req.body as Record<string, unknown>, actorOf(res));
    if (!report.dryRun && report.imported === 0) {
      sendError(req, res, 400, 'IMPORT_INVALID', 'The file has problems; nothing was imported.', { ...report });
      return;
    }
    sendData(res, report, report.dryRun ? 200 : 201);
  });

  router.post('/api/v1/stock-movements', auth, requirePermission('inventory.adjust'), async (req, res) => {
    const id = await service.recordMovement(req.body as Record<string, unknown>, actorOf(res));
    sendData(res, await service.reads.movement(id), 201);
  });

  router.post('/api/v1/stock-movements/waste', auth, requirePermission('inventory.adjust'), async (req, res) => {
    const id = await service.recordWaste(req.body as Record<string, unknown>, actorOf(res));
    sendData(res, await service.reads.movement(id), 201);
  });

  router.post('/api/v1/categories', ...manage, async (req, res) => {
    sendData(res, await service.createCategory(req.body as Record<string, unknown>, actorOf(res)), 201);
  });

  router.post('/api/v1/units', ...manage, async (req, res) => {
    sendData(res, await service.createUnit(req.body as Record<string, unknown>, actorOf(res)), 201);
  });

  router.patch('/api/v1/units/:id', ...manage, async (req, res) => {
    sendData(res, await service.updateUnit(Number(req.params.id), req.body as Record<string, unknown>, actorOf(res)));
  });

  router.patch('/api/v1/categories/:id', ...manage, async (req, res) => {
    const id = Number(req.params.id);
    await service.updateCategory(id, req.body as Record<string, unknown>, actorOf(res));
    sendData(res, await service.reads.category(id));
  });

  // The new order of all categories: answers with the whole (small) list.
  router.put('/api/v1/categories/order', ...manage, async (req, res) => {
    await service.reorderCategories(req.body as Record<string, unknown>, actorOf(res));
    sendAll(res, await lists.categories());
  });

  router.delete('/api/v1/categories/:id', ...manage, async (req, res) => {
    await service.deleteCategory(Number(req.params.id), actorOf(res));
    res.status(204).end();
  });

  return router;
}
