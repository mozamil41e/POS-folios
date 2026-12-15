// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, csrfToken, errorBodyOf, errorMessage, fileNameOf, jsonRequest, NETWORK_ERROR } from '../../src/api/client.ts';

// R4.1: the one client every screen request goes through.

const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function clientWith(response: Response | Error) {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const onUnauthorized = vi.fn<() => void>();
  const client = createApiClient({ onUnauthorized, fetch: fetchMock });
  return { client, fetchMock, onUnauthorized };
}

describe('the API client (R4.1)', () => {
  it('lets the browser send the session cookie, same origin only, and never a token (R4.3)', async () => {
    const { client, fetchMock } = clientWith(answer(200, { ok: true }));
    await client.request('/api/bootstrap');
    const init = fetchMock.mock.calls[0][1];
    expect(init?.credentials).toBe('same-origin');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
    // A read needs no CSRF token.
    expect(new Headers(init?.headers).has('X-CSRF-Token')).toBe(false);
  });

  it('reads the CSRF token from the readable cookie, in production and in development', () => {
    expect(csrfToken('a=1; __Host-mizan_csrf=prod%2Btoken; b=2')).toBe('prod+token');
    expect(csrfToken('mizan_csrf=dev-token')).toBe('dev-token');
    expect(csrfToken('other=1')).toBe('');
  });

  it('sends the CSRF token with every write', async () => {
    document.cookie = 'mizan_csrf=csrf-1';
    try {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        const { client, fetchMock } = clientWith(answer(200, {}));
        await client.request('/api/settings', { method });
        expect({ method, csrf: new Headers(fetchMock.mock.calls[0][1]?.headers).get('X-CSRF-Token') }).toEqual({ method, csrf: 'csrf-1' });
      }
    } finally {
      document.cookie = 'mizan_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
    }
  });

  it('keeps the headers a request brings, such as the Idempotency-Key', async () => {
    const { client, fetchMock } = clientWith(answer(201, { invoice: { id: 1 } }));
    await client.request('/api/invoices', jsonRequest('POST', { items: [] }, { 'Idempotency-Key': 'k-1' }));
    const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect({ key: headers.get('Idempotency-Key'), type: headers.get('Content-Type') }).toEqual({ key: 'k-1', type: 'application/json' });
    expect(fetchMock.mock.calls[0][1]?.body).toBe('{"items":[]}');
  });

  it("unwraps an API v1 answer's data", async () => {
    const { client } = clientWith(answer(200, { data: { id: 7 }, meta: { total: 1 } }));
    expect(await client.data<{ id: number }>('/api/v1/invoices/7')).toEqual({ id: 7 });
  });

  it('turns both error shapes into one, with the code and its details', async () => {
    const current = clientWith(answer(400, { error: 'INSUFFICIENT_STOCK:x', code: 'INSUFFICIENT_STOCK', line: 2, available: 0 }));
    const legacyError = await current.client.request('/api/invoices').catch((err: unknown) => err);
    expect(legacyError).toBeInstanceOf(ApiError);
    expect((legacyError as ApiError).body).toMatchObject({ code: 'INSUFFICIENT_STOCK', line: 2, available: 0 });

    const v1 = clientWith(answer(400, { error: { code: 'VALIDATION_FAILED', message: 'bad', details: { field: 'image', reason: 'TOO_LARGE' } } }));
    const v1Error = await v1.client.request('/api/v1/settings/logo').catch((err: unknown) => err);
    expect((v1Error as ApiError).body).toEqual({ error: 'bad', code: 'VALIDATION_FAILED', field: 'image', reason: 'TOO_LARGE' });
    expect(errorBodyOf('not json')).toEqual({});
  });

  it('ends the session on a 401', async () => {
    const { client, onUnauthorized } = clientWith(answer(401, { error: 'Authentication required.' }));
    const err = await client.request('/api/bootstrap').catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(401);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('reports a network failure as such, in Arabic', async () => {
    const { client, onUnauthorized } = clientWith(new TypeError('Failed to fetch'));
    const err = await client.request('/api/bootstrap').catch((e: unknown) => e);
    expect((err as ApiError).code).toBe(NETWORK_ERROR);
    expect(errorMessage(err, 'ar', 'x')).toContain('تعذر الاتصال بالخادم');
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('gives a file with the name the server chose, and its failures as any request (R8.6)', async () => {
    const gzip = new Response('gzip bytes', {
      status: 200,
      headers: { 'Content-Type': 'application/gzip', 'Content-Disposition': 'attachment; filename="rahmapoint-backup-2026-12-06-2215.sql.gz"' },
    });
    const { client, fetchMock } = clientWith(gzip);
    const file = await client.file('/api/v1/backups', { method: 'POST' });
    expect(file.name).toBe('rahmapoint-backup-2026-12-06-2215.sql.gz');
    expect(await file.blob.text()).toBe('gzip bytes');
    // A write: the CSRF token goes with it as with any other.
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST');

    const busy = clientWith(answer(409, { error: { code: 'BACKUP_IN_PROGRESS', message: 'busy' } }));
    const err = await busy.client.file('/api/v1/backups', { method: 'POST' }).catch((e: unknown) => e);
    expect((err as ApiError).code).toBe('BACKUP_IN_PROGRESS');
    const signedOut = clientWith(answer(401, { error: 'Authentication required.' }));
    await signedOut.client.file('/api/v1/backups', { method: 'POST' }).catch(() => undefined);
    expect(signedOut.onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('reads the file name whether the server quotes it or not', () => {
    expect(fileNameOf('attachment; filename=rahmapoint-backup-2026-12-06-2215.sql.gz')).toBe('rahmapoint-backup-2026-12-06-2215.sql.gz');
    expect(fileNameOf('attachment; filename="a b.sql.gz"')).toBe('a b.sql.gz');
    expect(fileNameOf(null)).toBe('download');
    expect(fileNameOf('attachment', 'backup.sql.gz')).toBe('backup.sql.gz');
  });

  it('words a known code in the user language, and falls back for the rest', () => {
    expect(errorMessage(new ApiError(409, { code: 'USER_HAS_RECORDS' }), 'ar', 'x')).toContain('عطّله');
    expect(errorMessage(new ApiError(500, {}), 'ar', 'تعذر الحفظ')).toBe('تعذر الحفظ');
    expect(errorMessage(new Error('boom'), 'ar', 'تعذر الحفظ')).toBe('تعذر الحفظ');
  });
});
