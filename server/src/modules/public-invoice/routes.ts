import { Router, type RequestHandler } from 'express';
import { noIndex } from '../../../../src/server/security.ts';
import { readLogo } from '../settings/service.ts';
import * as service from './service.ts';

/**
 * Public invoice route (R2.4b): read-only, without a session, rate limited
 * per IP and not indexed by search engines (R1.9). The page itself is the
 * UI route /i/:uuid.
 */
export interface PublicInvoiceRouterContext {
  limiters: { publicInvoice: RequestHandler };
}

export function createPublicInvoiceRouter({ limiters }: PublicInvoiceRouterContext): Router {
  const router = Router();

  router.get('/api/public/invoices/:uuid', noIndex, limiters.publicInvoice, async (req, res) => {
    res.json(await service.publicInvoice(req.params.uuid));
  });

  /**
   * The restaurant's logo for the receipt and the public invoice page (owner,
   * 2026-11-30). Public, as the page is. The link carries the logo's time
   * stamp (?v=), so a new logo is a new link and this one can be kept a year.
   */
  router.get('/api/public/logo', limiters.publicInvoice, async (_req, res) => {
    const logo = await readLogo();
    if (!logo) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', logo.type);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(logo.data);
  });

  return router;
}
