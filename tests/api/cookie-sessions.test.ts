import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { createTestApp, type TestApp } from '../helpers/app.ts';

// R2.6: cookie sessions next to Bearer, CSRF protection, sliding expiry and
// no caching of API answers. The current UI keeps Bearer until R4.3, so every
// older test still signs in with a Bearer token.
let t: TestApp;
let adminToken: string;
let setupCookies: Record<string, SetCookie>;

const HOUR = 60 * 60 * 1000;
const IDLE = 12 * HOUR;
const MAX = 7 * 24 * HOUR;
const ADMIN = { email: 'owner@cookie.test', password: 'owner-pass-123' };

interface SetCookie {
  value: string;
  attrs: Record<string, string | true>;
}

/** The Set-Cookie headers of a response, by cookie name. */
function setCookies(res: request.Response): Record<string, SetCookie> {
  const raw: unknown = res.headers['set-cookie'];
  const lines: string[] = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const out: Record<string, SetCookie> = {};
  for (const line of lines) {
    const [pair, ...rest] = line.split(';').map((s) => s.trim());
    const eq = pair.indexOf('=');
    const attrs: Record<string, string | true> = {};
    for (const attr of rest) {
      const i = attr.indexOf('=');
      if (i === -1) attrs[attr.toLowerCase()] = true;
      else attrs[attr.slice(0, i).toLowerCase()] = attr.slice(i + 1);
    }
    out[pair.slice(0, eq)] = { value: decodeURIComponent(pair.slice(eq + 1)), attrs };
  }
  return out;
}

const hashOf = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

interface CookieSession {
  token: string;
  csrf: string;
  cookie: string;
}

async function signIn(app: Express = t.app, prefix = ''): Promise<CookieSession> {
  const res = await request(app).post('/api/v1/auth/login').send(ADMIN);
  expect(res.status).toBe(200);
  const jar = setCookies(res);
  const token = jar[`${prefix}mizan_session`].value;
  return { token, csrf: jar[`${prefix}mizan_csrf`].value, cookie: `${prefix}mizan_session=${token}` };
}

const sessionRow = async (token: string) =>
  (await t.one('SELECT expires_at, created_at FROM user_sessions WHERE token_hash = ?', [hashOf(token)])) as
    | { expires_at: string; created_at: string }
    | undefined;

const setSessionTimes = async (token: string, expiresAt: number, createdAt?: number) => {
  (await t.run('UPDATE user_sessions SET expires_at = ? WHERE token_hash = ?', [new Date(expiresAt).toISOString(), hashOf(token)]));
  if (createdAt !== undefined) {
    (await t.run('UPDATE user_sessions SET created_at = ? WHERE token_hash = ?', [new Date(createdAt).toISOString(), hashOf(token)]));
  }
};

let customerCount = 0;
const newCustomer = () => ({ name_ar: `عميل ${++customerCount}`, phone: '0500000000' });
const totalCustomers = async () =>
  (await request(t.app).get('/api/v1/customers').set('Authorization', `Bearer ${adminToken}`)).body.meta.total as number;

/** A production app on the same database: Secure, __Host- cookies, one trusted proxy hop. */
async function productionApp(): Promise<Express> {
  const { createApp } = await import('../../server/src/app.ts');
  const { loadConfig } = await import('../../server/src/config/env.ts');
  const config = { ...loadConfig(), isProduction: true, nodeEnv: 'production' as const, setupToken: 'a-setup-token-for-tests-only' };
  return createApp({ config }).app;
}

beforeAll(async () => {
  t = await createTestApp({ demoData: false });
  const setup = await request(t.app).post('/api/auth/register').send({ full_name: 'Owner', ...ADMIN });
  if (setup.status !== 201) throw new Error(`first-run setup failed: ${setup.status}`);
  adminToken = setup.body.token;
  setupCookies = setCookies(setup);
});
afterAll(() => t.cleanup());

