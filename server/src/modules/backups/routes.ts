import { Router } from 'express';
import type { RateLimiters } from '../../../../src/server/security.ts';
import { actorOf, requireAuth, requirePermission } from '../../middleware/auth.ts';
import { sendData } from '../../shared/respond.ts';
import * as service from './service.ts';

/**
 * Backups (R8.6, owner 2026-12-06), for those who manage the settings:
 * - POST /api/v1/backups answers with the file itself (application/gzip, to
 *   save as it is named). A POST, not a GET: it goes through the CSRF checks
 *   of every write, and it leaves a row in the audit log.
 * - GET /api/v1/backups/status: the latest one downloaded, for the reminder.
 */
export function createBackupsRouter({ limiters }: { limiters: RateLimiters }): Router {
  const router = Router();

  router.post('/api/v1/backups', requireAuth(), requirePermission('settings.manage'), limiters.backup, async (_req, res) => {
    const backup = await service.createBackup(actorOf(res));
    res.attachment(backup.filename);
    res.type('application/gzip');
    res.status(200).send(backup.gzip);
  });

  router.get('/api/v1/backups/status', requireAuth(), requirePermission('settings.manage'), async (_req, res) => {
    sendData(res, await service.backupStatus());
  });

  return router;
}
