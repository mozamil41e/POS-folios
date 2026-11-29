import type { Language } from '../../shared/types';
import { describeApiError, type ApiErrorBody } from '../api-errors';

/**
 * The one way the screens talk to the server (R4.1). It sends and reads JSON
 * and turns every failure into an ApiError:
 * - the server's refusal, in either shape: the current routes' { error, code,
 *   ...details } or API v1's { error: { code, message, details } };
 * - a network failure (status 0, code NETWORK).
 * A 401 also ends the session (onUnauthorized).
 *
 * The session is the httpOnly cookie the sign-in sets (R4.3, server since
 * R2.6): the browser sends it, page scripts cannot read it, and it outlives a
 * reload. The UI never holds the token. Every write carries the CSRF token
 * from the readable cookie, as the server requires for cookie sessions.
 */
export class ApiError extends Error {
  readonly status: number;
  /** The server's error, flattened to the current routes' shape for describeApiError. */
  readonly body: ApiErrorBody;

  constructor(status: number, body: ApiErrorBody) {
    super(body.error ?? body.code ?? `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }

  get code(): string | undefined {
    return this.body.code;
  }
}

export const NETWORK_ERROR = 'NETWORK';

/** The readable CSRF cookie: __Host- prefixed in production (Secure), plain in development. */
const CSRF_COOKIES = ['__Host-mizan_csrf', 'mizan_csrf'];
export const CSRF_HEADER = 'X-CSRF-Token';

export function csrfToken(cookies: string = typeof document === 'undefined' ? '' : document.cookie): string {
  for (const name of CSRF_COOKIES) {
    for (const part of cookies.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === name) return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return '';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const textOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/** Either error shape as one ApiErrorBody (v1 nests its code and details). */
export function errorBodyOf(body: unknown): ApiErrorBody {
  if (!isRecord(body)) return {};
  const nested = body.error;
  if (isRecord(nested)) {
    return { error: textOf(nested.message), code: textOf(nested.code), ...(isRecord(nested.details) ? nested.details : {}) };
  }
  return body;
}

export interface ApiClientOptions {
  /** Called on a 401: the session is over. */
  onUnauthorized: () => void;
  fetch?: typeof fetch;
}

export interface ApiClient {
  /** The parsed answer (null when there is no body); throws ApiError. */
  request<T>(path: string, init?: RequestInit): Promise<T>;
  /** API v1: the `data` of the answer. */
  data<T>(path: string, init?: RequestInit): Promise<T>;
}

export function createApiClient({ onUnauthorized, fetch: fetchImpl = (...args) => fetch(...args) }: ApiClientOptions): ApiClient {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const method = (init.method ?? 'GET').toUpperCase();
    const csrf = SAFE_METHODS.has(method) ? '' : csrfToken();
    if (csrf) headers.set(CSRF_HEADER, csrf);
    let res: Response;
    try {
      // Same origin only: the session cookie goes with it, to no one else.
      res = await fetchImpl(path, { ...init, headers, credentials: 'same-origin' });
    } catch {
      throw new ApiError(0, { code: NETWORK_ERROR });
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      if (res.status === 401) onUnauthorized();
      throw new ApiError(res.status, errorBodyOf(body));
    }
    return body as T;
  }

  return {
    request,
    async data<T>(path: string, init?: RequestInit): Promise<T> {
      const body = await request<{ data: T }>(path, init);
      return body.data;
    },
  };
}

/** A JSON request: the method, the body and any extra headers. */
export function jsonRequest(method: 'POST' | 'PUT' | 'PATCH', payload?: unknown, headers: Record<string, string> = {}): RequestInit {
  return {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  };
}

/** What to tell the user about a failure, in their language. */
export function errorMessage(err: unknown, lang: Language, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === NETWORK_ERROR) {
      return lang === 'ar'
        ? 'تعذر الاتصال بالخادم، تحقق من الشبكة وحاول مرة أخرى'
        : 'Could not reach the server. Check the connection and try again.';
    }
    return describeApiError(err.body, lang) || err.body.error || fallback;
  }
  return fallback;
}
