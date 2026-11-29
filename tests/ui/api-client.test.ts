import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, errorBodyOf, errorMessage, jsonRequest, NETWORK_ERROR } from '../../src/api/client.ts';

// R4.1: the one client every screen request goes through.

const answer = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function clientWith(response: Response | Error, token: string | null = 'tok') {
  const fetchMock = vi.fn<typeof fetch>(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  const onUnauthorized = vi.fn<() => void>();
  const client = createApiClient({ token: () => token, onUnauthorized, fetch: fetchMock });
  return { client, fetchMock, onUnauthorized };
}

describe('the API client (R4.1)', () => {
  it('sends the session as a Bearer token, and none without one', async () => {
    const signedIn = clientWith(answer(200, { ok: true }));
    await signedIn.client.request('/api/bootstrap');
    expect(new Headers(signedIn.fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer tok');

    const anonymous = clientWith(answer(200, { ok: true }), null);
    await anonymous.client.request('/api/auth/status');
    expect(new Headers(anonymous.fetchMock.mock.calls[0][1]?.headers).has('Authorization')).toBe(false);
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

  it('words a known code in the user language, and falls back for the rest', () => {
    expect(errorMessage(new ApiError(409, { code: 'USER_HAS_RECORDS' }), 'ar', 'x')).toContain('عطّله');
    expect(errorMessage(new ApiError(500, {}), 'ar', 'تعذر الحفظ')).toBe('تعذر الحفظ');
    expect(errorMessage(new Error('boom'), 'ar', 'تعذر الحفظ')).toBe('تعذر الحفظ');
  });
});
