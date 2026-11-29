import type { RequestHandler, Response } from 'express';
import {
  clearSessionCookies,
  CSRF_HEADER,
  csrfTokenMatches,
  sessionTokenFromCookie,
  setSessionCookies,
} from '../modules/auth/cookies.ts';
import type { Actor } from '../modules/audit/service.ts';
import { extendSession, findSession } from '../modules/auth/service.ts';
import { sendError } from '../shared/respond.ts';
import { canViewData, type VisibleDataKey } from '../../../shared/permissions.ts';
import type { AuthUser, PermissionKey } from '../../../shared/types.ts';

/** Methods that change something, and so need CSRF protection (R2.6). */
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const isUnsafeMethod = (method: string): boolean => UNSAFE_METHODS.has(method);

/**
 * Session authentication and permission checks (moved out of the legacy
 * routes in R2.4a so the modules use the same code). Sessions belong to the
 * auth module (R2.4b).
 *
 * R2.6: the session comes from the Authorization header (Bearer: the current
 * UI and scripts) or, when there is no such header, from the session cookie.
 * A header decides alone, with no fallback to the cookie. A browser never
 * adds that header by itself, so another site cannot forge a Bearer request;
 * it can make the browser send the cookie, so every cookie write must also
 * carry X-CSRF-Token. Each use slides the session's expiry (and the cookies').
 */
export function requireAuth(): RequestHandler {
  return async (req, res, next) => {
    const header = req.headers.authorization ?? '';
    const viaCookie = header === '';
    const token = viaCookie ? sessionTokenFromCookie(req) : header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const session = token ? await findSession(token) : null;
    if (!session) {
      // A dead cookie is removed, so the browser stops sending it.
      if (viaCookie && token) clearSessionCookies(req, res);
      // The current routes answered without a code; v1 gets UNAUTHENTICATED (R2.5).
      sendError(req, res, 401, 'UNAUTHENTICATED', 'Authentication required.', {}, { legacyWithoutCode: true });
      return;
    }
    if (viaCookie && isUnsafeMethod(req.method) && !csrfTokenMatches(req.get(CSRF_HEADER), token)) {
      sendError(req, res, 403, 'CSRF_FAILED', 'Missing or invalid CSRF token.', { reason: 'TOKEN' });
      return;
    }
    const extendedUntil = await extendSession(token, session);
    if (extendedUntil && viaCookie) setSessionCookies(req, res, token, extendedUntil.getTime() - Date.now());
    res.locals.authUser = session.user;
    res.locals.authToken = token;
    next();
  };
}

/**
 * Who makes this request (R3.4): the signed-in user, for created_by and the
 * audit log, and the request id that ties the log row to the server log line.
 * Only on routes behind requireAuth().
 */
export function actorOf(res: Response): Actor {
  const user = res.locals.authUser as AuthUser | undefined;
  if (!user) throw new Error('actorOf() needs requireAuth() before the route');
  const requestId = res.locals.requestId;
  return { user, requestId: typeof requestId === 'string' ? requestId : '' };
}

/**
 * API v1 reads (R2.5b): the user may read this list, by the same rules as the
 * workspace bootstrap (R1.3, DATA_VISIBILITY in shared/permissions.ts).
 */
export function requireCanView(key: VisibleDataKey): RequestHandler {
  return (req, res, next) => {
    const authUser = res.locals.authUser as AuthUser | undefined;
    if (!authUser || authUser.is_active === 0 || !canViewData(authUser, key)) {
      sendError(req, res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.', {}, { legacyWithoutCode: true });
      return;
    }
    next();
  };
}

/** Every route declares the permission it needs, reads included (CLAUDE.md §11). */
export function requirePermission(permission: PermissionKey): RequestHandler {
  return (req, res, next) => {
    const authUser = res.locals.authUser as AuthUser | undefined;
    if (!authUser || authUser.is_active === 0 || !authUser.permissions.includes(permission)) {
      sendError(req, res, 403, 'FORBIDDEN', 'You do not have permission to perform this action.', {}, { legacyWithoutCode: true });
      return;
    }
    next();
  };
}
