import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowsPublicKeyRetrieval, poolOptions } from '../../server/src/db/mysql.ts';

// mysql2 3.26.0 (2026-12-01): asking the server for its RSA public key without
// TLS is allowed only outside production and only to this machine, where the
// key cannot be swapped on the way (GHSA-cjpv-q5r5-qmp2 and its twins).
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('fetching the server key without TLS', () => {
  it.each([
    ['127.0.0.1', 'test'],
    ['localhost', 'development'],
    ['::1', undefined],
    [' LocalHost ', 'test'],
  ])('is allowed to %s when NODE_ENV is %s', (host, env) => {
    expect(allowsPublicKeyRetrieval(host, env)).toBe(true);
  });

  it.each([
    ['127.0.0.1', 'production'],
    ['localhost', 'production'],
    ['db.example.com', 'test'],
    ['10.0.0.5', 'development'],
    ['srv1234.hstgr.io', undefined],
  ])('is refused to %s when NODE_ENV is %s', (host, env) => {
    expect(allowsPublicKeyRetrieval(host, env)).toBe(false);
  });

  it('is off in the production pool, even on this machine', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const options = poolOptions({ host: 'localhost', port: 3306, user: 'u', password: 'p', name: 'mizan' });
    expect(options.allowPublicKeyRetrieval).toBe(false);
  });

  it('is on in the test pool on this machine', () => {
    vi.stubEnv('NODE_ENV', 'test');
    const options = poolOptions({ host: '127.0.0.1', port: 3306, user: 'u', password: 'p', name: 'mizan_test_x' });
    expect(options.allowPublicKeyRetrieval).toBe(true);
  });
});
