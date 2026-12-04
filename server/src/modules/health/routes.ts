import { Router } from 'express';
import { sql } from 'kysely';
import { BUILD_INFO } from '../../build-info.ts';
import { kysely } from '../../db/kysely.ts';
import { sendData, sendError } from '../../shared/respond.ts';

/**
 * GET /api/v1/health (R2.5a): for an external uptime monitor (R8). Public and
 * minimal: whether the server can reach its database, and which build is
 * running (its commit and build time, owner 2026-12-04: a deploy that changes
 * only the server is confirmed from outside; the repository is public, so the
 * commit tells nothing new). No settings, no counts.
 */
export function createHealthRouter(): Router {
  const router = Router();

  router.get('/api/v1/health', async (req, res) => {
    try {
      await sql`SELECT 1`.execute(kysely);
      sendData(res, { status: 'ok', ...BUILD_INFO });
    } catch {
      sendError(req, res, 503, 'UNHEALTHY', 'The database is not reachable.');
    }
  });

  return router;
}
