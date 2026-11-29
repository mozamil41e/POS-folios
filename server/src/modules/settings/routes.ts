import { Router } from 'express';
import { actorOf, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { scopedFor, sendData, sendScoped } from '../../shared/respond.ts';
import * as service from './service.ts';

/**
 * Settings module routes (R2.4b): the restaurant's details and printing
 * options. Same path and response shape as the legacy route; the settings
 * are read through /api/bootstrap.
 */
export function createSettingsRouter(): Router {
  const router = Router();

  router.put('/api/settings', requireAuth(), requirePermission('settings.manage'), async (req, res) => {
    const settings = await service.updateSettings(req.body as Record<string, unknown>, actorOf(res));
    sendScoped(res, { settings });
  });

  // ------------------------------------------------ API v1 reads (R2.5b)
  // Every signed-in user reads the settings (the receipt needs them), public fields only.
  router.get('/api/v1/settings', requireAuth(), async (_req, res) => {
    sendData(res, scopedFor(res, 'settings', await service.getSettings()));
  });

  // ----------------------------------------------- API v1 writes (R2.5c)
  // PATCH: fields not sent keep their value (as the current PUT already does).
  router.patch('/api/v1/settings', requireAuth(), requirePermission('settings.manage'), async (req, res) => {
    const settings = await service.updateSettings(req.body as Record<string, unknown>, actorOf(res));
    sendData(res, scopedFor(res, 'settings', settings));
  });

  // The logo (owner, 2026-11-30): its own routes, so the image never travels
  // with the settings. Both answer with the settings (their logo_updated_at).
  router.put('/api/v1/settings/logo', requireAuth(), requirePermission('settings.manage'), async (req, res) => {
    sendData(res, scopedFor(res, 'settings', await service.setLogo(req.body as Record<string, unknown>, actorOf(res))));
  });

  router.delete('/api/v1/settings/logo', requireAuth(), requirePermission('settings.manage'), async (_req, res) => {
    sendData(res, scopedFor(res, 'settings', await service.removeLogo(actorOf(res))));
  });

  return router;
}