describe('signing in (R2.6)', () => {
  it('first-run setup signs in too: it sets the cookies of the session it returns', () => {
    expect(setupCookies.mizan_session.value).toBe(adminToken);
    expect(setupCookies.mizan_session.attrs.httponly).toBe(true);
    expect(setupCookies.mizan_csrf.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('sets an httpOnly session cookie and a readable CSRF cookie, and still returns the token', async () => {
    for (const path of ['/api/auth/login', '/api/v1/auth/login']) {
      const res = await request(t.app).post(path).send(ADMIN);
      expect(res.status).toBe(200);
      const token = path.includes('/v1/') ? res.body.data.token : res.body.token;
      const { mizan_session: session, mizan_csrf: csrf } = setCookies(res);
      expect(session.value).toBe(token);
      expect(session.attrs).toMatchObject({ httponly: true, samesite: 'Lax', path: '/', 'max-age': String(IDLE / 1000) });
      expect(csrf.attrs).toMatchObject({ samesite: 'Lax', path: '/', 'max-age': String(IDLE / 1000) });
      expect(csrf.attrs.httponly).toBeUndefined();
      // Local http (LAN devices included) keeps working: no Secure outside production.
      expect(session.attrs.secure).toBeUndefined();
      expect(csrf.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(csrf.value).not.toBe(token);
    }
  });

  it('uses Secure cookies with the __Host- prefix in production', async () => {
    const prod = await productionApp();
    const res = await request(prod).post('/api/v1/auth/login').send(ADMIN);
    expect(res.status).toBe(200);
    const jar = setCookies(res);
    expect(Object.keys(jar).sort()).toEqual(['__Host-mizan_csrf', '__Host-mizan_session']);
    expect(jar['__Host-mizan_session'].attrs).toMatchObject({ httponly: true, secure: true, samesite: 'Lax', path: '/' });
    expect(jar['__Host-mizan_session'].attrs.domain).toBeUndefined();
    expect(jar['__Host-mizan_csrf'].attrs).toMatchObject({ secure: true, samesite: 'Lax', path: '/' });

    const me = await request(prod).get('/api/v1/auth/me').set('Cookie', `__Host-mizan_session=${res.body.data.token}`);
    expect(me.status).toBe(200);
    // The development name means nothing there.
    const other = await request(prod).get('/api/v1/auth/me').set('Cookie', `mizan_session=${res.body.data.token}`);
    expect(other.status).toBe(401);
  });
});

describe('cookie sessions', () => {
  it('sign a read in with the cookie alone', async () => {
    const s = await signIn();
    const v1 = await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie);
    expect(v1.status).toBe(200);
    expect(v1.body.data.email).toBe(ADMIN.email);
    // A fresh session is not extended yet: no cookie is sent back.
    expect(v1.headers['set-cookie']).toBeUndefined();
    const current = await request(t.app).get('/api/auth/me').set('Cookie', `other=1; ${s.cookie}`);
    expect(current.status).toBe(200);
    expect(current.body.user.email).toBe(ADMIN.email);
  });

  it('refuse a write without the right X-CSRF-Token, and write nothing', async () => {
    const s = await signIn();
    const other = await signIn();
    const before = await totalCustomers();

    const missing = await request(t.app).post('/api/v1/customers').set('Cookie', s.cookie).send(newCustomer());
    expect(missing.status).toBe(403);
    expect(missing.body).toEqual({ error: { code: 'CSRF_FAILED', message: 'Missing or invalid CSRF token.', details: { reason: 'TOKEN' } } });

    for (const wrong of [other.csrf, s.token, `${s.csrf}x`, '']) {
      const res = await request(t.app).post('/api/v1/customers').set('Cookie', s.cookie).set('X-CSRF-Token', wrong).send(newCustomer());
      expect(res.status).toBe(403);
    }
    // The current paths answer in their own shape.
    const legacy = await request(t.app).post('/api/customers').set('Cookie', s.cookie).send(newCustomer());
    expect(legacy.status).toBe(403);
    expect(legacy.body).toEqual({ error: 'Missing or invalid CSRF token.', code: 'CSRF_FAILED', reason: 'TOKEN' });
    expect(await totalCustomers()).toBe(before);

    const ok = await request(t.app).post('/api/v1/customers').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send(newCustomer());
    expect(ok.status).toBe(201);
    const okLegacy = await request(t.app).post('/api/customers').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).send(newCustomer());
    expect(okLegacy.status).toBe(201);
    expect(await totalCustomers()).toBe(before + 2);
  });

  it('leave Bearer requests as they were: no CSRF token, and the header decides alone', async () => {
    const s = await signIn();
    const bearer = await request(t.app).post('/api/v1/customers').set('Authorization', `Bearer ${adminToken}`).send(newCustomer());
    expect(bearer.status).toBe(201);
    // The browser also sends the cookie the sign-in set: the Bearer token still decides.
    const both = await request(t.app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Cookie', s.cookie)
      .send(newCustomer());
    expect(both.status).toBe(201);
    // A bad header does not fall back to a good cookie.
    const bad = await request(t.app)
      .post('/api/v1/customers')
      .set('Authorization', 'Bearer not-a-session')
      .set('Cookie', s.cookie)
      .set('X-CSRF-Token', s.csrf)
      .send(newCustomer());
    expect(bad.status).toBe(401);
  });

  it('end at sign-out: both cookies are cleared and the token stops working', async () => {
    const s = await signIn();
    const refused = await request(t.app).post('/api/v1/auth/logout').set('Cookie', s.cookie);
    expect(refused.status).toBe(403);
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie)).status).toBe(200);

    const out = await request(t.app).post('/api/v1/auth/logout').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf);
    expect(out.status).toBe(204);
    const jar = setCookies(out);
    for (const name of ['mizan_session', 'mizan_csrf']) {
      expect(jar[name].value).toBe('');
      expect(jar[name].attrs.expires).toBe('Thu, 01 Jan 1970 00:00:00 GMT');
    }
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie)).status).toBe(401);
    expect((await request(t.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${s.token}`)).status).toBe(401);

    // Signing out with the Bearer token (the current UI) clears the cookies too.
    const b = await signIn();
    const legacy = await request(t.app).post('/api/auth/logout').set('Authorization', `Bearer ${b.token}`);
    expect(legacy.status).toBe(200);
    expect(setCookies(legacy).mizan_session.value).toBe('');
  });

  it('remove a dead cookie', async () => {
    const res = await request(t.app).get('/api/v1/auth/me').set('Cookie', 'mizan_session=deadbeef');
    expect(res.status).toBe(401);
    expect(setCookies(res).mizan_session.value).toBe('');
  });

  it('end when the account is deactivated', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };
    const roles = await request(t.app).get('/api/v1/roles').set(auth);
    const cashierRole = (roles.body.data as Array<{ id: number; slug: string }>).find((r) => r.slug === 'cashier');
    const created = await request(t.app)
      .post('/api/v1/users')
      .set(auth)
      .send({ full_name: 'Cashier', email: 'cashier@cookie.test', phone: '', password: 'cashier-pass-1', role_id: cashierRole?.id, is_active: true });
    expect(created.status).toBe(201);
    const login = await request(t.app).post('/api/v1/auth/login').send({ email: 'cashier@cookie.test', password: 'cashier-pass-1' });
    const cookie = `mizan_session=${setCookies(login).mizan_session.value}`;
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(200);

    expect((await request(t.app).patch(`/api/v1/users/${created.body.data.id}`).set(auth).send({ is_active: false })).status).toBe(200);
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', cookie)).status).toBe(401);
  });
});

describe('writes from another site', () => {
  it('are refused, even with the right token; reads are not affected', async () => {
    const s = await signIn();
    const write = (headers: Record<string, string>) =>
      request(t.app).post('/api/v1/customers').set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf).set(headers).send(newCustomer());

    const foreign: Array<Record<string, string>> = [
      { 'Sec-Fetch-Site': 'cross-site' },
      // Other sites on *.hostingersite.com count as the same site.
      { 'Sec-Fetch-Site': 'same-site' },
      { Origin: 'https://evil.example' },
      { Origin: 'null' },
    ];
    for (const headers of foreign) {
      const res = await write(headers);
      expect({ headers, status: res.status, body: res.body }).toEqual({
        headers,
        status: 403,
        body: { error: { code: 'CSRF_FAILED', message: 'Cross-site request refused.', details: { reason: 'ORIGIN' } } },
      });
    }
    expect((await write({ 'Sec-Fetch-Site': 'same-origin' })).status).toBe(201);
    expect((await write({ Host: 'pos.example', Origin: 'https://pos.example' })).status).toBe(201);

    // Bearer requests are checked the same way (a page cannot send one cross-site anyway).
    const bearer = await request(t.app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Sec-Fetch-Site', 'cross-site')
      .send(newCustomer());
    expect(bearer.status).toBe(403);

    const read = await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie).set('Sec-Fetch-Site', 'cross-site');
    expect(read.status).toBe(200);
  });

  it('cannot sign the browser in to another account', async () => {
    const res = await request(t.app).post('/api/v1/auth/login').set('Sec-Fetch-Site', 'cross-site').send(ADMIN);
    expect(res.status).toBe(403);
    expect(res.headers['set-cookie']).toBeUndefined();
    const legacy = await request(t.app).post('/api/auth/login').set('Origin', 'https://evil.example').send(ADMIN);
    expect(legacy.status).toBe(403);
    expect(legacy.body.code).toBe('CSRF_FAILED');
  });

  it('behind the proxy, compare Origin with X-Forwarded-Host', async () => {
    const prod = await productionApp();
    const same = await request(prod)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-Host', 'pos.example')
      .set('Origin', 'https://pos.example')
      .send(ADMIN);
    expect(same.status).toBe(200);
    const foreign = await request(prod)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-Host', 'pos.example')
      .set('Origin', 'https://evil.example')
      .send(ADMIN);
    expect(foreign.status).toBe(403);
  });
});

describe('session length (owner decision R2.6: 12 hours without use, 7 days at most)', () => {
  it('slides with use, at most once every 15 minutes', async () => {
    const s = await signIn();
    const issued = (await sessionRow(s.token))?.expires_at;
    // Extended less than 15 minutes ago (just signed in): nothing is written.
    const fresh = await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie);
    expect(fresh.headers['set-cookie']).toBeUndefined();
    expect((await sessionRow(s.token))?.expires_at).toBe(issued);

    // Last extended 16 minutes ago: now ends 12 hours from now, cookies refreshed.
    await setSessionTimes(s.token, Date.now() + IDLE - 16 * 60 * 1000);
    const used = await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie);
    expect(used.status).toBe(200);
    const end = Date.parse((await sessionRow(s.token))?.expires_at ?? '');
    expect(Math.abs(end - (Date.now() + IDLE))).toBeLessThan(5000);
    const jar = setCookies(used);
    expect(jar.mizan_session.value).toBe(s.token);
    expect(jar.mizan_csrf.value).toBe(s.csrf);
    expect(Number(jar.mizan_session.attrs['max-age'])).toBeGreaterThan(IDLE / 1000 - 10);

    // A Bearer session slides too (the server side only: it has no cookie to refresh).
    await setSessionTimes(s.token, Date.now() + IDLE - 16 * 60 * 1000);
    const bearer = await request(t.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${s.token}`);
    expect(bearer.status).toBe(200);
    expect(bearer.headers['set-cookie']).toBeUndefined();
    expect(Math.abs(Date.parse((await sessionRow(s.token))?.expires_at ?? '') - (Date.now() + IDLE))).toBeLessThan(5000);
  });

  it('ends 12 hours after the last use', async () => {
    const s = await signIn();
    await setSessionTimes(s.token, Date.now() - 1000);
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie)).status).toBe(401);
  });

  it('never lasts more than 7 days from sign-in, even in use', async () => {
    const s = await signIn();
    // Signed in 7 days minus 5 minutes ago, last used almost 12 hours ago.
    const createdAt = Date.now() - MAX + 5 * 60 * 1000;
    await setSessionTimes(s.token, Date.now() + 2 * 60 * 1000, createdAt);
    const res = await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie);
    expect(res.status).toBe(200);
    expect((await sessionRow(s.token))?.expires_at).toBe(new Date(createdAt + MAX).toISOString());
    expect(Number(setCookies(res).mizan_session.attrs['max-age'])).toBeLessThanOrEqual(300);

    await setSessionTimes(s.token, Date.now() + HOUR, Date.now() - MAX - 1000);
    expect((await request(t.app).get('/api/v1/auth/me').set('Cookie', s.cookie)).status).toBe(401);
  });
});

describe('API answers', () => {
  it('are never cached', async () => {
    const answers = [
      await request(t.app).get('/api/v1/health'),
      await request(t.app).get('/api/auth/status'),
      await request(t.app).get('/api/v1/products'),
      await request(t.app).get('/api/v1/customers').set('Authorization', `Bearer ${adminToken}`),
      await request(t.app).post('/api/v1/auth/login').send(ADMIN),
    ];
    expect(answers.map((r) => r.headers['cache-control'])).toEqual(answers.map(() => 'no-store'));
    expect(answers.map((r) => r.status)).toEqual([200, 200, 401, 200, 200]);
  });
});
