import type { Language } from '../../shared/types';
import { describeApiError, type ApiErrorBody } from '../api-errors';

/**
 * The one way the screens talk to the server (R4.1). It attaches the session,
 * sends and reads JSON, and turns every failure into an ApiError:
 * - the server's refusal, in either shape: the current routes' { error, code,
 *   ...details } or API v1's { error: { code, message, details } };
 * - a network failure (status 0, code NETWORK).
 * A 401 also ends the session (onUnauthorized). Until R4.3 the session is the
 * Bearer token the sign-in returned; R4.3 moves it to the cookie.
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
  /** The session token, or null when there is none (public calls). */
  token: () => string | null;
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

export function createApiClient({ token, onUnauthorized, fetch: fetchImpl = (...args) => fetch(...args) }: ApiClientOptions): ApiClient {
  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    const session = token();
    if (session) headers.set('Authorization', `Bearer ${session}`);
    let res: Response;
    try {
      res = await fetchImpl(path, { ...init, headers });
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
