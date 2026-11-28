import type { Request, RequestHandler } from 'express';
import type { Logger } from '../logger.ts';
import { sendError } from '../shared/respond.ts';
import { isUnsafeMethod } from './auth.ts';

/**
 * CSRF, first layer (R2.6): a write under /api must come from this site's own
 * pages. Mounted for every /api request, before the routes.
 *
 * The browser itself says where a request comes from in Sec-Fetch-Site, and
 * no proxy rewrites it. Only "same-origin" (and "none", a user's own action)
 * pass. "same-site" is refused too: on the temporary *.hostingersite.com
 * domain other customers' sites count as the same site. Browsers too old to
 * send Sec-Fetch-Site send Origin, compared with the host the request was
 * sent to (X-Forwarded-Host behind Hostinger's proxy, via trust proxy).
 *
 * A request with neither header does not come from a web page (scripts,
 * curl) and passes. Cookie sessions also need the CSRF token (requireAuth),
 * which a foreign page cannot read.
 */
export function cameFromThisSite(req: Request): boolean {
  const site = req.get('sec-fetch-site');
  if (site) return site === 'same-origin' || site === 'none';
  const origin = req.get('origin');
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === req.host;
  } catch {
    // "null" (sandboxed frames, file pages) or garbage.
    return false;
  }
}

export function requireSameOrigin(logger: Logger): RequestHandler {
  return (req, res, next) => {
    if (!isUnsafeMethod(req.method) || cameFromThisSite(req)) {
      next();
      return;
    }
    // Logged with what was compared, so a refusal behind the proxy can be diagnosed.
    logger.warn(
      {
        reqId: res.locals.requestId as string | undefined,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        secFetchSite: req.get('sec-fetch-site'),
        origin: req.get('origin'),
        host: req.host,
      },
      'cross-site write refused'
    );
    sendError(req, res, 403, 'CSRF_FAILED', 'Cross-site request refused.', { reason: 'ORIGIN' });
  };
}
