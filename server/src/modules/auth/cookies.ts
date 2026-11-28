import crypto from 'node:crypto';
import type { CookieOptions, Express, Request, Response } from 'express';

/**
 * Cookie sessions (R2.6). Signing in sets two cookies:
 *   session  the session token, httpOnly: page scripts cannot read it;
 *   csrf     a value derived from the token, readable by the page, which
 *            sends it back as X-CSRF-Token on every write (double submit).
 * A foreign page can make the browser send the cookies, but cannot read the
 * csrf one, so it cannot forge the header.
 *
 * In production both names carry the __Host- prefix (Secure, Path=/, no
 * Domain). The temporary *.hostingersite.com domain is not a public suffix,
 * so other customers' sites on it count as "the same site": without the
 * prefix one of them could plant a cookie under our name.
 *
 * Bearer tokens keep working next to the cookies until the UI moves (R4.3).
 */
export const CSRF_HEADER = 'X-CSRF-Token';

export interface CookieSettings {
  secure: boolean;
  session: string;
  csrf: string;
}

export function cookieSettings(secure: boolean): CookieSettings {
  return secure
    ? { secure, session: '__Host-mizan_session', csrf: '__Host-mizan_csrf' }
    : { secure, session: 'mizan_session', csrf: 'mizan_csrf' };
}

const SETTINGS_KEY = 'mizanCookies';

/**
 * Decided once in createApp(): Secure cookies in production; plain ones
 * locally, where the app is also opened over http from LAN devices.
 */
export function configureCookies(app: Express, secure: boolean): void {
  app.locals[SETTINGS_KEY] = cookieSettings(secure);
}

function settingsFor(req: Request): CookieSettings {
  const configured: CookieSettings | undefined = req.app.locals[SETTINGS_KEY];
  // Not configured would be a mistake: fall back to the strict settings.
  return configured ?? cookieSettings(true);
}

/** One cookie from the Cookie header (two names do not justify cookie-parser). */
export function readCookie(req: Request, name: string): string {
  const header = req.headers.cookie;
  if (!header) return '';
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

export const sessionTokenFromCookie = (req: Request): string => readCookie(req, settingsFor(req).session);

/**
 * The CSRF token of a session: an HMAC keyed by the session token, so it
 * needs no storage and changes with every session.
 */
export function csrfTokenFor(sessionToken: string): string {
  return crypto.createHmac('sha256', sessionToken).update('mizan-csrf-v1').digest('base64url');
}

export function csrfTokenMatches(provided: string | undefined, sessionToken: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(csrfTokenFor(sessionToken));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function options(settings: CookieSettings, httpOnly: boolean): CookieOptions {
  return { httpOnly, secure: settings.secure, sameSite: 'lax', path: '/' };
}

/** Sets (or refreshes, when the session slides) both cookies. */
export function setSessionCookies(req: Request, res: Response, token: string, maxAgeMs: number): void {
  const settings = settingsFor(req);
  const maxAge = Math.max(0, Math.floor(maxAgeMs));
  res.cookie(settings.session, token, { ...options(settings, true), maxAge });
  res.cookie(settings.csrf, csrfTokenFor(token), { ...options(settings, false), maxAge });
}

export function clearSessionCookies(req: Request, res: Response): void {
  const settings = settingsFor(req);
  res.clearCookie(settings.session, options(settings, true));
  res.clearCookie(settings.csrf, options(settings, false));
}
